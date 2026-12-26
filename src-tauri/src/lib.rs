//! Native commands. The page never supplies a root: only the OS folder dialog does.
mod ai;
mod git;
mod preview;
mod runner;
mod terminal;
mod workspace;

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{atomic::{AtomicU32, Ordering}, Mutex};
use tauri::{Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use runner::Runner;
use workspace::{FsError, Workspace};

static NEXT_WS: AtomicU32 = AtomicU32::new(1);

/// Every opened folder keeps its own id, so an old handle can never act on a newer folder.
#[derive(Default)]
struct Open(Mutex<HashMap<u32, Workspace>>);

fn with<T>(open: &State<'_, Open>, id: u32, f: impl FnOnce(&Workspace) -> Result<T, FsError>) -> Result<T, String> {
    let map = open.0.lock().map_err(|e| e.to_string())?;
    let ws = map.get(&id).ok_or("That folder is no longer open")?;
    f(ws).map_err(|e| e.to_string())
}

#[tauri::command]
async fn ws_open(app: tauri::AppHandle, open: State<'_, Open>) -> Result<Option<(u32, String)>, String> {
    let Some(picked) = app.dialog().file().blocking_pick_folder() else { return Ok(None) };
    let dir = picked.into_path().map_err(|e| e.to_string())?;
    let ws = Workspace::open(&dir).map_err(|e| e.to_string())?;
    let name = dir.file_name().map_or_else(|| "project".into(), |n| n.to_string_lossy().into_owned());
    let mut map = open.0.lock().map_err(|e| e.to_string())?;
    let id = NEXT_WS.fetch_add(1, Ordering::Relaxed);
    map.insert(id, ws);
    Ok(Some((id, name)))
}

#[tauri::command(async)]
fn ws_list(open: State<'_, Open>, id: u32, path: String) -> Result<Vec<String>, String> {
    with(&open, id, |w| w.list(&path))
}
#[tauri::command(async)]
fn ws_context(open: State<'_, Open>, id: u32) -> Result<String, String> {
    with(&open, id, |w| w.context())
}
#[tauri::command(async)]
fn ws_read(open: State<'_, Open>, id: u32, path: String) -> Result<(String, String), String> {
    with(&open, id, |w| w.read(&path))
}
#[tauri::command(async)]
fn ws_write(open: State<'_, Open>, id: u32, path: String, text: String, expected: Option<String>) -> Result<String, String> {
    with(&open, id, |w| w.write(&path, &text, expected.as_deref()))
}
#[tauri::command(async)]
fn ws_mkdir(open: State<'_, Open>, id: u32, path: String) -> Result<(), String> {
    with(&open, id, |w| w.create_dir(&path))
}
#[tauri::command(async)]
fn ws_move(open: State<'_, Open>, id: u32, from: String, to: String) -> Result<(), String> {
    with(&open, id, |w| w.move_file(&from, &to))
}
#[tauri::command(async)]
fn ws_delete(open: State<'_, Open>, id: u32, path: String) -> Result<(), String> {
    with(&open, id, |w| w.delete(&path))
}


#[tauri::command]
async fn ai_apply_edit(app: tauri::AppHandle, open: State<'_, Open>, id: u32, path: String, text: String, expected: String) -> Result<String, String> {
    if text.len() > 5 * 1024 * 1024 { return Err("Proposed file exceeds 5 MB".into()) }
    let lower = path.to_ascii_lowercase();
    let basename = lower.rsplit('/').next().unwrap_or(&lower);
    if path.split('/').any(|part| part.starts_with('.')) || basename.starts_with(".env")
        || [".npmrc", ".pypirc", ".netrc", "credentials.json", "secrets.json", "service-account.json", "service_account.json", "id_rsa", "id_ed25519"].contains(&basename)
        || [".pem", ".key", ".p12", ".pfx", ".keystore"].iter().any(|ext| lower.ends_with(ext))
        || ["secret", "credential", "token"].iter().any(|needle| lower.contains(needle)) {
        return Err("AI edits to hidden or credential-like files are blocked".into());
    }
    if !ask(&app, format!("Apply the reviewed AI edit to {path}?\n\nThis replaces the file contents. WORKBENCH will refuse if the file changed since review.")) { return Err("Edit cancelled".into()) }
    with(&open, id, |w| w.write(&path, &text, Some(&expected)))
}

#[derive(Default)]
struct Run(Mutex<Runner>, Mutex<HashSet<(PathBuf, String)>>);

fn root(open: &State<'_, Open>, id: u32) -> Result<PathBuf, String> {
    with(open, id, |w| Ok(w.root().to_path_buf()))
}

fn ask(app: &tauri::AppHandle, question: String) -> bool {
    app.dialog().message(question).title("WORKBENCH").buttons(MessageDialogButtons::OkCancel).blocking_show()
}

/// The page cannot start a command by itself: each new one needs approval in an OS dialog.
#[tauri::command]
async fn run_start(app: tauri::AppHandle, open: State<'_, Open>, run: State<'_, Run>, id: u32, command: String) -> Result<u32, String> {
    let dir = root(&open, id)?;
    let key = (dir.clone(), command.clone());
    if !run.1.lock().map_err(|e| e.to_string())?.contains(&key) {
        let question = format!("Run this command in {}?\n\n{command}", runner::plain(&dir).display());
        if !ask(&app, question) {
            return Err("Run cancelled".into());
        }
        run.1.lock().map_err(|e| e.to_string())?.insert(key);
    }
    run.0.lock().map_err(|e| e.to_string())?.start(&dir, &command)
}
/// The HTML preview runs from its own loopback origin under its own policy (see preview.rs).
#[tauri::command]
fn preview_set(preview: State<'_, preview::Preview>, html: String) -> Result<String, String> {
    preview.set(&html)
}
#[tauri::command(async)]
fn run_poll(run: State<'_, Run>, proc: u32) -> Result<(String, Option<i32>), String> {
    run.0.lock().map_err(|e| e.to_string())?.poll(proc)
}
#[tauri::command(async)]
fn run_stop(run: State<'_, Run>, proc: u32) -> Result<(), String> {
    run.0.lock().map_err(|e| e.to_string())?.stop(proc)
}
/// Debugger and language server. Each runs project code or reads it with your permissions, so ask first.
#[tauri::command]
async fn service_start(app: tauri::AppHandle, open: State<'_, Open>, run: State<'_, Run>, id: u32, name: String) -> Result<(u32, String), String> {
    let dir = root(&open, id)?;
    let shown = runner::plain(&dir).display().to_string();
    let key = (dir.clone(), format!("service:{name}"));
    if !run.1.lock().map_err(|e| e.to_string())?.contains(&key) {
        if !ask(&app, format!("Start the {name} service for {shown}?")) { return Err("Cancelled".into()) }
        run.1.lock().map_err(|e| e.to_string())?.insert(key);
    }
    let proc = run.0.lock().map_err(|e| e.to_string())?.service(&dir, &name)?;
    Ok((proc, shown))
}
#[tauri::command(async)]
fn service_send(run: State<'_, Run>, proc: u32, data: String) -> Result<(), String> {
    run.0.lock().map_err(|e| e.to_string())?.send(proc, &data)
}
/// Network and destructive operations need approval every time.
#[tauri::command]
async fn git_op(app: tauri::AppHandle, open: State<'_, Open>, id: u32, op: String, arg: String) -> Result<String, String> {
    let dir = root(&open, id)?;
    let risky = ["push", "pull", "fetch", "restore", "branch-delete", "merge", "merge-abort", "ours", "theirs", "amend"];
    if risky.contains(&op.as_str()) && !ask(&app, format!("Git {op} {arg}\nin {}?", runner::plain(&dir).display())) {
        return Err("Cancelled".into());
    }
    git::run(&dir, &op, &arg)
}

#[derive(Default)]
struct Term(Mutex<terminal::Terminals>, Mutex<HashSet<PathBuf>>);
impl Term {
    fn lock(&self) -> Result<std::sync::MutexGuard<'_, terminal::Terminals>, String> { self.0.lock().map_err(|e| e.to_string()) }
}
#[tauri::command]
fn term_shells() -> Vec<&'static str> { terminal::shells() }
/// A shell has your full permissions, so approve it once per folder.
#[tauri::command]
async fn term_open(app: tauri::AppHandle, open: State<'_, Open>, term: State<'_, Term>, folder: Option<u32>, shell: String, cwd: String, cols: u16, rows: u16) -> Result<u32, String> {
    let base = match folder {
        Some(id) => root(&open, id)?,
        None => app.path().home_dir().map_err(|e| e.to_string())?,
    };
    let dir = terminal::inside(&base, &cwd)?;
    if !term.1.lock().map_err(|e| e.to_string())?.contains(&base) {
        if !ask(&app, format!("Open a terminal in {}?\nIt can run any command you can.", runner::plain(&dir).display())) { return Err("Cancelled".into()) }
        term.1.lock().map_err(|e| e.to_string())?.insert(base);
    }
    term.lock()?.open(&shell, &dir, cols, rows)
}
#[tauri::command(async)]
fn term_write(term: State<'_, Term>, session: u32, data: String) -> Result<(), String> { term.lock()?.write(session, &data) }
#[tauri::command(async)]
fn term_read(term: State<'_, Term>, session: u32) -> Result<(Vec<u8>, Option<u32>), String> { term.lock()?.read(session) }
#[tauri::command(async)]
fn term_resize(term: State<'_, Term>, session: u32, cols: u16, rows: u16) -> Result<(), String> { term.lock()?.resize(session, cols, rows) }
#[tauri::command(async)]
fn term_close(term: State<'_, Term>, session: u32) -> Result<(), String> { term.lock()?.close(session); Ok(()) }

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Open::default())
        .manage(ai::Jobs::default())
        .manage(Run::default())
        .manage(Term::default())
        .manage(preview::Preview::start().expect("preview server could not start"))
        .invoke_handler(tauri::generate_handler![preview_set, ws_open, ws_list, ws_read, ws_context, ws_write, ws_mkdir, ws_move, ws_delete, run_start, run_poll, run_stop, git_op, service_start, service_send, term_shells, term_open, term_write, term_read, term_resize, term_close, ai::ai_store_key, ai::ai_remove_key, ai::ai_health, ai::ai_usage, ai::ai_chat_start, ai::ai_poll, ai::ai_cancel, ai_apply_edit])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                if let Ok(mut r) = app.state::<Run>().0.lock() { r.stop_all() }
                if let Ok(mut t) = app.state::<Term>().lock() { t.close_all() }
            }
        });
}
