//! Runs shell commands in a folder and collects their output. std only.
//! Unix stops the whole process group. Windows uses `taskkill /T`, which misses children whose parent already exited.
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

const MAX_BUFFER: usize = 8 << 20; // unread output kept per process; oldest is dropped

/// Windows canonical paths start with `\\?\`, which cmd.exe cannot use as a working folder.
pub fn plain(p: &Path) -> PathBuf {
    match p.to_str().and_then(|s| s.strip_prefix(r"\\?\")) {
        Some(s) if !s.starts_with("UNC\\") => PathBuf::from(s),
        _ => p.to_path_buf(),
    }
}

const DEBUG_BRIDGE: &str = include_str!("debug_bridge.js");

struct Proc { stdin: Option<ChildStdin>, child: Child, out: Arc<Mutex<Vec<u8>>>, readers: Vec<JoinHandle<()>>, code: Option<i32> }

#[derive(Default)]
pub struct Runner { procs: HashMap<u32, Proc>, next: u32 }

fn shell(command: &str) -> Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut c = Command::new("cmd");
        c.raw_arg(format!("/D /S /C \"{command}\"")).creation_flags(0x0800_0000); // no console window
        c
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        let mut c = Command::new("sh");
        c.arg("-c").arg(command).process_group(0);
        c
    }
}

fn kill_tree(pid: u32) {
    #[cfg(windows)]
    let mut c = { let mut c = Command::new("taskkill"); c.args(["/T", "/F", "/PID", &pid.to_string()]); c };
    #[cfg(unix)]
    let mut c = { let mut c = Command::new("kill"); c.args(["-KILL", "--", &format!("-{pid}")]); c };
    let _ = c.stdout(Stdio::null()).stderr(Stdio::null()).status();
}

fn collect(mut from: impl Read + Send + 'static, into: Arc<Mutex<Vec<u8>>>) -> JoinHandle<()> {
    thread::spawn(move || {
        let mut chunk = [0; 4096];
        while let Ok(n @ 1..) = from.read(&mut chunk) {
            let Ok(mut buf) = into.lock() else { break };
            buf.extend_from_slice(&chunk[..n]);
            let extra = buf.len().saturating_sub(MAX_BUFFER);
            buf.drain(..extra);
        }
    })
}

impl Runner {
    pub fn start(&mut self, dir: &Path, command: &str) -> Result<u32, String> {
        if command.trim().is_empty() || command.contains(['\n', '\r', '\0']) { return Err("Enter a single-line command".into()) }
        self.spawn(dir, shell(command), false)
    }

    /// The only long-lived helpers the page may talk to. Names are fixed; the page cannot supply a program.
    pub fn service(&mut self, dir: &Path, name: &str) -> Result<u32, String> {
        let command = match name {
            "debug" => {
                let mut c = Command::new("node");
                c.arg("-e").arg(DEBUG_BRIDGE);
                #[cfg(unix)]
                { use std::os::unix::process::CommandExt; c.process_group(0); }
                #[cfg(windows)]
                { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
                c
            }
            "python" => shell("pyright-langserver --stdio"),
            "typescript" => shell("typescript-language-server --stdio"),
            "html" => shell("vscode-html-language-server --stdio"),
            "css" => shell("vscode-css-language-server --stdio"),
            "json" => shell("vscode-json-language-server --stdio"),
            "rust" => shell("rust-analyzer"),
            _ => return Err("Unknown service".into()),
        };
        self.spawn(dir, command, true)
    }

    fn spawn(&mut self, dir: &Path, mut command: Command, pipe: bool) -> Result<u32, String> {
        if self.procs.values().filter(|p| p.code.is_none()).count() >= 8 { return Err("Eight processes are already running".into()) }
        let mut child = command.current_dir(plain(dir))
            // Stops Windows looking for programs in the project folder before PATH.
            .env("NoDefaultCurrentDirectoryInExePath", "1")
            .stdin(if pipe { Stdio::piped() } else { Stdio::null() })
            .stdout(Stdio::piped())
            .stderr(if pipe { Stdio::null() } else { Stdio::piped() }) // services speak protocol on stdout only
            .spawn().map_err(|e| e.to_string())?;
        let out = Arc::new(Mutex::new(Vec::new()));
        let mut readers = vec![collect(child.stdout.take().ok_or("no stdout")?, out.clone())];
        if let Some(err) = child.stderr.take() { readers.push(collect(err, out.clone())) }
        self.next += 1;
        self.procs.insert(self.next, Proc { stdin: child.stdin.take(), child, out, readers, code: None });
        Ok(self.next)
    }

    pub fn send(&mut self, id: u32, data: &str) -> Result<(), String> {
        let pipe = self.procs.get_mut(&id).and_then(|p| p.stdin.as_mut()).ok_or("That service is not running")?;
        pipe.write_all(data.as_bytes()).and_then(|_| pipe.flush()).map_err(|e| e.to_string())
    }

    /// New output since the last call, and the exit code once the process has ended and output is drained.
    pub fn poll(&mut self, id: u32) -> Result<(String, Option<i32>), String> {
        let p = self.procs.get_mut(&id).ok_or("No such process")?;
        if p.code.is_none() {
            if let Some(status) = p.child.try_wait().map_err(|e| e.to_string())? {
                #[cfg(unix)]
                kill_tree(p.child.id()); // background children would otherwise outlive the run
                p.code = Some(status.code().unwrap_or(-1));
            }
        }
        let done = p.readers.iter().all(|r| r.is_finished());
        let mut buf = p.out.lock().map_err(|e| e.to_string())?;
        // Hold back a UTF-8 character split between two reads.
        let end = match std::str::from_utf8(&buf) {
            Err(e) if e.error_len().is_none() && !done => e.valid_up_to(),
            _ => buf.len(),
        };
        let text = String::from_utf8_lossy(&buf[..end]).into_owned();
        buf.drain(..end);
        Ok((text, p.code.filter(|_| done)))
    }

    pub fn stop(&mut self, id: u32) -> Result<(), String> {
        let p = self.procs.get_mut(&id).ok_or("No such process")?;
        if p.code.is_none() {
            kill_tree(p.child.id());
            let _ = p.child.kill();
            p.code = Some(p.child.wait().map_err(|e| e.to_string())?.code().unwrap_or(-1));
        }
        Ok(())
    }

    pub fn stop_all(&mut self) {
        let ids: Vec<u32> = self.procs.keys().copied().collect();
        for id in ids { let _ = self.stop(id); }
    }
}

impl Drop for Runner { fn drop(&mut self) { self.stop_all() } }

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};
    fn finish(r: &mut Runner, id: u32) -> (String, i32) {
        let (start, mut all) = (Instant::now(), String::new());
        loop {
            let (text, code) = r.poll(id).unwrap();
            all += &text;
            if let Some(c) = code { return (all, c) }
            assert!(start.elapsed() < Duration::from_secs(10), "timed out: {all}");
            thread::sleep(Duration::from_millis(20));
        }
    }
    #[test]
    fn output_and_exit_code() {
        let mut r = Runner::default();
        let id = r.start(&std::env::temp_dir(), "echo out && echo err 1>&2 && exit 3").unwrap();
        let (text, code) = finish(&mut r, id);
        assert!(text.contains("out") && text.contains("err"), "{text}");
        assert_eq!(code, 3);
        assert!(r.start(&std::env::temp_dir(), "a\nb").is_err());
    }
    #[cfg(unix)]
    #[test]
    fn stop_kills_children_too() {
        let mut r = Runner::default();
        let id = r.start(&std::env::temp_dir(), "sleep 30 & sleep 30").unwrap();
        r.stop(id).unwrap();
        finish(&mut r, id); // ends only once every holder of the pipes is gone
    }
}
