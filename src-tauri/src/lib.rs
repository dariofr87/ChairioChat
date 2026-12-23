// Desktop shell (Tauri 2): one window, overlay server, chat logs, start with Windows, Raid Now window, app icon,
// links open in your browser, data copied over from the Electron version on first start, iRacing telemetry bytes.
mod data;
mod irsdk;
mod legacy;
mod logs;
mod server;

use std::{
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

const OVERLAY_PORT: u16 = 3737; // fixed, must match src/features/overlays/bridge.ts
const EMOTE: &str = "01K6Z6407NE5FXN5D7YHY748S3"; // 7TV emote used as the app icon

/// The git checkout when the app runs from it (exe in <repo>/src-tauri/target/<profile>/): logs and start.bat live there.
fn repo_dir() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    exe.ancestors().skip(1).take(5).find(|d| d.join("start.bat").is_file() && d.join("src-tauri").is_dir()).map(Path::to_path_buf)
}

/// Pages of the app itself; anything else opens in the system browser.
fn is_app_url(u: &Url) -> bool {
    u.scheme() == "tauri"
        || u.host_str() == Some("tauri.localhost")
        || (matches!(u.host_str(), Some("localhost") | Some("127.0.0.1")) && u.port() == Some(5173))
}

fn open_outside(app: &AppHandle, u: &Url) {
    if matches!(u.scheme(), "http" | "https") {
        let _ = app.opener().open_url(u.as_str(), None::<&str>);
    }
}

/// Start with Windows. From a git checkout it runs start-tauri.bat (updates, then launches, as you do by hand).
/// Same Run entry as the Electron version, so whichever version you ran last is the one that starts.
#[tauri::command]
fn set_autostart(on: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        use winreg::{enums::*, RegKey};
        let run = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(r"Software\Microsoft\Windows\CurrentVersion\Run", KEY_SET_VALUE)
            .map_err(|e| e.to_string())?;
        let _ = run.delete_value("ChatDeck"); // the app's name before v2
        if on {
            let target = repo_dir().map(|d| d.join("start-tauri.bat")).or_else(|| std::env::current_exe().ok()).ok_or("no path")?;
            run.set_value("ChairioChat", &format!("\"{}\"", target.display())).map_err(|e| e.to_string())?;
        } else {
            let _ = run.delete_value("ChairioChat");
        }
    }
    #[cfg(not(windows))]
    let _ = on;
    Ok(())
}

/// Raid Now: Twitch's API can't skip the raid countdown, so open your Twitch popout chat (its raid banner has Raid Now).
#[tauri::command]
fn raid_window(app: AppHandle, channel: String) -> Result<(), String> {
    if channel.is_empty() || !channel.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Ok(());
    }
    let url: Url = format!("https://www.twitch.tv/popout/{channel}/chat?popout=").parse().map_err(|e| format!("{e}"))?;
    if let Some(w) = app.get_webview_window("raid") {
        let _ = w.navigate(url);
        let _ = w.set_focus();
        return Ok(());
    }
    let h = app.clone();
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    WebviewWindowBuilder::new(&app, "raid", WebviewUrl::External(url))
        .title("Twitch chat: Raid Now")
        .inner_size(420.0, 700.0)
        .additional_browser_args(&browser_args(&data)) // WebView2 needs the same flags in every window of one profile
        .on_navigation(move |u| {
            let twitch = u.host_str().is_some_and(|h| h == "twitch.tv" || h.ends_with(".twitch.tv"));
            if !twitch {
                open_outside(&h, u);
            }
            twitch
        })
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn raid_window_close(app: AppHandle) {
    if let Some(w) = app.get_webview_window("raid") {
        let _ = w.close();
    }
}

/// The Electron version's saved data (first start only; the page decides). None when there's nothing to copy.
#[tauri::command]
async fn legacy_storage(app: AppHandle) -> Option<std::collections::HashMap<String, String>> {
    let dir = app.path().config_dir().ok()?;
    tauri::async_runtime::spawn_blocking(move || legacy::find(&dir)).await.ok().flatten()
}

/// Window icon: build/icon.png in the checkout if present, else the 7TV emote (downloaded once, kept in the data folder).
async fn set_icon(win: WebviewWindow, data: PathBuf) {
    let own = repo_dir().map(|r| r.join("build").join("icon.png")).filter(|p| p.is_file());
    let cached = data.join("icon.png");
    let mut bytes = own.or(Some(cached.clone()).filter(|p| p.is_file())).and_then(|p| std::fs::read(p).ok());
    if bytes.is_none() {
        for f in ["4x_static.png", "4x.png", "3x.png"] {
            let Ok(r) = reqwest::get(format!("https://cdn.7tv.app/emote/{EMOTE}/{f}")).await else { continue };
            let Ok(b) = r.error_for_status().map(|r| r.bytes()) else { continue };
            let Ok(b) = b.await else { continue };
            if tauri::image::Image::from_bytes(&b).is_ok() {
                let _ = std::fs::create_dir_all(&data);
                let _ = std::fs::write(&cached, &b);
                bytes = Some(b.to_vec());
                break;
            }
        }
    }
    if let Some(img) = bytes.and_then(|b| tauri::image::Image::from_bytes(&b).ok()) {
        let _ = win.set_icon(img);
    }
}

/// The 'gpu' setting, saved for the next start (WebView2's browser flags are fixed once it starts).
#[tauri::command]
fn set_gpu(app: AppHandle, on: bool) {
    if let Ok(d) = app.path().app_data_dir() {
        let _ = std::fs::create_dir_all(&d);
        let _ = std::fs::write(d.join("perf.json"), format!("{{\"gpu\":{on}}}"));
    }
}

/// WebView2 flags (Windows): Tauri's defaults + the same memory savers as the Electron build.
fn browser_args(data: &Path) -> String {
    let gpu = std::fs::read_to_string(data.join("perf.json")).is_ok_and(|s| s.contains("\"gpu\":true"));
    let mut a = String::from("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --enable-features=NetworkServiceInProcess2");
    if !gpu {
        a.push_str(" --disable-gpu");
    }
    a
}

static ASKING: AtomicBool = AtomicBool::new(false);

pub fn run() {
    tauri::Builder::default()
        // A second launch focuses this window and asks which copy to keep (restarting picks up a new build).
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
            if ASKING.swap(true, Ordering::SeqCst) {
                return;
            }
            use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
            let h = app.clone();
            app.dialog()
                .message("ChairioChat is already open. Restart it (e.g. to load an update), or keep this window?")
                .title("ChairioChat is already open")
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom("Restart ChairioChat".into(), "Keep this window".into()))
                .show(move |restart| {
                    ASKING.store(false, Ordering::SeqCst);
                    if restart {
                        h.restart();
                    }
                });
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let repo = repo_dir();
            let data = app.path().app_data_dir()?;
            let log_dir = repo.as_ref().map(|r| r.join("logs")).unwrap_or_else(|| data.join("logs"));
            app.manage(logs::LogDir(log_dir, Default::default()));
            app.manage(data::DataDir(repo.as_ref().map(|r| r.join("data")).unwrap_or_else(|| data.join("data")), Default::default()));
            // Dev runs serve overlays from <repo>/dist; release builds from the files inside the exe.
            let dist = if cfg!(debug_assertions) { repo.as_ref().map(|r| r.join("dist")) } else { None };
            server::start(app.handle().clone(), OVERLAY_PORT, dist);

            let h = app.handle().clone();
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title(format!("ChairioChat v{}", app.package_info().version))
                .inner_size(1000.0, 820.0)
                .additional_browser_args(&browser_args(&data))
                .on_navigation(move |u| {
                    let ok = is_app_url(u);
                    if !ok {
                        open_outside(&h, u);
                    }
                    ok
                })
                .build()?;
            tauri::async_runtime::spawn(set_icon(win, data));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            set_autostart,
            set_gpu,
            raid_window,
            raid_window_close,
            legacy_storage,
            irsdk::irsdk_read,
            logs::log_append,
            logs::log_list,
            logs::log_read,
            logs::log_search,
            logs::log_open,
            data::data_read,
            data::data_write
        ])
        .run(tauri::generate_context!())
        .expect("error while running ChairioChat");
}
