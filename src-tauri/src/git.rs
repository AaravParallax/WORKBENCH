//! A fixed set of Git operations through the installed `git`. std only.
//! Hooks and fsmonitor are disabled. Filters configured in a repository's own .git/config can still run.
use std::fs;
use std::path::Path;
use std::process::Command;

fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    let hooks = if cfg!(windows) { "core.hooksPath=NUL" } else { "core.hooksPath=/dev/null" };
    let mut c = Command::new("git");
    c.args(["--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", hooks, "-c", "core.quotepath=false"])
        .args(args).current_dir(crate::runner::plain(dir)).env("GIT_TERMINAL_PROMPT", "0").env("GIT_EDITOR", "true");
    // Never wait on a hidden password prompt; keys must come from an agent or credential helper.
    if std::env::var_os("GIT_SSH_COMMAND").is_none() { c.env("GIT_SSH_COMMAND", "ssh -oBatchMode=yes"); }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let out = c.output().map_err(|e| format!("Could not run git: {e}"))?;
    if out.status.success() { return Ok(String::from_utf8_lossy(&out.stdout).into_owned()) }
    let err = if out.stderr.is_empty() { out.stdout } else { out.stderr };
    Err(redact(String::from_utf8_lossy(&err).trim()))
}

/// Removes `user:password@` from URLs before a message reaches the page.
fn redact(text: &str) -> String {
    text.split_inclusive(char::is_whitespace).map(|word| match (word.find("://"), word.rfind('@')) {
        (Some(s), Some(at)) if at > s => format!("{}***{}", &word[..s + 3], &word[at..]),
        _ => word.to_string(),
    }).collect()
}

/// True only when the opened folder is itself the repository root, never a parent's.
fn is_root(dir: &Path) -> bool {
    git(dir, &["rev-parse", "--show-toplevel"]).ok()
        .and_then(|top| fs::canonicalize(top.trim()).ok())
        .is_some_and(|top| fs::canonicalize(dir).is_ok_and(|d| d == top))
}

pub fn run(dir: &Path, op: &str, arg: &str) -> Result<String, String> {
    if op == "init" { return git(dir, &["init"]) }
    if !is_root(dir) { return Err("not-a-repository".into()) }
    let name = || if arg.is_empty() || arg.starts_with('-') { Err("Invalid name".to_string()) } else { Ok(arg) };
    let has_head = || git(dir, &["rev-parse", "--verify", "-q", "HEAD"]).is_ok();
    match op {
        "status" => git(dir, &["status", "--porcelain=v1", "-z", "-b", "--untracked-files=all"]),
        "diff" => git(dir, &["diff", "--no-ext-diff", "--no-textconv", "--", arg]),
        "diff-staged" => git(dir, &["diff", "--cached", "--no-ext-diff", "--no-textconv", "--", arg]),
        "stage" => git(dir, &["add", "--", arg]),
        "unstage" if has_head() => git(dir, &["reset", "-q", "HEAD", "--", arg]),
        "unstage" => git(dir, &["rm", "--cached", "-q", "--", arg]),
        "commit" if arg.trim().is_empty() => Err("Write a commit message".into()),
        "commit" => git(dir, &["commit", "-m", arg]),
        "log" if !has_head() => Ok(String::new()),
        "log" => git(dir, &["log", "-n", "30", "--format=%h  %s  (%an, %ar)"]),
        "branches" => git(dir, &["branch", "--format=%(HEAD)%(refname:short)"]),
        "branch-create" => git(dir, &["switch", "-c", name()?]),
        "switch" => git(dir, &["switch", name()?]),
        "branch-delete" => git(dir, &["branch", "-d", name()?]), // refuses unmerged work
        "merge" => git(dir, &["merge", "--no-edit", name()?]),
        "merge-abort" => git(dir, &["merge", "--abort"]),
        "ours" => git(dir, &["checkout", "--ours", "--", arg]).and_then(|_| git(dir, &["add", "--", arg])),
        "theirs" => git(dir, &["checkout", "--theirs", "--", arg]).and_then(|_| git(dir, &["add", "--", arg])),
        "restore" => git(dir, &["checkout", "--", arg]),
        "fetch" => git(dir, &["fetch", "--all", "--prune"]),
        "pull" => git(dir, &["pull", "--no-rebase", "--no-edit"]),
        "push" if git(dir, &["rev-parse", "--verify", "-q", "@{upstream}"]).is_ok() => git(dir, &["push"]),
        "push" => git(dir, &["push", "-u", "origin", "HEAD"]),
        "stash" => git(dir, &["stash", "push", "--include-untracked"]),
        "stash-pop" => git(dir, &["stash", "pop"]),
        "stash-list" => git(dir, &["stash", "list"]),
        "amend" if arg.trim().is_empty() => git(dir, &["commit", "--amend", "--no-edit"]),
        "amend" => git(dir, &["commit", "--amend", "-m", arg]),
        "graph" if !has_head() => Ok(String::new()),
        "graph" => git(dir, &["log", "--graph", "--all", "--decorate", "--oneline", "-n", "80"]),
        "blame" => git(dir, &["blame", "--date=short", "--", arg]),
        "show-head" => git(dir, &["show", &format!("HEAD:{arg}")]),
        "show-index" => git(dir, &["show", &format!(":{arg}")]),
        _ => Err("Unknown Git operation".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn redacts_and_refuses_option_names() {
        assert_eq!(redact("fatal: https://me:tok@host/x.git no"), "fatal: https://***@host/x.git no");
        let dir = std::env::temp_dir().join(format!("wb-git-b-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        run(&dir, "init", "").unwrap();
        assert_eq!(run(&dir, "branch-delete", "-D").unwrap_err(), "Invalid name");
    }
    #[test]
    fn stage_commit_and_refuse_parent_repo() {
        let dir = std::env::temp_dir().join(format!("wb-git-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("sub")).unwrap();
        run(&dir, "init", "").unwrap();
        for (k, v) in [("user.name", "t"), ("user.email", "t@t"), ("commit.gpgsign", "false")] { git(&dir, &["config", k, v]).unwrap(); }
        fs::write(dir.join("a.txt"), "one\n").unwrap();
        run(&dir, "stage", "a.txt").unwrap();
        run(&dir, "unstage", "a.txt").unwrap();
        assert!(run(&dir, "status", "").unwrap().contains("?? a.txt"));
        run(&dir, "stage", "a.txt").unwrap();
        assert!(run(&dir, "commit", " ").is_err());
        run(&dir, "commit", "first").unwrap();
        assert!(run(&dir, "log", "").unwrap().contains("first"));
        fs::write(dir.join("a.txt"), "two\n").unwrap();
        assert!(run(&dir, "diff", "a.txt").unwrap().contains("+two"));
        assert_eq!(run(&dir.join("sub"), "status", "").unwrap_err(), "not-a-repository");
    }
}
