//! Unpacks `.tar.bz2` downloads inside Omnex (owner, 2026-12-25: the Kokoro voice sat at "100%" forever).
//! Windows' own tar.exe has no bzip2 of its own: it starts an outside `bzip2` program and waits for it forever
//! when there is none (measured: 0 CPU for 11 minutes after the first file). Pure Rust here, no programs.
//! The `tar` crate refuses entries that would land outside `dest` ("../" or absolute paths).
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Unpacks `archive` (a .tar.bz2) into `dest`.
pub fn unpack_tar_bz2(archive: &Path, dest: &Path) -> Result<(), String> {
    let f = File::open(archive).map_err(|e| format!("couldn't open the download: {e}"))?;
    std::fs::create_dir_all(dest).map_err(|e| format!("couldn't make {}: {e}", dest.display()))?;
    let mut a = tar::Archive::new(bzip2::read::MultiBzDecoder::new(BufReader::with_capacity(1 << 20, f)));
    a.set_preserve_permissions(false);
    a.set_overwrite(true);
    a.unpack(dest).map_err(|e| format!("unpacking failed: {e}"))
}

/// The same, off the async threads, with a 30-minute limit.
pub async fn unpack(archive: PathBuf, dest: PathBuf) -> Result<(), String> {
    let job = tokio::task::spawn_blocking(move || unpack_tar_bz2(&archive, &dest));
    tokio::time::timeout(Duration::from_secs(30 * 60), job).await.map_err(|_| "unpacking took too long".to_string())?.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-untar-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn make(path: &Path, files: &[(&str, &[u8])]) {
        let enc = bzip2::write::BzEncoder::new(File::create(path).unwrap(), bzip2::Compression::fast());
        let mut b = tar::Builder::new(enc);
        for (name, data) in files {
            let mut h = tar::Header::new_gnu();
            h.set_size(data.len() as u64);
            h.set_mode(0o644);
            h.set_cksum();
            b.append_data(&mut h, name, *data).unwrap();
        }
        b.into_inner().unwrap().finish().unwrap().flush().unwrap();
    }

    #[test]
    fn a_kokoro_style_archive_unpacks_without_any_outside_program() {
        let d = tmp("ok");
        let arc = d.join("kokoro.tar.bz2.part");
        let big = vec![7u8; 3 * 1024 * 1024];
        make(&arc, &[("kokoro-multi-lang-v1_0/lexicon-us-en.txt", b"hello"), ("kokoro-multi-lang-v1_0/model.onnx", &big)]);
        unpack_tar_bz2(&arc, &d.join("voices")).unwrap();
        let out = d.join("voices").join("kokoro-multi-lang-v1_0");
        assert_eq!(std::fs::read(out.join("lexicon-us-en.txt")).unwrap(), b"hello");
        assert_eq!(std::fs::metadata(out.join("model.onnx")).unwrap().len(), big.len() as u64);
        // Again over a half-unpacked folder (a stopped earlier try): overwritten, no error.
        unpack_tar_bz2(&arc, &d.join("voices")).unwrap();
    }

    #[test]
    fn a_broken_download_fails_with_a_message() {
        let d = tmp("bad");
        let arc = d.join("x.tar.bz2");
        std::fs::write(&arc, b"not an archive").unwrap();
        let e = unpack_tar_bz2(&arc, &d.join("out")).unwrap_err();
        assert!(e.starts_with("unpacking failed"), "{e}");
        assert!(unpack_tar_bz2(&d.join("missing.tar.bz2"), &d.join("out")).unwrap_err().starts_with("couldn't open"));
    }
}
