//! Local link between Cove in a web browser and this tray app.
//!
//! The tray app answers on the first free port of [`PORTS`] (127.0.0.1 only):
//! - `GET  /status`  connection state for the calling Cove (connected, waiting, version, shortcut)
//! - `POST /connect` asks to connect the tray app to the calling Cove
//! - `POST /disconnect` forgets the server, only when called by the connected Cove
//!
//! The Cove server is always the browser-supplied `Origin` of the request, never a value
//! from the request body. Connecting needs the user's approval in a bundled Cove window,
//! so a random website can't silently point Search and Jump at itself.

use std::{
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    thread,
    time::{Duration, Instant},
};

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::{clear_server, current_server, current_shortcut, normalize_origin, open_connect_window, pretty_shortcut, AppState};

/// Keep in sync with `TRAY_PORTS` in `artifacts/cove/src/lib/desktop.ts`.
pub const PORTS: [u16; 3] = [47615, 47616, 47617];
/// After the user declines, the same site can't ask again for a while.
const DECLINE_COOLDOWN: Duration = Duration::from_secs(60);
const MAX_HEADER_BYTES: usize = 16 * 1024;

pub fn start(app: AppHandle) {
    thread::spawn(move || {
        let bound = PORTS
            .iter()
            .find_map(|port| TcpListener::bind(("127.0.0.1", *port)).ok().map(|l| (l, *port)));
        let Some((listener, port)) = bound else {
            eprintln!("Cove: browser connection unavailable, ports {PORTS:?} are all in use");
            return;
        };
        for stream in listener.incoming().flatten() {
            let app = app.clone();
            thread::spawn(move || handle(&app, stream, port));
        }
    });
}

struct Request {
    method: String,
    path: String,
    host: Option<String>,
    origin: Option<String>,
}

fn read_request(stream: &mut TcpStream) -> Option<Request> {
    stream.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
    let mut buf = Vec::with_capacity(1024);
    let mut chunk = [0u8; 1024];
    let header_end = loop {
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break i + 4;
        }
        if buf.len() > MAX_HEADER_BYTES {
            return None;
        }
        let n = stream.read(&mut chunk).ok()?;
        if n == 0 {
            return None;
        }
        buf.extend_from_slice(&chunk[..n]);
    };
    let head = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = head.split("\r\n");
    let mut first = lines.next()?.split_whitespace();
    let method = first.next()?.to_ascii_uppercase();
    let path = first.next()?.split('?').next()?.to_string();
    let (mut host, mut origin, mut length) = (None, None, 0usize);
    for line in lines {
        let Some((key, value)) = line.split_once(':') else { continue };
        let value = value.trim().to_string();
        match key.trim().to_ascii_lowercase().as_str() {
            "host" => host = Some(value),
            "origin" => origin = Some(value),
            "content-length" => length = value.parse().unwrap_or(0),
            _ => {}
        }
    }
    // Drain a small body so closing the socket doesn't reset the connection.
    let mut remaining = length.min(MAX_HEADER_BYTES).saturating_sub(buf.len() - header_end);
    while remaining > 0 {
        let n = stream.read(&mut chunk).ok()?;
        if n == 0 {
            break;
        }
        remaining = remaining.saturating_sub(n);
    }
    Some(Request { method, path, host, origin })
}

/// Only exact http(s) origins, e.g. "https://cove.example.com" (not "null").
fn valid_origin(origin: &str) -> Option<String> {
    let normalized = normalize_origin(origin).ok()?;
    normalized.eq_ignore_ascii_case(origin).then_some(normalized)
}

/// Blocks DNS rebinding: the browser must be talking to us by our loopback name.
fn valid_host(host: Option<&str>, port: u16) -> bool {
    host.is_some_and(|h| h == format!("127.0.0.1:{port}") || h.eq_ignore_ascii_case(&format!("localhost:{port}")))
}

fn respond(stream: &mut TcpStream, status: &str, origin: Option<&str>, body: Option<Value>) {
    let body = body.map(|b| b.to_string()).unwrap_or_default();
    let mut head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\nVary: Origin\r\n",
        body.len()
    );
    if let Some(origin) = origin {
        head.push_str(&format!(
            "Access-Control-Allow-Origin: {origin}\r\n\
             Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
             Access-Control-Allow-Headers: Content-Type\r\n\
             Access-Control-Allow-Private-Network: true\r\n\
             Access-Control-Max-Age: 600\r\n"
        ));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body.as_bytes());
    let _ = stream.flush();
}

fn status(app: &AppHandle, origin: &str) -> Value {
    let server = current_server(app);
    let state = app.state::<AppState>();
    let pending = state.pending_connect.lock().unwrap().as_deref() == Some(origin);
    let shortcut = current_shortcut(app);
    json!({
        "app": "cove-desktop",
        "version": app.package_info().version.to_string(),
        "platform": std::env::consts::OS,
        "connected": server.as_deref() == Some(origin),
        "configured": server.is_some(),
        "pending": pending,
        "shortcutLabel": pretty_shortcut(&shortcut),
        "shortcut": shortcut,
    })
}

fn connect(app: &AppHandle, origin: &str) -> (&'static str, Value) {
    if current_server(app).as_deref() == Some(origin) {
        return ("200 OK", status(app, origin));
    }
    let state = app.state::<AppState>();
    {
        let declined = state.declined.lock().unwrap();
        if let Some((who, when)) = declined.as_ref() {
            if who == origin && when.elapsed() < DECLINE_COOLDOWN {
                return (
                    "429 Too Many Requests",
                    json!({ "error": "The connection was declined in Cove. Try again in a minute." }),
                );
            }
        }
    }
    *state.pending_connect.lock().unwrap() = Some(origin.to_string());
    open_connect_window(app);
    ("202 Accepted", status(app, origin))
}

/// Only the Cove the tray app is connected to may disconnect it, so another site
/// can't knock the user's connection off.
fn disconnect(app: &AppHandle, origin: &str) -> (&'static str, Value) {
    if current_server(app).as_deref() != Some(origin) {
        return ("409 Conflict", json!({ "error": "The tray app isn't connected to this Cove." }));
    }
    let app2 = app.clone();
    // Window changes must run on the main thread.
    let (tx, rx) = std::sync::mpsc::channel();
    let _ = app.run_on_main_thread(move || {
        let _ = tx.send(clear_server(&app2));
    });
    match rx.recv_timeout(Duration::from_secs(5)) {
        Ok(Ok(())) => ("200 OK", status(app, origin)),
        Ok(Err(e)) => ("500 Internal Server Error", json!({ "error": e })),
        Err(_) => ("500 Internal Server Error", json!({ "error": "The tray app didn't finish disconnecting." })),
    }
}

fn handle(app: &AppHandle, mut stream: TcpStream, port: u16) {
    let Some(req) = read_request(&mut stream) else { return };
    let origin = req.origin.as_deref().and_then(valid_origin);
    let (Some(origin), true) = (origin, valid_host(req.host.as_deref(), port)) else {
        respond(&mut stream, "403 Forbidden", None, Some(json!({ "error": "Forbidden" })));
        return;
    };
    match (req.method.as_str(), req.path.as_str()) {
        ("OPTIONS", _) => respond(&mut stream, "204 No Content", Some(&origin), None),
        ("GET", "/status") => respond(&mut stream, "200 OK", Some(&origin), Some(status(app, &origin))),
        ("POST", "/connect") => {
            let (code, body) = connect(app, &origin);
            respond(&mut stream, code, Some(&origin), Some(body));
        }
        ("POST", "/disconnect") => {
            let (code, body) = disconnect(app, &origin);
            respond(&mut stream, code, Some(&origin), Some(body));
        }
        _ => respond(&mut stream, "404 Not Found", Some(&origin), Some(json!({ "error": "Not found" }))),
    }
}

/// Remembers a declined request so the same site can't keep popping the window up.
pub fn record_decline(app: &AppHandle, origin: String) {
    *app.state::<AppState>().declined.lock().unwrap() = Some((origin, Instant::now()));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_exact_web_origins() {
        assert_eq!(valid_origin("https://cove.example.com").as_deref(), Some("https://cove.example.com"));
        assert_eq!(valid_origin("http://localhost:5173").as_deref(), Some("http://localhost:5173"));
        assert!(valid_origin("null").is_none());
        assert!(valid_origin("https://cove.example.com/path").is_none());
        assert!(valid_origin("chrome-extension://abc").is_none());
    }

    #[test]
    fn rejects_rebound_hosts() {
        assert!(valid_host(Some("127.0.0.1:47615"), 47615));
        assert!(valid_host(Some("localhost:47615"), 47615));
        assert!(!valid_host(Some("evil.example:47615"), 47615));
        assert!(!valid_host(None, 47615));
    }
}
