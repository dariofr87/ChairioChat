// First start after moving from Electron: reads the Electron app's localStorage (login, settings, bot, history...)
// so the page can copy it into its own storage. Electron kept it in Chromium's LevelDB under %APPDATA%\ChairioChat
// (or %APPDATA%\ChatDeck, the app's name before v2). That folder is only read, never changed.
use std::{collections::HashMap, path::Path};

/// Chromium localStorage strings: first byte 0 = UTF-16LE, 1 = Latin-1.
fn decode(b: &[u8]) -> Option<String> {
    match b.split_first()? {
        (0, rest) => Some(String::from_utf16_lossy(&rest.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect::<Vec<_>>())),
        (1, rest) => Some(rest.iter().map(|&c| c as char).collect()),
        _ => None,
    }
}

/// Keys look like "_file://\0<encoded key>" for the Electron page (it was loaded from a file).
pub fn read_leveldb(dir: &Path) -> Option<HashMap<String, String>> {
    // Copy first: Electron may hold the LOCK, and opening a database can write to it.
    let tmp = std::env::temp_dir().join(format!("chairiochat-legacy-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).ok()?;
    for e in std::fs::read_dir(dir).ok()?.flatten() {
        let name = e.file_name();
        if name != "LOCK" && e.path().is_file() {
            std::fs::copy(e.path(), tmp.join(&name)).ok()?;
        }
    }
    let mut out = HashMap::new();
    {
        let mut db = rusty_leveldb::DB::open(&tmp, rusty_leveldb::Options::default()).ok()?;
        let mut it = db.new_iter().ok()?;
        let prefix = b"_file://\0";
        while let Some((k, v)) = rusty_leveldb::LdbIterator::next(&mut it) {
            if let Some(rest) = k.strip_prefix(prefix) {
                if let (Some(key), Some(val)) = (decode(rest), decode(&v)) {
                    out.insert(key, val);
                }
            }
        }
    }
    let _ = std::fs::remove_dir_all(&tmp);
    Some(out)
}

/// The newest Electron data folder that has saved data: ChairioChat first, then ChatDeck.
pub fn find(config_dir: &Path) -> Option<HashMap<String, String>> {
    ["ChairioChat", "ChatDeck"]
        .iter()
        .map(|n| config_dir.join(n).join("Local Storage").join("leveldb"))
        .filter(|p| p.is_dir())
        .find_map(|p| read_leveldb(&p).filter(|m| !m.is_empty()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn decodes_both_encodings() {
        assert_eq!(decode(&[1, b'h', b'i']).as_deref(), Some("hi"));
        assert_eq!(decode(&[0, b'h', 0, 0xe9, 0]).as_deref(), Some("hé"));
        assert_eq!(decode(&[7]), None);
    }
}
