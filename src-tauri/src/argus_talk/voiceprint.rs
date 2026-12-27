//! The owner's voiceprint (answer 4, "only my voice"): sherpa-onnx's speaker-embedding extractor through its C API
//! (v2.0.4 c-api.h), loaded at run time from the same runtime folder as fast hearing and the natural voice. The model
//! is any sherpa-onnx speaker model in the models folders (3D-Speaker CAM++ / ERes2Net, WeSpeaker, NeMo TitaNet).
//! The audio stays on this computer; only the vector goes back to the app.

use std::ffi::{c_char, c_void, CString};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::Engine;
use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

#[repr(C)]
struct Cfg {
    model: *const c_char,
    num_threads: i32,
    debug: i32,
    provider: *const c_char,
}

type Create = unsafe extern "C" fn(*const Cfg) -> *const c_void;
type Destroy = unsafe extern "C" fn(*const c_void);
type Dim = unsafe extern "C" fn(*const c_void) -> i32;
type MakeStream = unsafe extern "C" fn(*const c_void) -> *const c_void;
type Accept = unsafe extern "C" fn(*const c_void, i32, *const f32, i32);
type Finished = unsafe extern "C" fn(*const c_void);
type Ready = unsafe extern "C" fn(*const c_void, *const c_void) -> i32;
type Compute = unsafe extern "C" fn(*const c_void, *const c_void) -> *const f32;
type FreeVec = unsafe extern "C" fn(*const f32);
type FreeStream = unsafe extern "C" fn(*const c_void);

struct Extractor {
    ex: *const c_void,
    dim: usize,
    destroy: Destroy,
    make_stream: MakeStream,
    accept: Accept,
    finished: Finished,
    ready: Ready,
    compute: Compute,
    free_vec: FreeVec,
    free_stream: FreeStream,
    key: String,
    _strings: [CString; 2],
    _lib: libloading::Library,
}
// Only used behind a Mutex, one call at a time.
unsafe impl Send for Extractor {}

impl Drop for Extractor {
    fn drop(&mut self) {
        unsafe { (self.destroy)(self.ex) };
    }
}

fn open(lib: &Path) -> Result<libloading::Library, String> {
    #[cfg(windows)]
    {
        // Its own dependencies (onnxruntime.dll) load from its folder.
        unsafe { libloading::os::windows::Library::load_with_flags(lib, libloading::os::windows::LOAD_WITH_ALTERED_SEARCH_PATH) }.map(Into::into).map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        unsafe { libloading::Library::new(lib) }.map_err(|e| e.to_string())
    }
}

fn load(lib_path: &Path, model: &Path) -> Result<Extractor, String> {
    let lib = open(lib_path)?;
    macro_rules! sym {
        ($t:ty, $n:literal) => {
            *unsafe { lib.get::<$t>($n) }.map_err(|e| e.to_string())?
        };
    }
    let create: Create = sym!(Create, b"SherpaOnnxCreateSpeakerEmbeddingExtractor\0");
    let destroy: Destroy = sym!(Destroy, b"SherpaOnnxDestroySpeakerEmbeddingExtractor\0");
    let dim: Dim = sym!(Dim, b"SherpaOnnxSpeakerEmbeddingExtractorDim\0");
    let make_stream: MakeStream = sym!(MakeStream, b"SherpaOnnxSpeakerEmbeddingExtractorCreateStream\0");
    let accept: Accept = sym!(Accept, b"SherpaOnnxOnlineStreamAcceptWaveform\0");
    let finished: Finished = sym!(Finished, b"SherpaOnnxOnlineStreamInputFinished\0");
    let ready: Ready = sym!(Ready, b"SherpaOnnxSpeakerEmbeddingExtractorIsReady\0");
    let compute: Compute = sym!(Compute, b"SherpaOnnxSpeakerEmbeddingExtractorComputeEmbedding\0");
    let free_vec: FreeVec = sym!(FreeVec, b"SherpaOnnxSpeakerEmbeddingExtractorDestroyEmbedding\0");
    let free_stream: FreeStream = sym!(FreeStream, b"SherpaOnnxDestroyOnlineStream\0");
    let m = CString::new(model.display().to_string()).map_err(|_| "Bad model path.".to_string())?;
    let cpu = CString::new("cpu").unwrap();
    let threads = std::thread::available_parallelism().map(|n| n.get().clamp(1, 2)).unwrap_or(1) as i32;
    let cfg = Cfg { model: m.as_ptr(), num_threads: threads, debug: 0, provider: cpu.as_ptr() };
    let ex = unsafe { create(&cfg) };
    if ex.is_null() {
        return Err("The speaker model didn't load.".into());
    }
    let d = unsafe { dim(ex) }.max(0) as usize;
    Ok(Extractor { ex, dim: d, destroy, make_stream, accept, finished, ready, compute, free_vec, free_stream, key: model.display().to_string(), _strings: [m, cpu], _lib: lib })
}

impl Extractor {
    fn embed(&self, samples: &[f32], rate: u32) -> Result<Vec<f32>, String> {
        unsafe {
            let s = (self.make_stream)(self.ex);
            if s.is_null() {
                return Err("The speaker model couldn't start.".into());
            }
            (self.accept)(s, rate as i32, samples.as_ptr(), samples.len() as i32);
            (self.finished)(s);
            let out = if (self.ready)(self.ex, s) == 0 {
                Err("Say a little more (about two seconds).".to_string())
            } else {
                let v = (self.compute)(self.ex, s);
                if v.is_null() {
                    Err("The speaker model gave no answer.".into())
                } else {
                    let r = std::slice::from_raw_parts(v, self.dim).to_vec();
                    (self.free_vec)(v);
                    Ok(r)
                }
            };
            (self.free_stream)(s);
            out
        }
    }
}

static EX: Mutex<Option<Extractor>> = Mutex::new(None);

fn is_speaker_model(name: &str) -> bool {
    let n = name.to_lowercase();
    n.ends_with(".onnx") && ["speaker", "3dspeaker", "wespeaker", "titanet", "campplus", "eres2net", "voxceleb"].iter().any(|k| n.contains(k))
}

/// A speaker-embedding model file in the models folders (3 levels deep at most).
pub fn find_model(roots: &[PathBuf]) -> Option<PathBuf> {
    fn walk(d: &Path, depth: u8) -> Option<PathBuf> {
        let mut dirs = Vec::new();
        for e in std::fs::read_dir(d).ok()?.flatten() {
            let p = e.path();
            if p.is_dir() {
                dirs.push(p);
            } else if p.file_name().is_some_and(|n| is_speaker_model(&n.to_string_lossy())) {
                return Some(p);
            }
        }
        if depth == 0 {
            return None;
        }
        dirs.sort();
        dirs.iter().find_map(|p| walk(p, depth - 1))
    }
    roots.iter().find_map(|r| walk(r, 3))
}

/// Samples from a 16-bit PCM WAV (the first channel), with its rate. None when it isn't one.
pub fn decode_wav(b: &[u8]) -> Option<(Vec<f32>, u32)> {
    if b.len() < 44 || &b[0..4] != b"RIFF" || &b[8..12] != b"WAVE" {
        return None;
    }
    let (mut at, mut channels, mut rate, mut bits) = (12usize, 1u16, 16000u32, 16u16);
    while at + 8 <= b.len() {
        let id = &b[at..at + 4];
        let len = u32::from_le_bytes(b[at + 4..at + 8].try_into().ok()?) as usize;
        let body = at + 8;
        if id == b"fmt " && body + 16 <= b.len() {
            channels = u16::from_le_bytes([b[body + 2], b[body + 3]]).max(1);
            rate = u32::from_le_bytes(b[body + 4..body + 8].try_into().ok()?);
            bits = u16::from_le_bytes([b[body + 14], b[body + 15]]);
        } else if id == b"data" {
            if bits != 16 {
                return None;
            }
            let end = (body + len).min(b.len());
            let step = 2 * channels as usize;
            let v = b[body..end].chunks_exact(step).map(|c| i16::from_le_bytes([c[0], c[1]]) as f32 / 32768.0).collect();
            return Some((v, rate));
        }
        at = body + len + (len & 1);
    }
    None
}

fn paths(db: &Db) -> (Option<PathBuf>, Option<PathBuf>) {
    let lib = crate::voice3::hearing::sherpa_bin(db).and_then(|bin| crate::voice_tts::c_api_path(&bin.join("x")));
    (lib, find_model(&crate::voice3::hearing::model_roots(db)))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceprintStatus {
    pub ready: bool,
    /// The model's file name (no folders).
    pub model: String,
    pub problem: Option<String>,
}

#[tauri::command]
pub async fn argus_voiceprint_status(app: AppHandle) -> AppResult<VoiceprintStatus> {
    let (lib, model) = {
        let db = app.state::<Db>();
        paths(&db)
    };
    let name = model.as_ref().and_then(|m| m.file_name()).map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let problem = match (&lib, &model) {
        (None, _) => Some("Get the natural voice program (sherpa-onnx) in Installs → Voice first.".to_string()),
        (_, None) => Some("Put a sherpa-onnx speaker model (for example 3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx) in your models folder.".to_string()),
        _ => None,
    };
    Ok(VoiceprintStatus { ready: problem.is_none(), model: name, problem })
}

/// The voiceprint vector of one utterance (16-bit WAV, base64).
#[tauri::command]
pub async fn argus_voiceprint(app: AppHandle, wav_base64: String) -> AppResult<Vec<f32>> {
    if wav_base64.len() > 4_000_000 {
        return Err(AppError::Invalid("That recording is too long.".into()));
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(wav_base64.trim()).map_err(|_| AppError::Invalid("That isn't a recording.".into()))?;
    let (samples, rate) = decode_wav(&bytes).ok_or_else(|| AppError::Invalid("That isn't a 16-bit WAV recording.".into()))?;
    let (lib, model) = {
        let db = app.state::<Db>();
        paths(&db)
    };
    let (Some(lib), Some(model)) = (lib, model) else {
        return Err(AppError::Invalid("Voice recognition isn't set up on this computer yet.".into()));
    };
    crate::error::blocking(move || embed_with(&lib, &model, &samples, rate).map_err(AppError::Invalid)).await
}

fn embed_with(lib: &Path, model: &Path, samples: &[f32], rate: u32) -> Result<Vec<f32>, String> {
    let mut g = EX.lock().unwrap_or_else(|e| e.into_inner());
    if g.as_ref().is_none_or(|e| e.key != model.display().to_string()) {
        *g = None;
        *g = Some(load(lib, model)?);
    }
    g.as_ref().ok_or("The speaker model didn't load.")?.embed(samples, rate)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wav(samples: &[f32], rate: u32) -> Vec<u8> {
        crate::voice_tts::wav_bytes(samples, rate)
    }

    #[test]
    fn reads_a_wav() {
        let s: Vec<f32> = (0..1600).map(|i| (i as f32 / 10.0).sin() * 0.5).collect();
        let (v, rate) = decode_wav(&wav(&s, 16000)).unwrap();
        assert_eq!(rate, 16000);
        assert_eq!(v.len(), 1600);
        assert!((v[10] - s[10]).abs() < 0.001);
        assert!(decode_wav(b"nope").is_none());
    }

    #[test]
    fn finds_speaker_models_only() {
        let d = std::env::temp_dir().join(format!("omnex-spk-{}", std::process::id()));
        let sub = d.join("speaker-id");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::write(d.join("model.onnx"), b"x").unwrap();
        assert!(find_model(std::slice::from_ref(&d)).is_none());
        std::fs::write(sub.join("3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx"), b"x").unwrap();
        assert!(find_model(std::slice::from_ref(&d)).unwrap().ends_with("3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx"));
        let _ = std::fs::remove_dir_all(&d);
        assert!(is_speaker_model("wespeaker_en_voxceleb_resnet34.onnx"));
        assert!(!is_speaker_model("parakeet-encoder.onnx"));
    }

    /// The real model on this PC (skipped where it isn't installed): two takes of one "voice" are closer than a
    /// different one.
    #[test]
    fn real_model_when_installed() {
        use std::f32::consts::TAU;
        let lib = PathBuf::from(r"G:\OmnexWork\tools\sherpa-onnx\sherpa-onnx-v2.0.4-win-x64-shared-MT-Release\lib\sherpa-onnx-c-api.dll");
        let Some(model) = find_model(&[PathBuf::from(r"G:\OmnexWork\models")]) else { return };
        if !lib.exists() {
            return;
        }
        let voice = |f0: f32, seed: u32| -> Vec<f32> {
            let mut s = seed;
            (0..48000)
                .map(|i| {
                    s = s.wrapping_mul(1103515245).wrapping_add(12345);
                    let t = i as f32 / 16000.0;
                    let env = 0.6 + 0.4 * (t * 3.0).sin();
                    env * (0.3 * (TAU * f0 * t).sin() + 0.15 * (TAU * 2.0 * f0 * t).sin() + 0.08 * (TAU * 3.1 * f0 * t).sin()) + 0.01 * ((s >> 8) as f32 / 8_388_608.0 - 1.0)
                })
                .collect()
        };
        let a = embed_with(&lib, &model, &voice(120.0, 1), 16000).expect("embedding");
        let b = embed_with(&lib, &model, &voice(121.0, 2), 16000).unwrap();
        let c = embed_with(&lib, &model, &voice(260.0, 3), 16000).unwrap();
        assert!(a.len() >= 64 && a.iter().all(|x| x.is_finite()));
        let cos = |x: &[f32], y: &[f32]| x.iter().zip(y).map(|(p, q)| p * q).sum::<f32>() / (x.iter().map(|p| p * p).sum::<f32>().sqrt() * y.iter().map(|q| q * q).sum::<f32>().sqrt());
        assert!(cos(&a, &b) > cos(&a, &c), "same voice closer: {} vs {}", cos(&a, &b), cos(&a, &c));
    }
}
