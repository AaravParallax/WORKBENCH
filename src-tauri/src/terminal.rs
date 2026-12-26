//! Interactive PTY sessions. The page picks a shell id, never a program path.
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::mpsc::{channel, sync_channel, Receiver, Sender};
use std::thread;

struct Session {
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn Child + Send + Sync>,
    input: Sender<Vec<u8>>,
    output: Receiver<Vec<u8>>,
    input_thread: Option<thread::JoinHandle<()>>,
    reader_thread: Option<thread::JoinHandle<()>>,
    exited_at: Option<std::time::Instant>, // when the shell was first seen ended
}
#[derive(Default)]
pub struct Terminals { next: u32, map: HashMap<u32, Session> }

fn has_exe(name: &str) -> bool {
    let exe = if cfg!(windows) { format!("{name}.exe") } else { name.to_string() };
    let Some(path) = std::env::var_os("PATH") else { return false };
    std::env::split_paths(&path).any(|dir| dir.join(&exe).is_file())
}

pub fn shells() -> Vec<&'static str> {
    if cfg!(windows) {
        let mut out = Vec::new();
        for s in ["powershell", "cmd", "pwsh"] {
            if s == "cmd" || has_exe(s) { out.push(s); }
        }
        out
    } else {
        let mut out = vec!["default"];
        for s in ["sh", "bash", "zsh"] {
            if has_exe(s) { out.push(s); }
        }
        out
    }
}
fn program(id: &str) -> Result<String, String> {
    if !shells().contains(&id) { return Err("Unknown shell".into()) }
    Ok(match id {
        "default" => std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into()),
        s if cfg!(windows) => format!("{s}.exe"),
        s => s.into(),
    })
}
/// A working directory inside `root`; symlinks and `..` cannot leave it.
pub fn inside(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    let dir = root.join(rel).canonicalize().map_err(|e| e.to_string())?;
    if !dir.starts_with(&root) || !dir.is_dir() { return Err("Directory is outside the project".into()) }
    Ok(dir)
}
fn size(cols: u16, rows: u16) -> PtySize { PtySize { cols: cols.clamp(2, 1000), rows: rows.clamp(1, 1000), pixel_width: 0, pixel_height: 0 } }

impl Terminals {
    pub fn open(&mut self, shell: &str, cwd: &Path, cols: u16, rows: u16) -> Result<u32, String> {
        if self.map.len() >= 12 { return Err("Too many terminals are open".into()) }
        let e = |e: &dyn std::fmt::Display| e.to_string();
        let pair = native_pty_system().openpty(size(cols, rows)).map_err(|x| e(&x))?;
        let mut cmd = CommandBuilder::new(program(shell)?);
        cmd.cwd(crate::runner::plain(cwd));
        cmd.env("TERM", "xterm-256color");
        let child = pair.slave.spawn_command(cmd).map_err(|x| e(&x))?;
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().map_err(|x| e(&x))?;
        let mut writer = pair.master.take_writer().map_err(|x| e(&x))?;
        let (input, typed) = channel::<Vec<u8>>();
        let input_thread = thread::spawn(move || {
            for data in typed {
                if writer.write_all(&data).and_then(|_| writer.flush()).is_err() { break }
            }
        });
        // Bounded: a flood of output blocks the shell instead of filling memory.
        let (tx, output) = sync_channel(256);
        let reader_thread = thread::spawn(move || {
            let mut buf = [0u8; 4096];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) if tx.send(buf[..n].to_vec()).is_err() => break,
                    Ok(_) => {}
                }
            }
        });
        self.next += 1;
        self.map.insert(self.next, Session {
            master: pair.master, child, input, output,
            input_thread: Some(input_thread), reader_thread: Some(reader_thread), exited_at: None,
        });
        Ok(self.next)
    }
    fn get(&mut self, id: u32) -> Result<&mut Session, String> { self.map.get_mut(&id).ok_or_else(|| "Terminal is closed".into()) }
    pub fn write(&mut self, id: u32, data: &str) -> Result<(), String> { self.get(id)?.input.send(data.into()).map_err(|_| "Terminal input closed".into()) }
    pub fn resize(&mut self, id: u32, cols: u16, rows: u16) -> Result<(), String> { self.get(id)?.master.resize(size(cols, rows)).map_err(|e| e.to_string()) }
    /// Pending output, plus the exit code once the shell has ended and output is drained.
    pub fn read(&mut self, id: u32) -> Result<(Vec<u8>, Option<u32>), String> {
        let s = self.get(id)?;
        let exit = s.child.try_wait().map_err(|e| e.to_string())?.map(|x| x.exit_code());
        if exit.is_some() && s.exited_at.is_none() { s.exited_at = Some(std::time::Instant::now()); }
        let out: Vec<u8> = s.output.try_iter().take(64).flatten().collect();
        // Prefer to wait for the PTY reader's EOF so buffered bytes are not lost. ConPTY can keep
        // the output pipe open after the shell exits, so allow a short grace period before reporting.
        let reader_done = s.reader_thread.as_ref().map_or(true, |t| t.is_finished());
        let grace_over = s.exited_at.is_some_and(|t| t.elapsed() >= std::time::Duration::from_millis(500));
        let done = if out.is_empty() && (reader_done || grace_over) { exit } else { None };
        Ok((out, done))
    }
    pub fn close(&mut self, id: u32) {
        let Some(mut s) = self.map.remove(&id) else { return };
        if matches!(s.child.try_wait(), Ok(None)) {
            if let Some(pid) = s.child.process_id() {
                let pid = pid.to_string();
                // Best-effort descendant cleanup before terminating the PTY leader.
                let _ = if cfg!(windows) { Command::new("taskkill").args(["/T", "/F", "/PID", &pid]).output() }
                        else { Command::new("pkill").args(["-KILL", "-s", &pid]).output() };
            }
            let _ = s.child.kill();
            let _ = s.child.wait();
        }
        // Dropping the input sender releases its writer thread; removing the
        // receiver releases a reader blocked on the bounded output channel.
        drop(s.input);
        drop(s.output);
        if let Some(t) = s.input_thread.take() { let _ = t.join(); }
        if let Some(t) = s.reader_thread.take() { let _ = t.join(); }
    }
    pub fn close_all(&mut self) { for id in self.map.keys().copied().collect::<Vec<_>>() { self.close(id) } }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};
    const SH: &str = if cfg!(windows) { "cmd" } else { "sh" };
    fn until(t: &mut Terminals, id: u32, needle: &str) -> Option<u32> {
        let (start, mut seen) = (Instant::now(), String::new());
        while start.elapsed() < Duration::from_secs(10) {
            let (out, exit) = t.read(id).unwrap();
            seen += &String::from_utf8_lossy(&out);
            if seen.contains("\x1b[6n") { t.write(id, "\x1b[1;1R").unwrap(); seen = seen.replace("\x1b[6n", ""); }
            if !needle.is_empty() && seen.contains(needle) || exit.is_some() { assert!(seen.contains(needle), "{seen}"); return exit }
            thread::sleep(Duration::from_millis(20));
        }
        panic!("timed out: {seen}")
    }
    #[test]
    fn sessions_io_cwd_resize_exit_and_kill() {
        let dir = std::env::temp_dir().join(format!("wbterm{}", std::process::id()));
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        let mut t = Terminals::default();
        let a = t.open(SH, &inside(&dir, "sub").unwrap(), 80, 24).unwrap();
        let b = t.open(SH, &dir, 80, 24).unwrap();
        t.write(a, "cd\r").unwrap();
        if !cfg!(windows) { t.write(a, "pwd\r").unwrap(); }
        until(&mut t, a, "sub");
        t.resize(a, 120, 40).unwrap();
        t.write(b, "exit 7\r").unwrap();
        assert_eq!(until(&mut t, b, ""), Some(7));
        t.close(a);
        assert!(t.read(a).is_err());
        t.close_all();
    }
    #[test]
    fn rejects_unknown_shells_and_escaping_paths() {
        assert!(program("calc.exe").is_err());
        assert!(inside(&std::env::temp_dir(), "..").is_err());
    }
}
