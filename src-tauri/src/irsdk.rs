// iRacing shared memory (Windows only): hands the page raw bytes; the page decodes them (src/features/iracing/irsdk.ts).
// Same as electron/irsdk.cjs. Reads are limited to what iRacing's own header says exists.
use tauri::ipc::Response;

/// Furthest byte the header says is in use (session info, variable list, data buffers).
pub fn extent(h: &[i32]) -> usize {
    let mut end = (112i64).max(h[5] as i64 + h[4] as i64).max(h[7] as i64 + h[6] as i64 * 144);
    for i in 0..(h[8].clamp(0, 4) as usize) {
        end = end.max(h[13 + 4 * i] as i64 + h[9] as i64);
    }
    end.max(0) as usize
}

#[cfg(windows)]
mod mem {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use windows_sys::Win32::System::Memory::{MapViewOfFile, OpenFileMappingW, FILE_MAP_READ};
    static VIEW: AtomicUsize = AtomicUsize::new(0); // kept for the app's lifetime; iRacing reuses the same mapping

    pub fn view() -> Option<*const u8> {
        let v = VIEW.load(Ordering::Relaxed);
        if v != 0 {
            return Some(v as *const u8);
        }
        let name: Vec<u16> = "Local\\IRSDKMemMapFileName".encode_utf16().chain([0]).collect();
        unsafe {
            let h = OpenFileMappingW(FILE_MAP_READ, 0, name.as_ptr());
            if h.is_null() {
                return None; // iRacing not running
            }
            let p = MapViewOfFile(h, FILE_MAP_READ, 0, 0, 0).Value as usize;
            if p == 0 {
                return None;
            }
            VIEW.store(p, Ordering::Relaxed);
            Some(p as *const u8)
        }
    }
}

#[cfg(windows)]
fn read(offset: usize, len: usize) -> Option<Vec<u8>> {
    let p = mem::view()?;
    let head = unsafe { std::slice::from_raw_parts(p, 112) };
    let h: Vec<i32> = head.chunks_exact(4).map(|c| i32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
    let end = extent(&h);
    if len == 0 || offset.checked_add(len)? > end || end > 64 << 20 {
        return None;
    }
    Some(unsafe { std::slice::from_raw_parts(p.add(offset), len) }.to_vec())
}

#[cfg(not(windows))]
fn read(_offset: usize, _len: usize) -> Option<Vec<u8>> {
    None
}

/// Raw bytes; empty when there is nothing to read (not Windows, iRacing never started, out of range).
#[tauri::command]
pub async fn irsdk_read(offset: u32, len: u32) -> Response {
    Response::new(read(offset as usize, len as usize).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    #[test]
    fn extent_covers_buffers() {
        let mut h = vec![0i32; 28];
        (h[4], h[5], h[6], h[7], h[8], h[9]) = (1000, 5000, 10, 144, 3, 800);
        (h[13], h[17], h[21]) = (20000, 30000, 40000);
        assert_eq!(super::extent(&h), 40800);
    }
}
