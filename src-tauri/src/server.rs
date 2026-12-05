// Local server for OBS (127.0.0.1 only): serves overlay pages and relays messages between the app and overlays.
// Same behavior as the old electron/server.cjs: last message per type is retained for overlays that connect later.
use axum::{
    body::Body,
    extract::{ws::Message, ws::WebSocket, FromRequestParts, State, WebSocketUpgrade},
    http::{header, Request, StatusCode},
    response::{IntoResponse, Response},
    Router,
};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
};
use tauri::AppHandle;
use tokio::sync::broadcast;

#[derive(Clone)]
struct Hub {
    app: AppHandle,
    dist: Option<PathBuf>, // dev builds: files from <repo>/dist; release builds: the files built into the exe
    port: u16,
    retained: Arc<Mutex<HashMap<String, String>>>,
    tx: broadcast::Sender<(u64, String)>,
    next: Arc<AtomicU64>,
}

fn mime(path: &str) -> &'static str {
    match path.rsplit('.').next() {
        Some("html") => "text/html",
        Some("js") => "text/javascript",
        Some("css") => "text/css",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("woff2") => "font/woff2",
        _ => "application/octet-stream",
    }
}

/// Only ChairioChat itself and overlay pages served here may connect. Browsers send an Origin, so a random website
/// can't push text onto your stream; tools without one (OBS docks, scripts) still can.
fn origin_ok(origin: Option<&str>, port: u16) -> bool {
    match origin {
        None | Some("null") | Some("file://") => true,
        Some(o) => {
            [
                "http://tauri.localhost",
                "https://tauri.localhost",
                "tauri://localhost",
                "http://localhost:5173",
                "http://127.0.0.1:5173",
            ]
            .contains(&o)
                || o == format!("http://127.0.0.1:{port}")
                || o == format!("http://localhost:{port}")
        }
    }
}

async fn handle(State(hub): State<Hub>, req: Request<Body>) -> Response {
    let is_ws = req
        .headers()
        .get(header::UPGRADE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.eq_ignore_ascii_case("websocket"));
    if is_ws {
        let origin = req.headers().get(header::ORIGIN).and_then(|v| v.to_str().ok()).map(str::to_owned);
        if !origin_ok(origin.as_deref(), hub.port) {
            return StatusCode::FORBIDDEN.into_response();
        }
        let (mut parts, _) = req.into_parts();
        return match WebSocketUpgrade::from_request_parts(&mut parts, &hub).await {
            Ok(ws) => ws.on_upgrade(move |socket| client(socket, hub)).into_response(),
            Err(e) => e.into_response(),
        };
    }
    let mut path = req.uri().path().to_string();
    if path == "/" {
        path = "/overlay.html".into();
    }
    if path.contains("..") {
        return StatusCode::NOT_FOUND.into_response();
    }
    let bytes = match &hub.dist {
        Some(dir) => tokio::fs::read(dir.join(path.trim_start_matches('/'))).await.ok(),
        None => hub.app.asset_resolver().get(path.clone()).map(|a| a.bytes),
    };
    match bytes {
        Some(b) => ([(header::CONTENT_TYPE, mime(&path))], b).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn client(mut socket: WebSocket, hub: Hub) {
    let me = hub.next.fetch_add(1, Ordering::Relaxed);
    let mut rx = hub.tx.subscribe();
    let first: Vec<String> = hub.retained.lock().unwrap().values().cloned().collect();
    for m in first {
        if socket.send(Message::Text(m.into())).await.is_err() {
            return;
        }
    }
    loop {
        tokio::select! {
            incoming = socket.recv() => match incoming {
                Some(Ok(Message::Text(t))) => {
                    let s = t.to_string();
                    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&s) {
                        if v.get("retain").and_then(|r| r.as_bool()) == Some(true) {
                            if let Some(ty) = v.get("type").and_then(|t| t.as_str()) {
                                hub.retained.lock().unwrap().insert(ty.to_string(), s.clone());
                            }
                        }
                        let _ = hub.tx.send((me, s));
                    }
                }
                Some(Ok(_)) => {}
                _ => break,
            },
            out = rx.recv() => match out {
                Ok((from, s)) if from != me => {
                    if socket.send(Message::Text(s.into())).await.is_err() { break; }
                }
                Ok(_) | Err(broadcast::error::RecvError::Lagged(_)) => {}
                Err(_) => break,
            },
        }
    }
}

/// Starts the server. Port taken (another copy or app): retries a few times, then runs without overlays.
pub fn start(app: AppHandle, port: u16, dist: Option<PathBuf>) {
    tauri::async_runtime::spawn(async move {
        let (tx, _) = broadcast::channel(512);
        let hub = Hub { app, dist, port, retained: Default::default(), tx, next: Default::default() };
        let router = Router::new().fallback(handle).with_state(hub);
        for _ in 0..6 {
            match tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
                Ok(l) => {
                    let _ = axum::serve(l, router).await;
                    return;
                }
                Err(e) => {
                    eprintln!("Overlay server could not start on port {port}: {e}");
                    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
                }
            }
        }
    });
}
