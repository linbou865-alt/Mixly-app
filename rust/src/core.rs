//! Logika murni, tanpa JNI. Gampang dites.

use std::fs;
use std::io;
use std::path::Path;
use std::time::SystemTime;

/// FNV-1a 64 bit.
pub fn fnv1a(data: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in data {
        h ^= b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

/// Kunci file cache: 16 digit hex.
pub fn cache_key(url: &str) -> String {
    format!("{:016x}", fnv1a(url.as_bytes()))
}

/// Hapus file tertua (menurut waktu ubah) sampai total ukuran <= max_bytes.
/// File ".tmp" yang masih ditulis dilewati. Balik: byte yang dibuang.
pub fn prune_dir(dir: &Path, max_bytes: u64) -> io::Result<u64> {
    let mut files: Vec<(SystemTime, u64, std::path::PathBuf)> = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let meta = entry.metadata()?;
        if !meta.is_file() {
            continue;
        }
        let path = entry.path();
        if path.extension().map_or(false, |e| e == "tmp") {
            continue;
        }
        let mtime = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
        files.push((mtime, meta.len(), path));
    }

    let mut total: u64 = files.iter().map(|f| f.1).sum();
    if total <= max_bytes {
        return Ok(0);
    }

    files.sort_by_key(|f| f.0); // tertua dulu
    let mut freed = 0u64;
    for (_, len, path) in files {
        if total <= max_bytes {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            total -= len;
            freed += len;
        }
    }
    Ok(freed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn fnv_known_values() {
        assert_eq!(fnv1a(b""), 0xcbf2_9ce4_8422_2325);
        assert_eq!(fnv1a(b"a"), 0xaf63_dc4c_8601_ec8c);
        assert_eq!(fnv1a(b"foobar"), 0x8594_4171_f739_67e8);
    }

    #[test]
    fn key_is_16_hex() {
        let k = cache_key("https://example.com/cover.jpg");
        assert_eq!(k.len(), 16);
        assert!(k.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn prune_removes_oldest_first() {
        let dir = std::env::temp_dir().join(format!("wf_prune_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let now = SystemTime::now();
        for (name, age) in [("old", 300u64), ("mid", 200), ("new", 100)] {
            let p = dir.join(name);
            fs::write(&p, vec![0u8; 100]).unwrap();
            let f = fs::File::options().write(true).open(&p).unwrap();
            f.set_modified(now - Duration::from_secs(age)).unwrap();
        }

        let freed = prune_dir(&dir, 150).unwrap();
        assert_eq!(freed, 200);
        assert!(!dir.join("old").exists());
        assert!(!dir.join("mid").exists());
        assert!(dir.join("new").exists());

        assert_eq!(prune_dir(&dir, 150).unwrap(), 0);
        let _ = fs::remove_dir_all(&dir);
    }
}
