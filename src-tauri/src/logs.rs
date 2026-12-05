// Chat logs: logs/<channel>/<YYYY-MM-DD>.log, plain text. The viewer reads 64 KB chunks from the end; search streams
// line by line (newest days first, max 300 hits), so memory stays flat however big the files get.
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, path::PathBuf};
use tauri::State;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncSeekExt, BufReader};

pub struct LogDir(pub PathBuf, pub tokio::sync::Mutex<()>); // the mutex keeps appends in order

fn ok_chan(c: &str) -> bool {
    !c.is_empty() && c.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
}
fn ok_day(d: &str) -> bool {
    d.len() == 10 && d.chars().enumerate().all(|(i, ch)| if i == 4 || i == 7 { ch == '-' } else { ch.is_ascii_digit() })
}

#[derive(Deserialize)]
pub struct Line {
    channel: String,
    day: String,
    text: String,
}

#[tauri::command]
pub async fn log_append(dir: State<'_, LogDir>, batch: Vec<Line>) -> Result<(), ()> {
    let mut files: BTreeMap<PathBuf, String> = BTreeMap::new();
    for l in batch.iter().filter(|l| ok_chan(&l.channel) && ok_day(&l.day)) {
        let f = dir.0.join(&l.channel).join(format!("{}.log", l.day));
        let e = files.entry(f).or_default();
        e.push_str(&l.text.replace(['\r', '\n'], " "));
        e.push('\n');
    }
    let _order = dir.1.lock().await;
    for (f, text) in files {
        if let Some(p) = f.parent() {
            let _ = tokio::fs::create_dir_all(p).await;
        }
        use tokio::io::AsyncWriteExt;
        if let Ok(mut fh) = tokio::fs::OpenOptions::new().create(true).append(true).open(&f).await {
            let _ = fh.write_all(text.as_bytes()).await;
        }
    }
    Ok(())
}

async fn days(dir: &PathBuf, channel: &str) -> Vec<String> {
    let mut out = vec![];
    if let Ok(mut rd) = tokio::fs::read_dir(dir.join(channel)).await {
        while let Ok(Some(e)) = rd.next_entry().await {
            let name = e.file_name().to_string_lossy().to_string();
            if let Some(d) = name.strip_suffix(".log").filter(|d| ok_day(d)) {
                out.push(d.to_string());
            }
        }
    }
    out.sort();
    out.reverse();
    out
}

#[tauri::command]
pub async fn log_list(dir: State<'_, LogDir>) -> Result<BTreeMap<String, Vec<String>>, ()> {
    let mut out = BTreeMap::new();
    if let Ok(mut rd) = tokio::fs::read_dir(&dir.0).await {
        while let Ok(Some(e)) = rd.next_entry().await {
            let c = e.file_name().to_string_lossy().to_string();
            if ok_chan(&c) {
                let d = days(&dir.0, &c).await;
                if !d.is_empty() {
                    out.insert(c, d);
                }
            }
        }
    }
    Ok(out)
}

#[derive(Serialize)]
pub struct Chunk {
    lines: Vec<String>,
    offset: u64,
}

#[tauri::command]
pub async fn log_read(dir: State<'_, LogDir>, channel: String, day: String, before: Option<f64>) -> Result<Chunk, ()> {
    let empty = Chunk { lines: vec![], offset: 0 };
    if !ok_chan(&channel) || !ok_day(&day) {
        return Ok(empty);
    }
    let Ok(mut fh) = tokio::fs::File::open(dir.0.join(&channel).join(format!("{day}.log"))).await else { return Ok(empty) };
    let size = fh.metadata().await.map(|m| m.len()).unwrap_or(0);
    let end = before.filter(|b| b.is_finite() && *b >= 0.0).map(|b| (b as u64).min(size)).unwrap_or(size);
    let mut start = end.saturating_sub(65536);
    let mut buf = vec![0u8; (end - start) as usize];
    if fh.seek(std::io::SeekFrom::Start(start)).await.is_err() || fh.read_exact(&mut buf).await.is_err() {
        return Ok(empty);
    }
    if start > 0 {
        // drop the cut-off first line
        let nl = buf.iter().position(|&b| b == b'\n').map(|i| i + 1).unwrap_or(buf.len());
        start += nl as u64;
        buf.drain(..nl);
    }
    let text = String::from_utf8_lossy(&buf);
    Ok(Chunk { lines: text.split('\n').filter(|l| !l.is_empty()).map(str::to_owned).collect(), offset: start })
}

#[derive(Serialize)]
pub struct Hit {
    day: String,
    line: String,
}

#[tauri::command]
pub async fn log_search(dir: State<'_, LogDir>, channel: String, query: String) -> Result<Vec<Hit>, ()> {
    let q = query.trim().to_lowercase();
    let mut hits = vec![];
    if !ok_chan(&channel) || q.is_empty() {
        return Ok(hits);
    }
    for day in days(&dir.0, &channel).await {
        let Ok(f) = tokio::fs::File::open(dir.0.join(&channel).join(format!("{day}.log"))).await else { continue };
        let mut lines = BufReader::new(f).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if line.to_lowercase().contains(&q) {
                hits.push(Hit { day: day.clone(), line });
                if hits.len() >= 300 {
                    return Ok(hits);
                }
            }
        }
    }
    Ok(hits)
}

#[tauri::command]
pub async fn log_open(app: tauri::AppHandle, dir: State<'_, LogDir>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let _ = tokio::fs::create_dir_all(&dir.0).await;
    app.opener().open_path(dir.0.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names() {
        assert!(ok_chan("some_chan1") && !ok_chan("../x") && !ok_chan(""));
        assert!(ok_day("2026-12-05") && !ok_day("2026-1-05") && !ok_day("2026/12/05"));
    }
}
