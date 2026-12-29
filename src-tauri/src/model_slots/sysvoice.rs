//! Test clips for the hearing tests when the Kokoro voice isn't installed (owner, 2026-12-25: switching the
//! Hearing model failed with "couldn't make test clips: The natural voice isn't set up"). This computer's own
//! voice says the line: Windows' built-in speech (System.Speech), `say` on a Mac. 16 kHz mono WAV.
//! The text goes in through an environment variable, never into the script, so nothing in it can run.
use std::path::{Path, PathBuf};
use std::time::Duration;

static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// The PowerShell lines that write `OMNEX_SAY` to `OMNEX_SAY_OUT` as 16 kHz, 16-bit mono WAV.
pub const WINDOWS_SCRIPT: &str = "Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; \
$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono); \
$s.SetOutputToWaveFile($env:OMNEX_SAY_OUT, $f); $s.Speak($env:OMNEX_SAY); $s.Dispose()";

/// The program and its arguments for this computer (None: no built-in voice Omnex knows how to use).
pub fn plan(out: &Path) -> Option<(PathBuf, Vec<String>)> {
    if cfg!(windows) {
        Some((PathBuf::from("powershell.exe"), vec!["-NoProfile".into(), "-NonInteractive".into(), "-Command".into(), WINDOWS_SCRIPT.into()]))
    } else if cfg!(target_os = "macos") {
        Some((PathBuf::from("/usr/bin/say"), vec!["-o".into(), out.display().to_string(), "--data-format=LEI16@16000".into(), "--".into()]))
    } else {
        None
    }
}

/// `text` said by this computer's own voice, as WAV bytes.
pub async fn clip(text: &str) -> Result<Vec<u8>, String> {
    let out = std::env::temp_dir().join(format!("omnex-testclip-{}-{}.wav", std::process::id(), NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)));
    let (bin, mut args) = plan(&out).ok_or("this computer has no built-in voice Omnex can use")?;
    if cfg!(target_os = "macos") {
        args.push(text.to_string());
    }
    let mut c = crate::server::cmd::command(&bin, &args);
    c.env("OMNEX_SAY", text).env("OMNEX_SAY_OUT", &out);
    let r = tokio::time::timeout(Duration::from_secs(30), c.output()).await.map_err(|_| "the built-in voice took too long".to_string())?.map_err(|e| e.to_string())?;
    let bytes = std::fs::read(&out).map_err(|_| format!("the built-in voice made no audio ({})", String::from_utf8_lossy(&r.stderr).lines().last().unwrap_or("").trim()));
    let _ = std::fs::remove_file(&out);
    match bytes {
        Ok(b) if b.len() > 44 => Ok(b),
        Ok(_) => Err("the built-in voice made an empty clip".into()),
        Err(e) => Err(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_text_never_goes_into_the_script() {
        let (_, args) = plan(Path::new("x.wav")).unwrap_or_default();
        assert!(!args.iter().any(|a| a.contains("open notepad")));
        assert!(WINDOWS_SCRIPT.contains("$env:OMNEX_SAY)") && WINDOWS_SCRIPT.contains("16000"));
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn windows_says_a_command_as_a_wav_clip() {
        let wav = clip("open notepad").await.expect("System.Speech is part of Windows");
        assert_eq!(&wav[..4], b"RIFF");
        let (rate, samples) = crate::voice3::hearing::wav_to_f32(&wav).unwrap();
        assert_eq!(rate, 16000);
        assert!(samples.len() > 8000, "about a second of speech");
    }
}
