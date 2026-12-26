// Test-only stand-in for Tauri IPC over the real modules. Args: project root.
// Each stdin line is tab-separated hex fields (command, args...); each reply is "ok|err <hex>".
#![allow(dead_code)]
#[path = "../src-tauri/src/git.rs"]
mod git;
#[path = "../src-tauri/src/runner.rs"]
mod runner;
#[path = "../src-tauri/src/workspace.rs"]
mod workspace;
#[path = "../src-tauri/src/preview.rs"]
mod preview;
use std::io::BufRead;
use workspace::Workspace;

fn main() {
    let ws = Workspace::open(std::env::args().nth(1).unwrap().as_ref()).unwrap();
    let mut procs = runner::Runner::default();
    let preview = preview::Preview::start().unwrap();
    for line in std::io::stdin().lock().lines() {
        let line = line.unwrap();
        let a: Vec<String> = line.split('\t').map(|h| {
            let bytes = (0..h.len()).step_by(2).map(|i| u8::from_str_radix(&h[i..i + 2], 16).unwrap()).collect();
            String::from_utf8(bytes).unwrap()
        }).collect();
        let fs = |r: Result<String, workspace::FsError>| r.map_err(|e| e.to_string());
        let out: Result<String, String> = match a[0].as_str() {
            "ws_list" => fs(ws.list(&a[1]).map(|v| v.join("\0"))),
            "ws_read" => fs(ws.read(&a[1]).map(|(text, v)| format!("{v}\0{text}"))),
            "ws_write" => fs(ws.write(&a[1], &a[2], a.get(3).map(String::as_str))),
            "ws_mkdir" => fs(ws.create_dir(&a[1]).map(|_| String::new())),
            "ws_move" => fs(ws.move_file(&a[1], &a[2]).map(|_| String::new())),
            "ws_delete" => fs(ws.delete(&a[1]).map(|_| String::new())),
            "run_start" => procs.start(ws.root(), &a[1]).map(|id| id.to_string()),
            "run_poll" => procs.poll(a[1].parse().unwrap()).map(|(t, c)| format!("{}\0{t}", c.map_or(String::new(), |c| c.to_string()))),
            "run_stop" => procs.stop(a[1].parse().unwrap()).map(|_| String::new()),
            "service_start" => procs.service(ws.root(), &a[1]).map(|id| format!("{id}\0{}", runner::plain(ws.root()).display())),
            "service_send" => procs.send(a[1].parse().unwrap(), &a[2]).map(|_| String::new()),
            "git_op" => git::run(ws.root(), &a[1], &a[2]),
            "preview_set" => preview.set(&a[1]),
            other => Err(format!("unknown command {other}")),
        };
        let (tag, body) = match out { Ok(s) => ("ok", s), Err(e) => ("err", e) };
        println!("{tag} {}", body.bytes().map(|b| format!("{b:02x}")).collect::<String>());
    }
}
