//! Confined file operations for one project folder. std only; Exposed to the UI by lib.rs.
//! Paths are relative to the root and symlinks are refused.
//! Limits: a link swapped in between check and use, or an existing hard link, is not detected.
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

const MAX_READ: u64 = 5 * 1024 * 1024;
static SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Debug)]
pub enum FsError { Outside, Symlink, Conflict, Exists, TooLarge, Io(io::Error) }
impl From<io::Error> for FsError {
    fn from(e: io::Error) -> Self {
        if e.kind() == io::ErrorKind::AlreadyExists { FsError::Exists } else { FsError::Io(e) }
    }
}
impl std::fmt::Display for FsError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            FsError::Outside => f.write_str("Path is outside the project folder"),
            FsError::Symlink => f.write_str("Links are not followed"),
            FsError::Conflict => f.write_str("The file changed on disk"),
            FsError::Exists => f.write_str("That name already exists"),
            FsError::TooLarge => f.write_str("File is larger than 5 MB"),
            FsError::Io(e) => write!(f, "{e}"),
        }
    }
}
type Res<T> = Result<T, FsError>;

fn version(data: &[u8]) -> String {
    let mut h = DefaultHasher::new();
    data.hash(&mut h);
    format!("{:016x}", h.finish())
}

pub struct Workspace { root: PathBuf }

impl Workspace {
    pub fn open(dir: &Path) -> Res<Self> { Ok(Self { root: fs::canonicalize(dir)? }) }

    pub fn root(&self) -> &Path { &self.root }

    fn resolve(&self, rel: &str) -> Res<PathBuf> {
        let mut path = self.root.clone();
        for part in Path::new(rel).components() {
            let Component::Normal(name) = part else { return Err(FsError::Outside) };
            if cfg!(windows) && name.to_string_lossy().contains(':') { return Err(FsError::Outside) }
            path.push(name);
            match fs::symlink_metadata(&path) {
                Ok(m) if m.file_type().is_symlink() => return Err(FsError::Symlink),
                Ok(_) => {}
                Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                Err(e) => return Err(e.into()),
            }
        }
        if path == self.root { return Err(FsError::Outside) }
        Ok(path)
    }

    /// Bounded, read-only context snapshot for the AI assistant. Skips generated and dependency trees.
    pub fn context(&self) -> Res<String> {
        const MAX_FILES: usize = 60;
        const MAX_BYTES: usize = 120 * 1024;
        const SKIP: &[&str] = &[".git", "node_modules", "target", "dist", "build", "vendor", ".next", ".venv", "venv", "__pycache__"];
        let mut stack = vec![self.root.clone()];
        let mut files = Vec::new();
        let mut total = 0usize;
        while let Some(dir) = stack.pop() {
            let Ok(entries) = fs::read_dir(&dir) else { continue };
            for entry in entries.flatten() {
                let path = entry.path();
                let Ok(kind) = entry.file_type() else { continue };
                if kind.is_symlink() { continue }
                let name = entry.file_name().to_string_lossy().into_owned();
                if kind.is_dir() {
                    if !SKIP.contains(&name.as_str()) && !name.starts_with('.') { stack.push(path); }
                    continue;
                }
                let lower_name = name.to_ascii_lowercase();
                if !kind.is_file() || files.len() >= MAX_FILES || lower_name.starts_with(".env")
                    || [".npmrc", ".pypirc", ".netrc", "credentials.json", "secrets.json", "service-account.json", "service_account.json", "id_rsa", "id_ed25519"].contains(&lower_name.as_str())
                    || [".pem", ".key", ".p12", ".pfx", ".keystore"].iter().any(|ext| lower_name.ends_with(ext))
                    || ["secret", "credential", "token"].iter().any(|needle| lower_name.contains(needle)) { continue }
                let Ok(meta) = entry.metadata() else { continue };
                if meta.len() > 16 * 1024 || total + meta.len() as usize > MAX_BYTES { continue }
                let ext = path.extension().and_then(|x| x.to_str()).unwrap_or("").to_ascii_lowercase();
                if !["js", "jsx", "ts", "tsx", "html", "css", "json", "py", "rs", "toml", "md", "yml", "yaml", "txt", "vue", "svelte"].contains(&ext.as_str()) { continue }
                let Ok(content) = fs::read_to_string(&path) else { continue };
                let rel = path.strip_prefix(&self.root).unwrap_or(&path).to_string_lossy().replace('\\', "/");
                total += content.len();
                files.push(format!("\n--- FILE: {rel} ---\n{}", content));
            }
            if files.len() >= MAX_FILES || total >= MAX_BYTES { break }
        }
        files.sort();
        Ok(files.join("\n"))
    }

    /// One folder level, so large projects can load lazily. "" is the root; folders end in "/".
    pub fn list(&self, rel: &str) -> Res<Vec<String>> {
        let dir = if rel.is_empty() { self.root.clone() } else { self.resolve(rel)? };
        let mut out = Vec::new();
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let kind = entry.file_type()?;
            if kind.is_symlink() { continue }
            let name = entry.file_name().to_string_lossy().into_owned();
            out.push(if kind.is_dir() { name + "/" } else { name });
        }
        out.sort();
        Ok(out)
    }

    /// Returns the text and a version to hand back to `write`. Non UTF-8 files are an error.
    pub fn read(&self, rel: &str) -> Res<(String, String)> {
        let path = self.resolve(rel)?;
        if fs::metadata(&path)?.len() > MAX_READ { return Err(FsError::TooLarge) }
        let text = fs::read_to_string(path)?;
        let v = version(text.as_bytes());
        Ok((text, v))
    }

    /// `expected` is None to create a file, or the version from `read` to replace it atomically.
    pub fn write(&self, rel: &str, text: &str, expected: Option<&str>) -> Res<String> {
        let path = self.resolve(rel)?;
        let temp = path.with_file_name(format!(".wb-tmp-{}-{}", std::process::id(), SEQ.fetch_add(1, Ordering::Relaxed)));
        let result = (|| -> Res<()> {
            let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&temp)?;
            file.write_all(text.as_bytes())?;
            file.sync_all()?;
            drop(file);
            match expected {
                None => fs::hard_link(&temp, &path)?, // fails if the target exists
                Some(v) => {
                    if fs::read(&path).map(|d| version(&d)).ok().as_deref() != Some(v) { return Err(FsError::Conflict) }
                    fs::set_permissions(&temp, fs::metadata(&path)?.permissions())?;
                    fs::rename(&temp, &path)?;
                }
            }
            Ok(())
        })();
        let _ = fs::remove_file(&temp);
        result?;
        Ok(version(text.as_bytes()))
    }

    pub fn create_dir(&self, rel: &str) -> Res<()> { Ok(fs::create_dir(self.resolve(rel)?)?) }

    /// Rename or move a file. Never overwrites. Folders are not supported yet.
    pub fn move_file(&self, from: &str, to: &str) -> Res<()> {
        let (from, to) = (self.resolve(from)?, self.resolve(to)?);
        fs::hard_link(&from, &to)?;
        Ok(fs::remove_file(from)?)
    }

    /// Deletes a file or an empty folder. Never recursive.
    pub fn delete(&self, rel: &str) -> Res<()> {
        let path = self.resolve(rel)?;
        if path.is_dir() { fs::remove_dir(path)? } else { fs::remove_file(path)? }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn temp(name: &str) -> (PathBuf, Workspace) {
        let dir = std::env::temp_dir().join(format!("wb-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("root")).unwrap();
        let ws = Workspace::open(&dir.join("root")).unwrap();
        (dir, ws)
    }
    #[test]
    fn ai_context_is_bounded_and_skips_generated_trees() {
        let (dir, ws) = temp("context");
        ws.write("main.js", "const answer = 42;", None).unwrap();
        fs::create_dir_all(dir.join("root/node_modules/pkg")).unwrap();
        fs::write(dir.join("root/node_modules/pkg/secret.js"), "must not be included").unwrap();
        let context = ws.context().unwrap();
        assert!(context.contains("main.js"));
        assert!(!context.contains("must not be included"));
    }

    #[test]
    fn refuses_escapes() {
        let (_, ws) = temp("escape");
        for bad in ["..", "../x", "a/../../x", "/etc/passwd", ""] {
            assert!(matches!(ws.write(bad, "x", None), Err(FsError::Outside)), "{bad}");
        }
    }
    #[test]
    fn conflicts_and_no_overwrite() {
        let (_, ws) = temp("conflict");
        let v = ws.write("a.txt", "one", None).unwrap();
        assert!(matches!(ws.write("a.txt", "two", None), Err(FsError::Exists)));
        ws.write("a.txt", "two", Some(&v)).unwrap();
        assert!(matches!(ws.write("a.txt", "three", Some(&v)), Err(FsError::Conflict)));
        ws.write("b.txt", "b", None).unwrap();
        assert!(matches!(ws.move_file("a.txt", "b.txt"), Err(FsError::Exists)));
        ws.create_dir("d").unwrap();
        ws.move_file("a.txt", "d/a.txt").unwrap();
        assert_eq!(ws.read("d/a.txt").unwrap().0, "two");
        assert!(ws.delete("d").is_err());
        assert_eq!(ws.list("").unwrap(), ["b.txt", "d/"]);
    }
    #[cfg(unix)]
    #[test]
    fn refuses_symlinks() {
        let (dir, ws) = temp("link");
        std::os::unix::fs::symlink(&dir, ws.root.join("out")).unwrap();
        assert!(matches!(ws.write("out/x", "x", None), Err(FsError::Symlink)));
        assert!(!dir.join("x").exists());
    }
}
