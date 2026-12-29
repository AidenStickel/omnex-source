//! Voice control's natural voice: free, on this computer, no key (owner: "sound better, more advanced,
//! but entirely free"). Uses sherpa-onnx's offline text-to-speech program (k2-fsa/sherpa-onnx, Apache-2.0)
//! with the Kokoro voices (Apache-2.0). Piper (VITS) voice folders work too.
//!
//! - Files come only from the official GitHub releases listed in BUNDLES, are checked against the SHA-256
//!   recorded from the release listing, and are unpacked (with the system's own `tar`) into the folder the
//!   owner picks in the Installs dialog.
//! - Each reply sentence runs the program once, as an argument list with no console window; the WAV is
//!   read, played in the window and deleted. Temporary files go next to the voice files (not on C:).

use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine;
use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{ipc::Channel, AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::server::install::Progress;
use crate::storage::Db;

pub mod cmudict; // the CMU pronouncing dictionary as the first fallback for missing words (owner's copy)
mod lexfix; // words the Kokoro lexicon lacks: suffix rules, GB -> US, acronyms (2026-12-28)
mod normalize; // numbers, units, symbols, quotes and paths as plain words for Kokoro
pub mod prepare;

/// Per computer (device.* never syncs): the folder that holds the program and the voices.
pub const DIR_SETTING: &str = "device.voice.naturalDir";

pub struct BundleFile {
    pub name: &'static str,
    pub url: &'static str,
    pub sha256: &'static str,
    pub size: u64,
}

pub struct Bundle {
    /// Installs catalog id.
    pub id: &'static str,
    /// Folder under the chosen base.
    pub folder: &'static str,
    pub size_mb: u32,
    pub file: BundleFile,
}

#[cfg(not(target_os = "macos"))]
const RUNTIME: BundleFile = BundleFile {
    name: "sherpa-onnx-v2.0.4-win-x64-shared-MT-Release.tar.bz2",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-v2.0.4-win-x64-shared-MT-Release.tar.bz2",
    sha256: "111d4a471e049b65137bef589837f4fdcab4d4732cc4e4a7f2412f16063d41bc",
    size: 33_731_595,
};
#[cfg(target_os = "macos")]
const RUNTIME: BundleFile = BundleFile {
    name: "sherpa-onnx-v2.0.4-osx-universal2-shared.tar.bz2",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-v2.0.4-osx-universal2-shared.tar.bz2",
    sha256: "b1bc569a86bedb086561a3545eade4516387938b76c5ad28bbff092e61812e2a",
    size: 68_564_774,
};

pub const BUNDLES: &[Bundle] = &[
    Bundle { id: "voice-runtime", folder: "sherpa-onnx", size_mb: 200, file: RUNTIME },
    Bundle {
        id: "voice-kokoro",
        folder: "voices",
        size_mb: 800,
        file: BundleFile {
            name: "kokoro-multi-lang-v1_0.tar.bz2",
            url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-multi-lang-v1_0.tar.bz2",
            sha256: "60703707bc05ccd48d60e1eb723f38b07d6e474795a0b6a588d7220400e0f7a4",
            size: 349_886_476,
        },
    },
    Bundle {
        id: "voice-kokoro-small",
        folder: "voices",
        size_mb: 350,
        file: BundleFile {
            name: "kokoro-int8-multi-lang-v1_0.tar.bz2",
            url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-multi-lang-v1_0.tar.bz2",
            sha256: "72c347230107ef8a31098ec4d468a605244beef5f1ed00db97efa13518800653",
            size: 132_353_410,
        },
    },
    // Voice control 3's hearing (src/voice3/hearing.rs): measured and picked on the owner's PC on 2026-12-24.
    Bundle {
        id: "voice-asr-parakeet",
        folder: "models",
        size_mb: 1300,
        file: BundleFile {
            name: "sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2",
            url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2",
            sha256: "624433efdbb37737d72289eb1fe3e192c0adbb7b4a66dab2df99025bd96f887a",
            size: 482_424_266,
        },
    },
    Bundle {
        id: "voice-asr-live",
        folder: "models",
        size_mb: 1200,
        file: BundleFile {
            name: "sherpa-onnx-nemotron-speech-streaming-en-0.6b-160ms-int8-2026-04-25.tar.bz2",
            url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemotron-speech-streaming-en-0.6b-160ms-int8-2026-04-25.tar.bz2",
            sha256: "0ae73a41cd51599dc7cac9ac083d9d35de53d762ca45923505fde47a3751814b",
            size: 463_945_198,
        },
    },
];

pub fn bundle(id: &str) -> Option<&'static Bundle> {
    BUNDLES.iter().find(|b| b.id == id)
}

/// Kokoro v1.0 English voices by speaker id (sherpa-onnx's table; 0–19 US, 20–27 British).
pub const KOKORO_V1_VOICES: &[&str] = &[
    "af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river", "af_sarah", "af_sky", "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx",
    "am_puck", "am_santa", "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis",
];
const KOKORO_V019_VOICES: &[&str] = &["af", "af_bella", "af_nicole", "af_sarah", "af_sky", "am_adam", "am_michael", "bf_emma", "bf_isabella", "bm_george", "bm_lewis"];

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VoiceModel {
    /// "kokoro" or "vits".
    pub kind: String,
    pub dir: String,
    pub name: String,
    pub voices: Vec<String>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct NaturalStatus {
    pub root: Option<String>,
    pub exe: Option<String>,
    pub models: Vec<VoiceModel>,
    pub ready: bool,
}

const EXE: &str = if cfg!(windows) { "sherpa-onnx-offline-tts.exe" } else { "sherpa-onnx-offline-tts" };

/// Looks inside `root` (four levels) for the program and voice folders.
pub fn detect(root: &Path) -> NaturalStatus {
    let mut st = NaturalStatus { root: Some(root.display().to_string()), ..Default::default() };
    fn walk(d: &Path, depth: u8, st: &mut NaturalStatus, seen: &mut usize) {
        let Ok(rd) = std::fs::read_dir(d) else { return };
        let mut has = (false, false, false, None::<PathBuf>);
        let mut subdirs = Vec::new();
        for e in rd.flatten() {
            *seen += 1;
            if *seen > 5_000 {
                return;
            }
            let p = e.path();
            let name = p.file_name().and_then(|x| x.to_str()).unwrap_or("").to_string();
            if p.is_dir() {
                if !name.starts_with('.') {
                    subdirs.push(p);
                }
                continue;
            }
            if name.eq_ignore_ascii_case(EXE) && st.exe.is_none() {
                st.exe = Some(p.display().to_string());
            }
            match name.as_str() {
                "model.onnx" => has.0 = true,
                "voices.bin" => has.1 = true,
                "tokens.txt" => has.2 = true,
                n if n.ends_with(".onnx") && !n.ends_with(".onnx.json") => has.3 = Some(p.clone()),
                _ => {}
            }
        }
        let dname = d.file_name().and_then(|x| x.to_str()).unwrap_or("").to_string();
        if has.0 && has.1 && has.2 {
            let voices = if dname.contains("v0_19") { KOKORO_V019_VOICES } else { KOKORO_V1_VOICES };
            st.models.push(VoiceModel { kind: "kokoro".into(), dir: d.display().to_string(), name: dname, voices: voices.iter().map(|v| v.to_string()).collect() });
        } else if has.2 && has.3.is_some() && !has.1 {
            st.models.push(VoiceModel { kind: "vits".into(), dir: d.display().to_string(), name: dname, voices: vec!["default".into()] });
        }
        if depth > 0 {
            for s in subdirs {
                walk(&s, depth - 1, st, seen);
            }
        }
    }
    let mut seen = 0;
    walk(root, 4, &mut st, &mut seen);
    // The voices can sit in their own folder while the sherpa-onnx program lives with the other tools (live
    // 2026-12-26: Kokoro in G:\Apps\voices, the program in G:\OmnexWork\tools\sherpa-onnx), which left the fast
    // voice "not set up" and short replies without their instant path.
    if st.exe.is_none() && !st.models.is_empty() {
        st.exe = find_exe_in(&[PathBuf::from(r"G:\OmnexWork\tools")]).map(|p| p.display().to_string());
    }
    // The full Kokoro first, then the smaller one, then Piper voices.
    st.models.sort_by_key(|m| (m.kind != "kokoro", m.name.contains("int8")));
    st.ready = st.exe.is_some() && !st.models.is_empty();
    st
}

/// The natural voice program under any of `roots` (4 folders deep at most).
pub fn find_exe_in(roots: &[PathBuf]) -> Option<PathBuf> {
    fn walk(d: &Path, depth: u8) -> Option<PathBuf> {
        let p = d.join(EXE);
        if p.is_file() {
            return Some(p);
        }
        if depth == 0 {
            return None;
        }
        let mut subs: Vec<PathBuf> = std::fs::read_dir(d).ok()?.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
        subs.sort();
        subs.iter().find_map(|s| walk(s, depth - 1))
    }
    roots.iter().find_map(|r| walk(r, 4))
}

/// The program's arguments for one sentence. `speed` 0.5–2 (1 = normal). `extra`: Omnex's extra lexicon
/// (words the base lexicon lacks), read after the base files.
pub fn tts_args(model: &VoiceModel, text: &str, sid: u32, speed: f64, out: &Path, extra: Option<&Path>) -> Vec<String> {
    let dir = Path::new(&model.dir);
    let f = |n: &str| dir.join(n).display().to_string();
    let threads = std::thread::available_parallelism().map(|n| n.get().clamp(1, 4)).unwrap_or(2);
    let scale = format!("{:.2}", 1.0 / speed.clamp(0.5, 2.0));
    let mut a = Vec::new();
    if model.kind == "kokoro" {
        let sid = sid.min(model.voices.len().saturating_sub(1) as u32);
        a.push(format!("--kokoro-model={}", f("model.onnx")));
        a.push(format!("--kokoro-voices={}", f("voices.bin")));
        a.push(format!("--kokoro-tokens={}", f("tokens.txt")));
        // British voices read British spelling; others the US lexicon (Kokoro v1.0; v2 runtimes need no espeak).
        let british = model.voices.get(sid as usize).is_some_and(|v| v.starts_with('b'));
        let mut lex: Vec<String> = [if british { "lexicon-gb-en.txt" } else { "lexicon-us-en.txt" }, "lexicon-zh.txt"].iter().filter(|n| dir.join(n).exists()).map(|n| f(n)).collect();
        if lex.is_empty() && dir.join("lexicon-us-en.txt").exists() {
            lex.push(f("lexicon-us-en.txt"));
        }
        if let Some(x) = extra.filter(|x| !lex.is_empty() && x.is_file()) {
            lex.push(x.display().to_string());
        }
        if !lex.is_empty() {
            a.push(format!("--kokoro-lexicon={}", lex.join(",")));
        }
        if dir.join("espeak-ng-data").is_dir() && lex.is_empty() {
            a.push(format!("--kokoro-data-dir={}", f("espeak-ng-data")));
        }
        a.push(format!("--kokoro-length-scale={scale}"));
        a.push(format!("--sid={sid}"));
    } else {
        let onnx = std::fs::read_dir(dir).ok().and_then(|rd| rd.flatten().map(|e| e.path()).find(|p| p.extension().is_some_and(|x| x == "onnx")));
        a.push(format!("--vits-model={}", onnx.map(|p| p.display().to_string()).unwrap_or_default()));
        a.push(format!("--vits-tokens={}", f("tokens.txt")));
        if dir.join("lexicon.txt").exists() {
            a.push(format!("--vits-lexicon={}", f("lexicon.txt")));
        }
        if dir.join("espeak-ng-data").is_dir() {
            a.push(format!("--vits-data-dir={}", f("espeak-ng-data")));
        }
        a.push(format!("--vits-length-scale={scale}"));
    }
    a.push(format!("--num-threads={threads}"));
    a.push("--debug=0".into());
    a.push(format!("--output-filename={}", out.display()));
    // The sentence is the last argument; a leading dash would read as an option.
    a.push(clean_text(text));
    a
}

/// One line of plain text, no leading dashes, at most 600 characters.
pub fn clean_text(text: &str) -> String {
    let t: String = text.chars().map(|c| if c.is_control() { ' ' } else { c }).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ");
    t.trim_start_matches(['-', '–', '—']).trim().chars().take(600).collect()
}

/// Folders to look in, in order: the one picked in Settings, then the remembered Installs folder.
fn roots(db: &Db, picked: Option<String>) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = Vec::new();
    for r in [picked, db.setting_get(DIR_SETTING).ok().flatten(), db.setting_get(crate::installs::place::BASE_SETTING).ok().flatten()].into_iter().flatten() {
        let p = PathBuf::from(r.trim());
        if !r.trim().is_empty() && !v.contains(&p) {
            v.push(p);
        }
    }
    v
}

fn find(db: &Db, picked: Option<String>) -> NaturalStatus {
    let list = roots(db, picked);
    let mut first = None;
    for r in &list {
        let st = detect(r);
        if st.ready {
            return st;
        }
        first.get_or_insert(st);
    }
    first.unwrap_or_default()
}

/// Voice Studio: the program and voices found in the saved folders (nothing is remembered).
pub(crate) fn status(db: &Db) -> NaturalStatus {
    find(db, None)
}

/// What's there: the program and the voices, in the picked folder (or the saved one).
#[tauri::command]
pub async fn natural_voice_status(app: AppHandle, root: Option<String>) -> AppResult<NaturalStatus> {
    let db = app.state::<Db>();
    let picked = root.clone();
    let st = tauri::async_runtime::spawn_blocking({
        let list = roots(&db, picked.clone());
        move || {
            let mut first = None;
            for r in &list {
                let st = detect(r);
                if st.ready {
                    return st;
                }
                first.get_or_insert(st);
            }
            first.unwrap_or_default()
        }
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?;
    // A folder the owner picked that has everything is remembered for next time.
    if let (Some(p), true) = (root, st.ready) {
        db.setting_set(DIR_SETTING, p.trim())?;
    }
    Ok(st)
}

/// Speaks one sentence with the natural voice and returns it as a WAV data URL (deleted after reading).
/// `ahead`: the whole reply (sent with its first sentence), so every new word is added to the extra lexicon at once.
#[tauri::command]
pub async fn voice_tts_local(app: AppHandle, text: String, sid: u32, speed: f64, ahead: Option<String>) -> AppResult<String> {
    let text = clean_text(&text);
    if text.is_empty() {
        return Err(AppError::Invalid("Nothing to say.".into()));
    }
    let st = {
        let db = app.state::<Db>();
        find(&db, None)
    };
    let (Some(exe), Some(model)) = (st.exe.clone(), st.models.first().cloned()) else {
        return Err(AppError::Invalid("The natural voice isn't set up: get it in Installs → Natural voice, or pick its folder in Settings → General → Voice control.".into()));
    };
    // Numbers, symbols and words the lexicon lacks become words Kokoro can say (it skips the rest).
    let ready = {
        let data = crate::versions::data_dir(app.path()).ok().map(|d| d.join("voice"));
        let dict = cmudict::path_from(app.state::<Db>().setting_get(cmudict::SETTING).ok().flatten().as_deref());
        let (model, text) = (model.clone(), text.clone());
        tauri::async_runtime::spawn_blocking(move || prepare::ready(&model, sid, &text, ahead.as_deref(), data.as_deref(), dict.as_deref())).await.map_err(|e| AppError::Invalid(e.to_string()))?
    };
    if ready.text.is_empty() {
        // Only symbols or emoji: a moment of quiet, so the rest of the reply still plays.
        return Ok(format!("data:audio/wav;base64,{}", base64::engine::general_purpose::STANDARD.encode(wav_bytes(&[0.0; 1200], 24_000))));
    }
    let text = ready.text.clone();
    // Fast path: the model stays loaded in memory (C API). Falls back to running the program.
    let warm = {
        let (exe, model, text, ready) = (PathBuf::from(&exe), model.clone(), text.clone(), ready.clone());
        tauri::async_runtime::spawn_blocking(move || say_warm(&exe, &model, &text, sid, speed, &ready)).await.ok().flatten()
    };
    if let Some(Ok(bytes)) = warm {
        return Ok(format!("data:audio/wav;base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes)));
    }
    let tmp = Path::new(&model.dir).parent().unwrap_or(Path::new(&model.dir)).join(".omnex-tmp");
    std::fs::create_dir_all(&tmp)?;
    let out = tmp.join(format!("say-{}-{}.wav", std::process::id(), crate::storage::now_ms()));
    let args = tts_args(&model, &text, sid, speed, &out, ready.extra.as_deref());
    let exe = PathBuf::from(exe);
    let mut c = crate::server::cmd::command(&exe, &args);
    if let Some(dir) = exe.parent() {
        // The program's DLLs sit next to it.
        c.current_dir(dir);
    }
    let res = tokio::time::timeout(Duration::from_secs(45), c.output()).await.map_err(|_| AppError::Invalid("The natural voice took too long.".into()))?.map_err(|e| AppError::Invalid(format!("The natural voice didn't start: {e}")))?;
    let bytes = std::fs::read(&out).ok();
    let _ = std::fs::remove_file(&out);
    match bytes {
        Some(b) if res.status.success() && b.len() > 44 => Ok(format!("data:audio/wav;base64,{}", base64::engine::general_purpose::STANDARD.encode(&b))),
        _ => {
            let err = String::from_utf8_lossy(&res.stderr);
            let last = err.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("no details").trim().chars().take(200).collect::<String>();
            Err(AppError::Invalid(format!("The natural voice failed: {last}")))
        }
    }
}

// ---------- the warm engine (model loaded once) ----------

/// The C API library next to the program (runtime/lib), if this runtime has one.
pub fn c_api_path(exe: &Path) -> Option<PathBuf> {
    let name = if cfg!(windows) { "sherpa-onnx-c-api.dll" } else if cfg!(target_os = "macos") { "libsherpa-onnx-c-api.dylib" } else { "libsherpa-onnx-c-api.so" };
    let root = exe.parent()?.parent()?;
    [root.join("lib").join(name), exe.parent()?.join(name)].into_iter().find(|p| p.exists())
}

/// 16-bit PCM WAV bytes from float samples (-1..1).
pub fn wav_bytes(samples: &[f32], rate: u32) -> Vec<u8> {
    let data = samples.len() as u32 * 2;
    let mut b = Vec::with_capacity(44 + data as usize);
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + data).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&rate.to_le_bytes());
    b.extend_from_slice(&(rate * 2).to_le_bytes());
    b.extend_from_slice(&2u16.to_le_bytes());
    b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&data.to_le_bytes());
    for s in samples {
        b.extend_from_slice(&((s.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
    }
    b
}

/// The sherpa-onnx C API (v2.0.4 c-api.h), loaded at run time from the runtime folder. The model stays
/// loaded, so a reply takes the synthesis time (~0.3 s) instead of loading 300 MB each time (~4 s).
mod warm {
    use std::ffi::{c_char, c_void, CString};
    use std::path::Path;

    type P = *const c_char;
    #[repr(C)]
    struct Vits { model: P, lexicon: P, tokens: P, data_dir: P, noise_scale: f32, noise_scale_w: f32, length_scale: f32, dict_dir: P }
    #[repr(C)]
    struct Matcha { acoustic_model: P, vocoder: P, lexicon: P, tokens: P, data_dir: P, noise_scale: f32, length_scale: f32, dict_dir: P }
    #[repr(C)]
    struct Kokoro { model: P, voices: P, tokens: P, data_dir: P, length_scale: f32, dict_dir: P, lexicon: P, lang: P }
    #[repr(C)]
    struct Kitten { model: P, voices: P, tokens: P, data_dir: P, length_scale: f32, lexicon: P }
    #[repr(C)]
    struct Zipvoice { tokens: P, encoder: P, decoder: P, vocoder: P, data_dir: P, lexicon: P, feat_scale: f32, t_shift: f32, target_rms: f32, guidance_scale: f32 }
    #[repr(C)]
    struct Pocket { lm_flow: P, lm_main: P, encoder: P, decoder: P, text_conditioner: P, vocab_json: P, token_scores_json: P, voice_embedding_cache_capacity: i32 }
    #[repr(C)]
    struct Supertonic { duration_predictor: P, text_encoder: P, vector_estimator: P, vocoder: P, tts_json: P, unicode_indexer: P, voice_style: P }
    #[repr(C)]
    struct ModelCfg { vits: Vits, num_threads: i32, debug: i32, provider: P, matcha: Matcha, kokoro: Kokoro, kitten: Kitten, zipvoice: Zipvoice, pocket: Pocket, supertonic: Supertonic }
    #[repr(C)]
    struct TtsCfg { model: ModelCfg, rule_fsts: P, max_num_sentences: i32, rule_fars: P, silence_scale: f32 }
    #[repr(C)]
    struct Audio { samples: *const f32, n: i32, sample_rate: i32 }

    type Create = unsafe extern "C" fn(*const TtsCfg) -> *const c_void;
    type Generate = unsafe extern "C" fn(*const c_void, P, i32, f32) -> *const Audio;
    type FreeAudio = unsafe extern "C" fn(*const Audio);
    type Destroy = unsafe extern "C" fn(*const c_void);

    pub struct Engine {
        tts: *const c_void,
        generate: Generate,
        free_audio: FreeAudio,
        destroy: Destroy,
        /// The model folder and lexicon this engine was made for.
        pub key: String,
        _strings: Vec<CString>,
        _lib: libloading::Library,
    }
    // The engine is only used behind a Mutex, one call at a time.
    unsafe impl Send for Engine {}

    impl Drop for Engine {
        fn drop(&mut self) {
            unsafe { (self.destroy)(self.tts) };
        }
    }

    fn open(lib: &Path) -> Result<libloading::Library, String> {
        #[cfg(windows)]
        {
            // Load the DLL's own dependencies (onnxruntime.dll) from its folder.
            unsafe { libloading::os::windows::Library::load_with_flags(lib, libloading::os::windows::LOAD_WITH_ALTERED_SEARCH_PATH) }.map(Into::into).map_err(|e| e.to_string())
        }
        #[cfg(not(windows))]
        {
            unsafe { libloading::Library::new(lib) }.map_err(|e| e.to_string())
        }
    }

    /// Loads a Kokoro (`vits` = false) or VITS/Piper model. `files` are (model, voices, tokens, lexicon) paths.
    pub fn load(lib_path: &Path, kokoro: bool, files: [&str; 4], threads: i32, key: String) -> Result<Engine, String> {
        let lib = open(lib_path)?;
        let (create, generate, free_audio, destroy) = unsafe {
            (
                *lib.get::<Create>(b"SherpaOnnxCreateOfflineTts\0").map_err(|e| e.to_string())?,
                *lib.get::<Generate>(b"SherpaOnnxOfflineTtsGenerate\0").map_err(|e| e.to_string())?,
                *lib.get::<FreeAudio>(b"SherpaOnnxDestroyOfflineTtsGeneratedAudio\0").map_err(|e| e.to_string())?,
                *lib.get::<Destroy>(b"SherpaOnnxDestroyOfflineTts\0").map_err(|e| e.to_string())?,
            )
        };
        let s: Vec<CString> = files.iter().map(|f| CString::new(*f).map_err(|_| "Bad path.".to_string())).collect::<Result<_, _>>()?;
        let cpu = CString::new("cpu").unwrap();
        let none = std::ptr::null();
        let opt = |c: &CString| if c.as_bytes().is_empty() { none } else { c.as_ptr() };
        // Every field starts zeroed (null strings, 0 numbers), like the header's memset example.
        let mut cfg: TtsCfg = unsafe { std::mem::zeroed() };
        cfg.model.num_threads = threads;
        cfg.model.provider = cpu.as_ptr();
        cfg.max_num_sentences = 1;
        cfg.silence_scale = 0.2;
        if kokoro {
            cfg.model.kokoro = Kokoro { model: s[0].as_ptr(), voices: s[1].as_ptr(), tokens: s[2].as_ptr(), data_dir: none, length_scale: 1.0, dict_dir: none, lexicon: opt(&s[3]), lang: none };
        } else {
            cfg.model.vits = Vits { model: s[0].as_ptr(), lexicon: opt(&s[3]), tokens: s[2].as_ptr(), data_dir: none, noise_scale: 0.667, noise_scale_w: 0.8, length_scale: 1.0, dict_dir: none };
        }
        let tts = unsafe { create(&cfg) };
        if tts.is_null() {
            return Err("The voice model didn't load.".into());
        }
        let mut keep = s;
        keep.push(cpu);
        Ok(Engine { tts, generate, free_audio, destroy, key, _strings: keep, _lib: lib })
    }

    impl Engine {
        /// Speech for one sentence: (samples, sample rate). `speed` > 1 is faster.
        pub fn say(&self, text: &str, sid: i32, speed: f32) -> Result<(Vec<f32>, u32), String> {
            let t = CString::new(text).map_err(|_| "Bad text.".to_string())?;
            let a = unsafe { (self.generate)(self.tts, t.as_ptr(), sid, speed) };
            if a.is_null() {
                return Err("The voice didn't make any audio.".into());
            }
            let out = unsafe {
                let r = &*a;
                let v = if r.samples.is_null() || r.n <= 0 { Vec::new() } else { std::slice::from_raw_parts(r.samples, r.n as usize).to_vec() };
                let rate = r.sample_rate.max(1) as u32;
                (self.free_audio)(a);
                (v, rate)
            };
            Ok(out)
        }
    }
}

static ENGINE: std::sync::Mutex<Option<warm::Engine>> = std::sync::Mutex::new(None);

/// N207: lets go of the warm natural voice (frees its memory; the next reply loads it again).
pub fn release_warm() -> bool {
    lexfix::release();
    cmudict::release();
    ENGINE.lock().unwrap_or_else(|e| e.into_inner()).take().is_some()
}
/// Set after a failed warm load, so later replies go straight to the program instead.
static WARM_OFF: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// One sentence with the warm engine; None when it can't be used (then the program is run instead). The engine
/// reloads when the extra lexicon gained words (`ready.entries`), at most once per reply.
fn say_warm(exe: &Path, model: &VoiceModel, text: &str, sid: u32, speed: f64, ready: &prepare::Ready) -> Option<Result<Vec<u8>, String>> {
    if WARM_OFF.load(std::sync::atomic::Ordering::Relaxed) {
        return None;
    }
    let lib = c_api_path(exe)?;
    let dir = Path::new(&model.dir);
    let kokoro = model.kind == "kokoro";
    let sid = if kokoro { sid.min(model.voices.len().saturating_sub(1) as u32) } else { 0 };
    let british = kokoro && model.voices.get(sid as usize).is_some_and(|v| v.starts_with('b'));
    let lexicon = if kokoro {
        let mut l: Vec<String> = [if british { "lexicon-gb-en.txt" } else { "lexicon-us-en.txt" }, "lexicon-zh.txt"].iter().filter(|n| dir.join(n).exists()).map(|n| dir.join(n).display().to_string()).collect();
        if let Some(x) = ready.extra.as_ref().filter(|x| !l.is_empty() && x.is_file()) {
            l.push(x.display().to_string());
        }
        l.join(",")
    } else if dir.join("lexicon.txt").exists() {
        dir.join("lexicon.txt").display().to_string()
    } else {
        String::new()
    };
    let model_file = if kokoro {
        dir.join("model.onnx")
    } else {
        std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).find(|p| p.extension().is_some_and(|x| x == "onnx"))?
    };
    let key = format!("{}|{lexicon}|{}", model.dir, ready.entries);
    let mut guard = ENGINE.lock().unwrap_or_else(|e| e.into_inner());
    if guard.as_ref().is_none_or(|e| e.key != key) {
        *guard = None;
        let threads = std::thread::available_parallelism().map(|n| n.get().clamp(1, 4)).unwrap_or(2) as i32;
        let files = [model_file.display().to_string(), dir.join("voices.bin").display().to_string(), dir.join("tokens.txt").display().to_string(), lexicon];
        match warm::load(&lib, kokoro, [&files[0], &files[1], &files[2], &files[3]], threads, key) {
            Ok(e) => *guard = Some(e),
            Err(_) => {
                WARM_OFF.store(true, std::sync::atomic::Ordering::Relaxed);
                return None;
            }
        }
    }
    let e = guard.as_ref()?;
    Some(e.say(text, sid as i32, speed.clamp(0.5, 2.0) as f32).map(|(s, rate)| wav_bytes(&s, rate)))
}

// ---------- download, check and unpack ----------

/// Checks a downloaded file against the size and SHA-256 recorded from the official listing.
pub fn verify(path: &Path, f: &BundleFile) -> Result<(), String> {
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    if meta.len() != f.size {
        return Err(format!("The download is {} bytes, not the expected {}.", meta.len(), f.size));
    }
    let mut h = Sha256::new();
    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    std::io::copy(&mut file, &mut h).map_err(|e| e.to_string())?;
    let got = format!("{:x}", h.finalize());
    if got != f.sha256 {
        return Err("The download doesn't match the official file (SHA-256 differs), so it was deleted.".into());
    }
    Ok(())
}

/// The system's own tar (Windows 10+ and macOS read .tar.bz2): arguments to unpack `archive` into `dest`.
/// Download → verify → unpack, with the network and unpacking passed in (tests use fakes).
pub async fn install_with<D, DF, X, XF>(b: &Bundle, folder: &Path, download: D, unpack: X, progress: &(dyn Fn(Progress) + Sync)) -> Result<PathBuf, String>
where
    D: FnOnce(&'static str, PathBuf) -> DF,
    DF: std::future::Future<Output = Result<(), String>>,
    X: FnOnce(PathBuf, PathBuf) -> XF,
    XF: std::future::Future<Output = Result<(), String>>,
{
    std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    let part = folder.join(format!("{}.part", b.file.name));
    progress(Progress { stage: "download".into(), pct: Some(0.0), line: format!("Downloading {} from GitHub…", b.file.name) });
    download(b.file.url, part.clone()).await?;
    progress(Progress { stage: "verify".into(), pct: Some(90.0), line: "Checking the file against the official SHA-256…".into() });
    if let Err(e) = verify(&part, &b.file) {
        let _ = std::fs::remove_file(&part);
        return Err(e);
    }
    progress(Progress { stage: "install".into(), pct: Some(95.0), line: "Unpacking…".into() });
    let r = unpack(part.clone(), folder.to_path_buf()).await;
    let _ = std::fs::remove_file(&part);
    r?;
    Ok(folder.to_path_buf())
}

async fn download_to(url: &'static str, to: PathBuf, total: u64, on: &(dyn Fn(Progress) + Sync)) -> Result<(), String> {
    let r = crate::providers::http().get(url).timeout(Duration::from_secs(60 * 60)).send().await.map_err(|e| format!("Couldn't reach GitHub: {e}"))?;
    if !r.status().is_success() {
        return Err(format!("GitHub answered {}.", r.status()));
    }
    let mut f = tokio::fs::File::create(&to).await.map_err(|e| e.to_string())?;
    let mut got: u64 = 0;
    let mut last = 0u64;
    let mut stream = r.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("The download stopped: {e}"))?;
        crate::dltrack::add(chunk.len() as u64).await?;
        got += chunk.len() as u64;
        if got > total + 1024 {
            return Err("The download is bigger than the official file.".into());
        }
        tokio::io::AsyncWriteExt::write_all(&mut f, &chunk).await.map_err(|e| e.to_string())?;
        if got - last > 4_000_000 {
            last = got;
            on(Progress { stage: "download".into(), pct: Some(got as f64 / total as f64 * 88.0), line: format!("Downloaded {} of {} MB", got / 1_000_000, total / 1_000_000) });
        }
    }
    tokio::io::AsyncWriteExt::flush(&mut f).await.map_err(|e| e.to_string())?;
    Ok(())
}

/// The Installs dialog's install for the natural voice files (called from installs_install).
pub async fn install_bundle(app: &AppHandle, b: &'static Bundle, base: &Path, on_progress: &Channel<Progress>) -> AppResult<PathBuf> {
    let folder = crate::installs::place::join_folder(base, b.folder);
    crate::dltrack::dest(&folder);
    let send = |p: Progress| {
        crate::dltrack::stage(&p.stage, &p.line);
        let _ = on_progress.send(p);
    };
    let total = b.file.size;
    let out = install_with(
        b,
        &folder,
        |url, to| async move { download_to(url, to, total, &send).await },
        |archive, dest| async move {
            crate::dltrack::phase("Unpacking");
            crate::untar::unpack(archive, dest).await
        },
        &send,
    )
    .await
    .map_err(AppError::Invalid)?;
    let db = app.state::<Db>();
    db.setting_set(DIR_SETTING, &base.display().to_string())?;
    let _ = db.audit("installs.voice", &format!("{} → {}", b.id, out.display()));
    send(Progress { stage: "done".into(), pct: Some(100.0), line: "Installed. Voice control can use the natural voice now.".into() });
    Ok(out)
}

/// For the Installs page: where each natural voice item is (None = not found).
pub fn installed(db: &Db) -> Vec<(&'static str, Option<String>)> {
    let st = find(db, None);
    let kokoro = st.models.iter().find(|m| m.kind == "kokoro" && !m.name.contains("int8")).map(|m| m.dir.clone());
    let small = st.models.iter().find(|m| m.kind == "kokoro" && m.name.contains("int8")).map(|m| m.dir.clone());
    let asr = |mark: &str| crate::voice3::hearing::find_model(&roots(db, None), mark).map(|p| p.display().to_string());
    vec![("voice-runtime", st.exe.clone()), ("voice-kokoro", kokoro), ("voice-kokoro-small", small), ("voice-asr-parakeet", asr("parakeet-tdt-0.6b")), ("voice-asr-live", asr("nemotron-speech-streaming"))]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("omnex-tts-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn bundles_come_only_from_the_official_releases_with_recorded_hashes() {
        for b in BUNDLES {
            assert!(b.file.url.starts_with("https://github.com/k2-fsa/sherpa-onnx/releases/download/"), "{}", b.id);
            assert!(b.file.url.ends_with(b.file.name));
            assert_eq!(b.file.sha256.len(), 64);
            assert!(b.file.sha256.chars().all(|c| c.is_ascii_hexdigit()));
            assert!(b.file.size > 1_000_000);
        }
        assert_eq!(bundle("voice-kokoro").unwrap().file.size, 349_886_476);
        assert!(bundle("anything-else").is_none());
    }

    #[test]
    fn finds_the_program_in_a_separate_tools_folder() {
        let root = tmp("tools");
        let bin = root.join("sherpa-onnx-v2").join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(bin.join(EXE), "x").unwrap();
        assert_eq!(find_exe_in(std::slice::from_ref(&root)), Some(bin.join(EXE)));
        assert_eq!(find_exe_in(&[root.join("nothing-here")]), None);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn finds_the_program_and_voices_in_the_unpacked_layout() {
        let root = tmp("detect");
        let bin = root.join("sherpa-onnx").join("sherpa-onnx-v2.0.4-win-x64-shared-MT-Release").join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(bin.join(EXE), "x").unwrap();
        let k = root.join("voices").join("kokoro-multi-lang-v1_0");
        std::fs::create_dir_all(&k).unwrap();
        for f in ["model.onnx", "voices.bin", "tokens.txt", "lexicon-us-en.txt", "lexicon-gb-en.txt"] {
            std::fs::write(k.join(f), "x").unwrap();
        }
        let st = detect(&root);
        assert!(st.ready, "{st:?}");
        assert!(st.exe.unwrap().ends_with(EXE));
        assert_eq!(st.models[0].kind, "kokoro");
        assert_eq!(st.models[0].voices[3], "af_heart", "the default voice (sid 3)");
        assert!(!detect(&tmp("empty")).ready);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn kokoro_arguments_use_the_lexicon_voice_and_speed() {
        let k = tmp("args");
        for f in ["model.onnx", "voices.bin", "tokens.txt", "lexicon-us-en.txt", "lexicon-gb-en.txt", "lexicon-zh.txt"] {
            std::fs::write(k.join(f), "x").unwrap();
        }
        let m = VoiceModel { kind: "kokoro".into(), dir: k.display().to_string(), name: "kokoro-multi-lang-v1_0".into(), voices: KOKORO_V1_VOICES.iter().map(|v| v.to_string()).collect() };
        let a = tts_args(&m, "- Hello there.", 3, 1.0, Path::new("out.wav"), None);
        assert!(a.iter().any(|x| x == "--sid=3"));
        assert!(a.iter().any(|x| x.starts_with("--kokoro-lexicon=") && x.contains("lexicon-us-en.txt")));
        assert!(a.iter().any(|x| x == "--kokoro-length-scale=1.00"));
        assert_eq!(a.last().unwrap(), "Hello there.", "the text is one last argument, without a leading dash");
        let brit = tts_args(&m, "Hi", 21, 2.0, Path::new("o.wav"), None);
        assert!(brit.iter().any(|x| x.contains("lexicon-gb-en.txt")), "British voice, British lexicon");
        assert!(brit.iter().any(|x| x == "--kokoro-length-scale=0.50"), "twice as fast");
        assert!(tts_args(&m, "x", 999, 1.0, Path::new("o.wav"), None).iter().any(|x| x == "--sid=27"), "speaker id kept in range");
        // Omnex's extra lexicon goes last, after the base files (sherpa adds its words).
        let extra = k.join("kokoro-extra-us.txt");
        std::fs::write(&extra, "opened ˈ O p ᵊ n d\n").unwrap();
        let lex = tts_args(&m, "Opened.", 3, 1.0, Path::new("o.wav"), Some(&extra)).into_iter().find(|x| x.starts_with("--kokoro-lexicon=")).unwrap();
        assert!(lex.ends_with("kokoro-extra-us.txt") && lex.contains("lexicon-us-en.txt,"), "{lex}");
        let none = tts_args(&m, "Opened.", 3, 1.0, Path::new("o.wav"), Some(&k.join("missing.txt"))).into_iter().find(|x| x.starts_with("--kokoro-lexicon=")).unwrap();
        assert!(!none.contains("missing"), "a missing extra file is left out");
        let _ = std::fs::remove_dir_all(&k);
    }

    #[test]
    fn wav_bytes_have_a_valid_header() {
        let b = wav_bytes(&[0.0, 1.0, -1.0, 2.0], 24_000);
        assert_eq!(&b[..4], b"RIFF");
        assert_eq!(&b[8..16], b"WAVEfmt ");
        assert_eq!(u32::from_le_bytes(b[24..28].try_into().unwrap()), 24_000);
        assert_eq!(b.len(), 44 + 8);
        assert_eq!(i16::from_le_bytes(b[46..48].try_into().unwrap()), 32767, "clipped to full scale");
    }

    /// The real warm engine against an unpacked runtime and Kokoro (run with OMNEX_TTS_ROOT set and --ignored).
    #[test]
    #[ignore]
    fn real_warm_engine_speaks_fast() {
        let Ok(root) = std::env::var("OMNEX_TTS_ROOT") else { return };
        let st = detect(Path::new(&root));
        assert!(st.ready, "{st:?}");
        let exe = PathBuf::from(st.exe.unwrap());
        let model = st.models[0].clone();
        let t0 = std::time::Instant::now();
        let r = prepare::Ready { text: String::new(), extra: None, entries: 0 };
        let first = say_warm(&exe, &model, "Opened Notes.", 3, 1.0, &r).expect("warm engine available").expect("speech");
        let load = t0.elapsed();
        let t1 = std::time::Instant::now();
        let second = say_warm(&exe, &model, "Okay, this is the second reply.", 3, 1.0, &r).unwrap().unwrap();
        let next = t1.elapsed();
        eprintln!("first (load + speak): {load:?}, next: {next:?}, bytes {} {}", first.len(), second.len());
        assert!(first.len() > 1000 && second.len() > 1000);
        assert!(next < load, "the model stays loaded");
    }

    #[test]
    fn text_is_cleaned_and_capped() {
        assert_eq!(clean_text("—  line one\nline\ttwo "), "line one line two");
        assert_eq!(clean_text(&"a".repeat(900)).len(), 600);
    }

    fn fake_bundle(bytes: &[u8]) -> Bundle {
        let sha = format!("{:x}", Sha256::digest(bytes));
        Bundle { id: "voice-test", folder: "voices", size_mb: 1, file: BundleFile { name: "t.tar.bz2", url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/x/t.tar.bz2", sha256: Box::leak(sha.into_boxed_str()), size: bytes.len() as u64 } }
    }

    #[test]
    fn a_verified_download_is_unpacked_and_a_bad_one_deleted() {
        let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
        let folder = tmp("install");
        let good = b"official bytes".to_vec();
        let b = fake_bundle(&good);
        let unpacked = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let u2 = unpacked.clone();
        let g2 = good.clone();
        let r = rt.block_on(install_with(&b, &folder, |_url, to| async move { std::fs::write(&to, &g2).map_err(|e| e.to_string()) }, |_a, _d| async move { u2.store(true, std::sync::atomic::Ordering::SeqCst); Ok(()) }, &|_| {}));
        assert!(r.is_ok(), "{r:?}");
        assert!(unpacked.load(std::sync::atomic::Ordering::SeqCst));
        assert!(!folder.join("t.tar.bz2.part").exists(), "the archive is removed after unpacking");
        // Tampered bytes of the same size: refused, never unpacked, deleted.
        let never = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let n2 = never.clone();
        let r = rt.block_on(install_with(&b, &folder, |_url, to| async move { std::fs::write(&to, b"OFFICIAL BYTES").map_err(|e| e.to_string()) }, |_a, _d| async move { n2.store(true, std::sync::atomic::Ordering::SeqCst); Ok(()) }, &|_| {}));
        assert!(r.unwrap_err().contains("SHA-256"));
        assert!(!never.load(std::sync::atomic::Ordering::SeqCst));
        assert!(!folder.join("t.tar.bz2.part").exists());
        let _ = std::fs::remove_dir_all(&folder);
    }
}
