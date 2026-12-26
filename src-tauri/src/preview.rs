//! Serves the HTML preview from its own loopback origin.
//! The app's strict CSP never applies to the preview document, so user scripts run only there.
//! The preview is a sandboxed iframe on a different origin, so it cannot reach the app's DOM or storage.
use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::thread;

/// Policy for the preview document only. Inline script and style are allowed here and nowhere else.
pub const POLICY: &str = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'";
const MAX_HTML: usize = 16 << 20;

pub struct Preview {
    port: u16,
    current: Arc<Mutex<(String, String)>>, // (unguessable id, html)
}

fn random_id() -> String {
    format!("{:016x}{:016x}", RandomState::new().build_hasher().finish(), RandomState::new().build_hasher().finish())
}

impl Preview {
    pub fn start() -> Result<Preview, String> {
        let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let current = Arc::new(Mutex::new((random_id(), String::new())));
        let shared = current.clone();
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let shared = shared.clone();
                thread::spawn(move || serve(stream, &shared));
            }
        });
        Ok(Preview { port, current })
    }

    /// Replaces the preview document and returns the URL that displays it.
    pub fn set(&self, html: &str) -> Result<String, String> {
        if html.len() > MAX_HTML { return Err("Preview is too large".into()) }
        let id = random_id();
        *self.current.lock().map_err(|e| e.to_string())? = (id.clone(), html.to_string());
        Ok(format!("http://127.0.0.1:{}/{id}", self.port))
    }
}

fn serve(stream: TcpStream, current: &Mutex<(String, String)>) {
    let mut reader = BufReader::new(match stream.try_clone() { Ok(s) => s, Err(_) => return });
    let mut line = String::new();
    if reader.read_line(&mut line).is_err() { return }
    for _ in 0..100 { // drain headers
        let mut h = String::new();
        if reader.read_line(&mut h).is_err() || h.trim().is_empty() { break }
    }
    let mut parts = line.split_whitespace();
    let (method, target) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    let path = target.split('?').next().unwrap_or("").trim_start_matches('/').to_string();
    let (id, html) = match current.lock() { Ok(g) => g.clone(), Err(_) => return };
    let mut out = stream;
    if method == "GET" && !path.is_empty() && path == id {
        let _ = write_response(&mut out, "200 OK", &html);
    } else {
        let _ = write_response(&mut out, "404 Not Found", "Not found");
    }
}

fn write_response(out: &mut TcpStream, status: &str, body: &str) -> std::io::Result<()> {
    let csp = if status.starts_with("200") { format!("Content-Security-Policy: {POLICY}\r\n") } else { String::new() };
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\n{csp}X-Content-Type-Options: nosniff\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\nContent-Length: {}\r\n\r\n",
        body.len()
    );
    out.write_all(head.as_bytes())?;
    out.write_all(body.as_bytes())?;
    out.flush()
}
