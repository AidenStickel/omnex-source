//! Voice Studio effects: deterministic ffmpeg filter presets. Every call is an argument list for
//! ffmpeg itself (never a shell string), so file names with spaces or quotes are passed as they are.
//!
//! Chain order: resample to 48 kHz → noise cleanup → pitch and speed → roughness → character effects →
//! room → volume → loudness leveling → pauses → fades → output rate.

use std::path::Path;

use serde::{Deserialize, Serialize};

/// Working rate inside the chain: pitch shifting needs a known rate.
const RATE: u32 = 48_000;

/// Character effects and rooms, by id (matches EFFECT_IDS in src/lib/voice/studio/design.ts).
pub const CHARACTER: &[&str] = &["robot", "radio", "phone", "monster", "small_creature", "cave", "megaphone"];
pub const ROOMS: &[&str] = &["small_room", "hall", "outdoors", "helmet"];

#[derive(Deserialize, Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Fx {
    /// Character effects and rooms, in order (ids from CHARACTER and ROOMS).
    pub effects: Vec<String>,
    /// Semitones, -12 … 12.
    pub pitch: f64,
    /// Tempo change without a pitch change, 0.5 … 2 (1 = none; engines that do speed themselves send 1).
    pub speed: f64,
    pub gain_db: f64,
    /// 0 … 1: a little grit for designed voices.
    pub roughness: f64,
    /// Loudness leveling to `level_lufs` (EBU R128, one pass).
    pub level: bool,
    pub level_lufs: f64,
    pub denoise: bool,
    pub fade_in: f64,
    pub fade_out: f64,
    pub pause_before: f64,
    pub pause_after: f64,
}

impl Default for Fx {
    fn default() -> Self {
        Fx { effects: vec![], pitch: 0.0, speed: 1.0, gain_db: 0.0, roughness: 0.0, level: false, level_lufs: -16.0, denoise: false, fade_in: 0.0, fade_out: 0.0, pause_before: 0.0, pause_after: 0.0 }
    }
}

fn f(x: f64) -> String {
    let s = format!("{x:.4}");
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s.is_empty() || s == "-0" { "0".into() } else { s.to_string() }
}

/// atempo accepts 0.5 … 2 per stage (older ffmpeg); longer changes are split into stages.
pub fn atempo(factor: f64) -> Vec<String> {
    let mut out = Vec::new();
    let mut t = factor.clamp(0.25, 4.0);
    while t > 2.0 {
        out.push("atempo=2".to_string());
        t /= 2.0;
    }
    while t < 0.5 {
        out.push("atempo=0.5".to_string());
        t /= 0.5;
    }
    if (t - 1.0).abs() > 1e-4 {
        out.push(format!("atempo={}", f(t)));
    }
    out
}

/// Pitch by `ratio` with the length kept (asetrate then atempo back), times an extra tempo change.
fn pitch_speed(ratio: f64, speed: f64) -> Vec<String> {
    let mut out = Vec::new();
    if (ratio - 1.0).abs() > 1e-4 {
        out.push(format!("asetrate={}", f(RATE as f64 * ratio)));
        out.push(format!("aresample={RATE}"));
    }
    out.extend(atempo(speed / ratio));
    out
}

fn semis(s: f64) -> f64 {
    2f64.powf(s.clamp(-12.0, 12.0) / 12.0)
}

/// The filters for one character effect or room.
pub fn preset(id: &str) -> Option<Vec<String>> {
    let v = |l: &[&str]| Some(l.iter().map(|s| s.to_string()).collect::<Vec<_>>());
    match id {
        // Phase thrown away: a flat, buzzing machine voice, plus a short metallic echo.
        "robot" => v(&["afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75", "aecho=0.8:0.88:8:0.3"]),
        "radio" => v(&["highpass=f=300", "lowpass=f=3000", "acrusher=bits=10:mix=0.25", "asoftclip=type=tanh", "volume=1.4"]),
        "phone" => v(&["highpass=f=400", "lowpass=f=3400", "acompressor=threshold=0.125:ratio=4", "volume=1.2"]),
        "monster" => {
            let mut l = pitch_speed(semis(-6.0), 1.0);
            l.extend(["bass=g=6", "lowpass=f=3500", "aecho=0.6:0.5:40:0.25"].map(String::from));
            Some(l)
        }
        "small_creature" => {
            let mut l = pitch_speed(semis(7.0), 1.08);
            l.push("highpass=f=200".into());
            Some(l)
        }
        "cave" => v(&["aecho=0.8:0.85:120|260:0.5|0.3"]),
        "megaphone" => v(&["highpass=f=500", "lowpass=f=4000", "acrusher=bits=8:mix=0.2", "asoftclip=type=hard", "volume=1.6"]),
        "small_room" => v(&["aecho=0.8:0.6:20|35:0.25|0.15"]),
        "hall" => v(&["aecho=0.8:0.7:60|120|180:0.35|0.25|0.15"]),
        "outdoors" => v(&["highpass=f=80", "aecho=0.8:0.4:200:0.08"]),
        "helmet" => v(&["aecho=0.8:0.9:6|11:0.4|0.3", "equalizer=f=1200:t=q:w=1:g=5"]),
        _ => None,
    }
}

/// The whole -af value. Unknown effects are an error (never passed through to ffmpeg).
pub fn filter_chain(fx: &Fx, out_rate: u32) -> Result<String, String> {
    let mut c: Vec<String> = vec![format!("aresample={RATE}")];
    if fx.denoise {
        c.push("highpass=f=70".into());
        c.push("afftdn=nf=-25".into());
    }
    c.extend(pitch_speed(semis(fx.pitch), fx.speed.clamp(0.5, 2.0)));
    let r = fx.roughness.clamp(0.0, 1.0);
    if r > 0.05 {
        c.push(format!("asoftclip=type=tanh:threshold={}", f(1.0 - 0.5 * r)));
        c.push(format!("acrusher=bits=12:mix={}", f(0.12 * r)));
    }
    for id in &fx.effects {
        let known = CHARACTER.contains(&id.as_str()) || ROOMS.contains(&id.as_str());
        c.extend(preset(id).filter(|_| known).ok_or_else(|| format!("Unknown effect \"{id}\"."))?);
    }
    if fx.gain_db.abs() > 0.01 {
        c.push(format!("volume={}dB", f(fx.gain_db.clamp(-20.0, 20.0))));
        if fx.gain_db > 0.0 {
            // Louder never clips.
            c.push("alimiter=limit=0.97".into());
        }
    }
    if fx.level {
        // Leveled before the pauses and fades: loudnorm on leading digital silence upsets MP3 encoding.
        c.push(format!("loudnorm=I={}:TP=-1.5:LRA=11", f(fx.level_lufs.clamp(-30.0, -8.0))));
        c.push(format!("aresample={RATE}"));
    }
    if fx.pause_before > 0.0 {
        c.push(format!("adelay={}:all=1", (fx.pause_before.min(5.0) * 1000.0).round() as u64));
    }
    if fx.pause_after > 0.0 {
        c.push(format!("apad=pad_dur={}", f(fx.pause_after.min(5.0))));
    }
    if fx.fade_in > 0.0 {
        c.push(format!("afade=t=in:d={}", f(fx.fade_in.min(5.0))));
    }
    if fx.fade_out > 0.0 {
        // Reverse, fade in, reverse: a fade-out without knowing the length.
        c.push("areverse".into());
        c.push(format!("afade=t=in:d={}", f(fx.fade_out.min(5.0))));
        c.push("areverse".into());
    }
    c.push(format!("aresample={out_rate}"));
    Ok(c.join(","))
}

#[derive(Deserialize, Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Wav,
    Mp3,
    Ogg,
}

impl Format {
    pub fn parse(s: &str) -> Option<Format> {
        match s.trim().to_ascii_lowercase().as_str() {
            "wav" => Some(Format::Wav),
            "mp3" => Some(Format::Mp3),
            "ogg" => Some(Format::Ogg),
            _ => None,
        }
    }
    pub fn ext(self) -> &'static str {
        match self {
            Format::Wav => "wav",
            Format::Mp3 => "mp3",
            Format::Ogg => "ogg",
        }
    }
    fn codec(self) -> Vec<String> {
        let v = |l: &[&str]| l.iter().map(|s| s.to_string()).collect();
        match self {
            Format::Wav => v(&["-c:a", "pcm_s16le"]),
            Format::Mp3 => v(&["-c:a", "libmp3lame", "-q:a", "2"]),
            Format::Ogg => v(&["-c:a", "libvorbis", "-q:a", "5"]),
        }
    }
}

fn head() -> Vec<String> {
    ["-hide_banner", "-nostdin", "-loglevel", "error", "-y"].map(String::from).to_vec()
}

/// One file through the effects into `format` (mono, 44.1 kHz).
pub fn ffmpeg_args(input: &Path, output: &Path, fx: &Fx, format: Format) -> Result<Vec<String>, String> {
    let mut a = head();
    a.extend(["-i".to_string(), input.display().to_string(), "-af".into(), filter_chain(fx, 44_100)?, "-ac".into(), "1".into(), "-ar".into(), "44100".into()]);
    a.extend(format.codec());
    a.push(output.display().to_string());
    Ok(a)
}

/// A reference clip for Orpheus cloning: 24 kHz mono 16-bit WAV, trimmed to `max_seconds`.
pub fn reference_args(input: &Path, output: &Path, fx: &Fx, max_seconds: f64) -> Result<Vec<String>, String> {
    let mut a = head();
    a.extend(["-i".to_string(), input.display().to_string(), "-t".into(), f(max_seconds.clamp(3.0, 30.0)), "-af".into(), filter_chain(fx, 24_000)?, "-ac".into(), "1".into(), "-ar".into(), "24000".into(), "-c:a".into(), "pcm_s16le".into(), output.display().to_string()]);
    Ok(a)
}

/// Several takes joined into one file (narration and dialogue tracks), `gap` seconds apart, then the mix.
pub fn concat_args(inputs: &[std::path::PathBuf], gap: f64, output: &Path, mix: &Fx, format: Format) -> Result<Vec<String>, String> {
    if inputs.is_empty() {
        return Err("Nothing to join.".into());
    }
    let mut a = head();
    for i in inputs {
        a.extend(["-i".to_string(), i.display().to_string()]);
    }
    let mut g = String::new();
    for k in 0..inputs.len() {
        let pad = if k + 1 < inputs.len() && gap > 0.0 { format!(",apad=pad_dur={}", f(gap.min(5.0))) } else { String::new() };
        g.push_str(&format!("[{k}:a]aresample={RATE},aformat=channel_layouts=mono{pad}[a{k}];"));
    }
    for k in 0..inputs.len() {
        g.push_str(&format!("[a{k}]"));
    }
    g.push_str(&format!("concat=n={}:v=0:a=1[c];[c]{}[out]", inputs.len(), filter_chain(mix, 44_100)?));
    a.extend(["-filter_complex".to_string(), g, "-map".into(), "[out]".into(), "-ac".into(), "1".into(), "-ar".into(), "44100".into()]);
    a.extend(format.codec());
    a.push(output.display().to_string());
    Ok(a)
}

/// Music ducking for videos: the music drops while the voice speaks, then both are mixed.
/// The music loops under the whole voice track; `music_db` sets its level (-30 … 0).
pub fn duck_args(voice: &Path, music: &Path, output: &Path, music_db: f64, format: Format) -> Vec<String> {
    let mut a = head();
    a.extend(["-i".to_string(), voice.display().to_string(), "-stream_loop".into(), "-1".into(), "-i".into(), music.display().to_string()]);
    let graph = format!(
        "[0:a]aresample={RATE},asplit=2[v1][v2];[1:a]aresample={RATE},volume={}dB[m];[m][v1]sidechaincompress=threshold=0.05:ratio=8:attack=20:release=400[d];[d][v2]amix=inputs=2:duration=shortest:normalize=0[out]",
        f(music_db.clamp(-30.0, 0.0))
    );
    a.extend(["-filter_complex".to_string(), graph, "-map".into(), "[out]".into(), "-ac".into(), "2".into(), "-ar".into(), "44100".into()]);
    a.extend(format.codec());
    a.push(output.display().to_string());
    a
}

/// ffmpeg (and ffprobe) on this computer: PATH, then the usual winget and Homebrew places.
pub fn find_tool(name: &str) -> Option<std::path::PathBuf> {
    let exe = if cfg!(windows) { format!("{name}.exe") } else { name.to_string() };
    let mut dirs: Vec<std::path::PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    if let Some(l) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(std::path::PathBuf::from(l).join("Microsoft").join("WinGet").join("Links"));
    }
    for d in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"] {
        dirs.push(d.into());
    }
    dirs.into_iter().map(|d| d.join(&exe)).find(|p| p.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn chain(effects: &[&str]) -> String {
        filter_chain(&Fx { effects: effects.iter().map(|s| s.to_string()).collect(), ..Fx::default() }, 44_100).unwrap()
    }

    #[test]
    fn every_preset_builds_its_filters() {
        let expect: &[(&str, &[&str])] = &[
            ("robot", &["afftfilt=", "aecho="]),
            ("radio", &["highpass=f=300", "lowpass=f=3000", "acrusher="]),
            ("phone", &["highpass=f=400", "lowpass=f=3400", "acompressor="]),
            ("monster", &["asetrate=", "atempo=", "bass=g=6"]),
            ("small_creature", &["asetrate=", "highpass=f=200"]),
            ("cave", &["aecho=0.8:0.85:120|260"]),
            ("megaphone", &["highpass=f=500", "asoftclip=type=hard"]),
            ("small_room", &["aecho=0.8:0.6:20|35"]),
            ("hall", &["aecho=0.8:0.7:60|120|180"]),
            ("outdoors", &["aecho=0.8:0.4:200"]),
            ("helmet", &["aecho=0.8:0.9:6|11", "equalizer=f=1200"]),
        ];
        for (id, parts) in expect {
            let c = chain(&[id]);
            assert!(c.starts_with("aresample=48000,"), "{id}: {c}");
            assert!(c.ends_with(",aresample=44100"), "{id}: {c}");
            for p in *parts {
                assert!(c.contains(p), "{id} lacks {p}: {c}");
            }
        }
        assert_eq!(expect.len(), CHARACTER.len() + ROOMS.len(), "every effect has a test");
    }

    #[test]
    fn unknown_effects_are_refused_not_passed_to_ffmpeg() {
        let e = filter_chain(&Fx { effects: vec!["volume=99,anything".into()], ..Fx::default() }, 44_100);
        assert!(e.unwrap_err().contains("Unknown effect"));
    }

    #[test]
    fn plain_chain_only_resamples() {
        assert_eq!(chain(&[]), "aresample=48000,aresample=44100");
    }

    #[test]
    fn pitch_keeps_the_length_and_speed_splits_into_stages() {
        let c = filter_chain(&Fx { pitch: 12.0, ..Fx::default() }, 44_100).unwrap();
        assert!(c.contains("asetrate=96000,aresample=48000,atempo=0.5"), "{c}");
        assert_eq!(atempo(3.0), vec!["atempo=2", "atempo=1.5"]);
        assert_eq!(atempo(0.3), vec!["atempo=0.5", "atempo=0.6"]);
        assert!(atempo(1.0).is_empty());
        let s = filter_chain(&Fx { speed: 1.2, ..Fx::default() }, 44_100).unwrap();
        assert!(s.contains("atempo=1.2") && !s.contains("asetrate"), "{s}");
    }

    #[test]
    fn mixing_basics_volume_pauses_fades_leveling_and_cleanup() {
        let c = filter_chain(&Fx { denoise: true, gain_db: 3.0, pause_before: 0.5, pause_after: 0.25, fade_in: 0.05, fade_out: 0.3, level: true, level_lufs: -18.0, ..Fx::default() }, 44_100).unwrap();
        for p in ["afftdn=nf=-25", "volume=3dB", "adelay=500:all=1", "apad=pad_dur=0.25", "afade=t=in:d=0.05", "areverse,afade=t=in:d=0.3,areverse", "loudnorm=I=-18:TP=-1.5:LRA=11"] {
            assert!(c.contains(p), "lacks {p}: {c}");
        }
        // Leveling comes after the volume and before the pauses and fades.
        assert!(c.find("loudnorm").unwrap() > c.find("volume=").unwrap());
        assert!(c.find("loudnorm").unwrap() < c.find("adelay").unwrap());
        let rough = filter_chain(&Fx { roughness: 0.7, ..Fx::default() }, 44_100).unwrap();
        assert!(rough.contains("asoftclip=type=tanh:threshold=0.65"), "{rough}");
    }

    #[test]
    fn args_are_a_list_and_paths_with_spaces_stay_whole() {
        let input = PathBuf::from("G:/My Projects/it's \"odd\"/take 1.wav");
        let out = PathBuf::from("G:/out dir/line 1.ogg");
        let a = ffmpeg_args(&input, &out, &Fx { effects: vec!["radio".into()], ..Fx::default() }, Format::Ogg).unwrap();
        assert_eq!(a[a.iter().position(|x| x == "-i").unwrap() + 1], input.display().to_string());
        assert_eq!(a.last().unwrap(), &out.display().to_string());
        assert!(a.windows(2).any(|w| w[0] == "-c:a" && w[1] == "libvorbis"));
        assert!(!a.iter().any(|x| x == "cmd" || x == "/c" || x == "sh" || x == "-c"), "never a shell");
        assert!(a.contains(&"-nostdin".to_string()));
        let mp3 = ffmpeg_args(&input, &out, &Fx::default(), Format::Mp3).unwrap();
        assert!(mp3.windows(2).any(|w| w[0] == "-c:a" && w[1] == "libmp3lame"));
        let wav = ffmpeg_args(&input, &out, &Fx::default(), Format::Wav).unwrap();
        assert!(wav.windows(2).any(|w| w[0] == "-c:a" && w[1] == "pcm_s16le"));
    }

    #[test]
    fn reference_clips_are_24k_mono_16_bit_and_trimmed() {
        let a = reference_args(Path::new("in.wav"), Path::new("ref.wav"), &Fx::default(), 12.0).unwrap();
        assert!(a.windows(2).any(|w| w[0] == "-ar" && w[1] == "24000"));
        assert!(a.windows(2).any(|w| w[0] == "-ac" && w[1] == "1"));
        assert!(a.windows(2).any(|w| w[0] == "-t" && w[1] == "12"));
        assert!(a.windows(2).any(|w| w[0] == "-af" && w[1].ends_with("aresample=24000")));
    }

    #[test]
    fn music_ducking_uses_a_sidechain_and_loops_the_music() {
        let a = duck_args(Path::new("voice.wav"), Path::new("music track.mp3"), Path::new("out.mp3"), -12.0, Format::Mp3);
        let g = &a[a.iter().position(|x| x == "-filter_complex").unwrap() + 1];
        assert!(g.contains("sidechaincompress") && g.contains("amix=inputs=2:duration=shortest") && g.contains("volume=-12dB"), "{g}");
        assert!(a.windows(2).any(|w| w[0] == "-stream_loop" && w[1] == "-1"));
        assert!(a.contains(&"music track.mp3".to_string()));
        assert!(a.windows(2).any(|w| w[0] == "-map" && w[1] == "[out]"));
    }

    #[test]
    fn joining_takes_pads_between_them_and_mixes_once() {
        let ins = vec![PathBuf::from("a.wav"), PathBuf::from("b c.wav")];
        let a = concat_args(&ins, 0.5, Path::new("all.mp3"), &Fx { level: true, ..Fx::default() }, Format::Mp3).unwrap();
        let g = &a[a.iter().position(|x| x == "-filter_complex").unwrap() + 1];
        assert!(g.contains("[0:a]aresample=48000,aformat=channel_layouts=mono,apad=pad_dur=0.5[a0]"), "{g}");
        assert!(g.contains("[1:a]aresample=48000,aformat=channel_layouts=mono[a1]"), "the last one has no gap: {g}");
        assert!(g.contains("concat=n=2:v=0:a=1[c];[c]aresample=48000,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,aresample=44100[out]"), "{g}");
        assert!(a.contains(&"b c.wav".to_string()));
        assert!(concat_args(&[], 0.0, Path::new("x.wav"), &Fx::default(), Format::Wav).is_err());
        let loud = filter_chain(&Fx { gain_db: 4.0, ..Fx::default() }, 44_100).unwrap();
        assert!(loud.contains("volume=4dB,alimiter=limit=0.97"), "{loud}");
    }

    /// Runs every preset through the real ffmpeg (manual: cargo test ffmpeg_really_runs -- --ignored).
    #[test]
    #[ignore]
    fn ffmpeg_really_runs_every_preset() {
        let Some(bin) = find_tool("ffmpeg") else { return };
        let d = std::env::temp_dir().join(format!("omnex-vs-ffmpeg-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let tone: Vec<f32> = (0..24_000).map(|i| 0.3 * (i as f32 * 0.06).sin()).collect();
        let input = d.join("in put.wav");
        std::fs::write(&input, crate::voice_studio::wav::encode16(&tone, 24_000)).unwrap();
        let run = |args: Vec<String>| {
            let out = std::process::Command::new(&bin).args(&args).output().unwrap();
            assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
        };
        let mut all: Vec<String> = CHARACTER.iter().chain(ROOMS.iter()).map(|s| s.to_string()).collect();
        all.push("mix".into());
        for id in &all {
            let fx = if id == "mix" { Fx { denoise: true, gain_db: 3.0, pitch: -3.0, speed: 1.2, roughness: 0.7, pause_before: 0.2, pause_after: 0.3, fade_in: 0.05, fade_out: 0.2, level: true, ..Fx::default() } } else { Fx { effects: vec![id.clone()], ..Fx::default() } };
            for fmt in [Format::Wav, Format::Mp3, Format::Ogg] {
                let out = d.join(format!("{id}.{}", fmt.ext()));
                run(ffmpeg_args(&input, &out, &fx, fmt).unwrap());
                assert!(std::fs::metadata(&out).unwrap().len() > 100, "{id} {fmt:?}");
            }
        }
        let r = d.join("ref.wav");
        run(reference_args(&input, &r, &Fx::default(), 12.0).unwrap());
        let pcm = crate::voice_studio::wav::decode(&std::fs::read(&r).unwrap()).unwrap();
        assert_eq!(pcm.rate, 24_000);
        let j = d.join("joined.wav");
        run(concat_args(&[input.clone(), input.clone()], 0.5, &j, &Fx { level: true, ..Fx::default() }, Format::Wav).unwrap());
        let m = crate::voice_studio::wav::measure(&crate::voice_studio::wav::decode(&std::fs::read(&j).unwrap()).unwrap());
        assert!((m.seconds - 2.5).abs() < 0.1, "{m:?}");
        run(duck_args(&j, &input, &d.join("ducked.mp3"), -12.0, Format::Mp3));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn formats_parse() {
        assert_eq!(Format::parse("OGG"), Some(Format::Ogg));
        assert_eq!(Format::parse("flac"), None);
        assert_eq!(Format::Mp3.ext(), "mp3");
    }
}
