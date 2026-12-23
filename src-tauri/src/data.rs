// Saved data that must survive a crash or a forced close (cRating balances): data/<name>.json next to logs/, shared with the
// Electron build. Written to a .tmp file and renamed, so a half-written file never replaces the last good one.
use std::path::PathBuf;
use tauri::State;

pub struct DataDir(pub PathBuf, pub tokio::sync::Mutex<()>); // the mutex keeps writes one at a time

fn ok_name(n: &str) -> bool {
    !n.is_empty() && n.len() <= 64 && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

#[tauri::command]
pub async fn data_read(dir: State<'_, DataDir>, name: String) -> Result<Option<String>, ()> {
    if !ok_name(&name) {
        return Ok(None);
    }
    Ok(tokio::fs::read_to_string(dir.0.join(format!("{name}.json"))).await.ok())
}

#[tauri::command]
pub async fn data_write(dir: State<'_, DataDir>, name: String, text: String) -> Result<(), ()> {
    if !ok_name(&name) {
        return Ok(());
    }
    let _one = dir.1.lock().await;
    let _ = tokio::fs::create_dir_all(&dir.0).await;
    let f = dir.0.join(format!("{name}.json"));
    let tmp = dir.0.join(format!("{name}.json.tmp"));
    if tokio::fs::write(&tmp, &text).await.is_ok() && tokio::fs::rename(&tmp, &f).await.is_ok() {
        return Ok(());
    }
    let _ = tokio::fs::write(&f, &text).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names() {
        assert!(ok_name("crating") && !ok_name("../x") && !ok_name("") && !ok_name("a.json"));
    }
}
