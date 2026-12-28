//! Gets a sentence ready for Kokoro: the normalizer, then the lexicon fixes (with the extra lexicon file).
use super::lexfix::{self, Extra, Lookup};
use super::{cmudict, normalize, VoiceModel};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// What sherpa gets: the text, the extra lexicon file (when there is one) and how many entries it has (the
/// warm engine reloads when that number changes).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Ready {
    pub text: String,
    pub extra: Option<PathBuf>,
    pub entries: usize,
}

/// A Kokoro voice's base lexicons: its own (GB for British voices, b*), the US one as a fallback for British
/// voices, and whether it's British. None for models without English lexicon files (older espeak models).
pub fn lexicons(model: &VoiceModel, sid: u32) -> Option<(PathBuf, Option<PathBuf>, bool)> {
    if model.kind != "kokoro" {
        return None;
    }
    let dir = Path::new(&model.dir);
    let sid = sid.min(model.voices.len().saturating_sub(1) as u32);
    let british = model.voices.get(sid as usize).is_some_and(|v| v.starts_with('b'));
    let (gb, us) = (dir.join("lexicon-gb-en.txt"), dir.join("lexicon-us-en.txt"));
    match (british, gb.is_file(), us.is_file()) {
        (true, true, us_ok) => Some((gb, us_ok.then_some(us), true)),
        (_, _, true) => Some((us, None, false)),
        _ => None,
    }
}

static EXTRAS: Mutex<Vec<Extra>> = Mutex::new(Vec::new());

/// Normalizes `text` and fixes its words for this voice. `ahead` (the whole reply) is fixed too, so one reply
/// adds its new words at once and the warm voice reloads at most once. `data`: the folder for the extra file;
/// `dict`: the CMU pronouncing dictionary (used when the file is there).
pub fn ready(model: &VoiceModel, sid: u32, text: &str, ahead: Option<&str>, data: Option<&Path>, dict: Option<&Path>) -> Ready {
    let norm = normalize::for_kokoro(text);
    let Some((own, fallback, british)) = lexicons(model, sid) else { return Ready { text: norm, ..Ready::default() } };
    let (Some(primary), fb) = (lexfix::cached(&own), fallback.as_deref().and_then(lexfix::cached)) else { return Ready { text: norm, ..Ready::default() } };
    let path = data.map(|d| d.join(if british { "kokoro-extra-gb.txt" } else { "kokoro-extra-us.txt" }));
    let cmu = dict.and_then(cmudict::cached);
    let cmu = cmu.as_deref();
    let mut extras = EXTRAS.lock().unwrap_or_else(|e| e.into_inner());
    let empty = std::collections::BTreeMap::new();
    let idx = path.as_ref().map(|p| match extras.iter().position(|x| &x.path == p) {
        Some(i) => i,
        None => {
            let seed = !p.exists();
            let mut x = Extra::open(p.clone());
            if seed {
                let (_, e) = lexfix::fix_text(&normalize::for_kokoro(lexfix::SEED), &Lookup { primary: &primary, fallback: fb.as_deref(), extra: &x.words, british, cmu });
                x.add(&e);
            }
            extras.push(x);
            extras.len() - 1
        }
    });
    let mut new = Vec::new();
    let said = {
        let words = idx.map(|i| &extras[i].words).unwrap_or(&empty);
        let lk = Lookup { primary: &primary, fallback: fb.as_deref(), extra: words, british, cmu };
        if let Some(a) = ahead.filter(|a| !a.trim().is_empty()) {
            new.extend(lexfix::fix_text(&normalize::for_kokoro(a), &lk).1);
        }
        let (said, e) = lexfix::fix_text(&norm, &lk);
        new.extend(e);
        said
    };
    match idx {
        Some(i) => {
            let x = &mut extras[i];
            x.add(&new);
            let has_file = x.path.is_file();
            Ready { text: said, extra: has_file.then(|| x.path.clone()), entries: x.words.len() }
        }
        None => Ready { text: said, ..Ready::default() },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn model(dir: &Path) -> VoiceModel {
        VoiceModel { kind: "kokoro".into(), dir: dir.display().to_string(), name: "kokoro-multi-lang-v1_0".into(), voices: super::super::KOKORO_V1_VOICES.iter().map(|v| v.to_string()).collect() }
    }

    #[test]
    fn a_reply_is_normalized_fixed_and_its_new_words_saved() {
        let root = std::env::temp_dir().join(format!("omnex-kokoro-ready-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let (k, data) = (root.join("kokoro"), root.join("data"));
        std::fs::create_dir_all(&k).unwrap();
        std::fs::write(k.join("lexicon-us-en.txt"), "open ˈ O p ᵊ n\nthe ð ə\nfile f ˈ I l\nthat ð æ t\nninety n ˈ I n d i\npercent p ə ɹ s ˈ ɛ n t\ndone d ˈ ʌ n\nseven s ˈ ɛ v ə n\ngigabytes ɡ ˈ ɪ ɡ ə b ˌ I t s\nsystem s ˈ ɪ s t ə m\nready ɹ ˈ ɛ d i\n").unwrap();
        std::fs::write(k.join("lexicon-gb-en.txt"), "open ˈ Q p ᵊ n\n").unwrap();
        let m = model(&k);
        let r = ready(&m, 3, "Opened the file. That's 90% done (7 GB), systems ready.", Some("Opened the file. Then it opens."), Some(&data), None);
        assert_eq!(r.text, "Opened the file. That's ninety percent done seven gigabytes, systems ready.");
        let extra = r.extra.clone().expect("extra file");
        assert!(extra.ends_with("kokoro-extra-us.txt"));
        let body = std::fs::read_to_string(&extra).unwrap();
        for line in ["opened ˈ O p ᵊ n d", "that's ð æ t s", "systems s ˈ ɪ s t ə m z", "opens ˈ O p ᵊ n z"] {
            assert!(body.lines().any(|l| l == line), "{line} in {body}");
        }
        // The same reply again adds nothing (the warm voice doesn't reload).
        let again = ready(&m, 3, "Opened the file.", None, Some(&data), None);
        assert_eq!(again.entries, r.entries);
        // A British voice (bf_emma) gets its own file.
        let b = ready(&m, 21, "Opened.", None, Some(&data), None);
        assert!(b.extra.unwrap().ends_with("kokoro-extra-gb.txt"));
        // Without a data folder, the text is still normalized and fixed.
        assert_eq!(ready(&m, 3, "GPU 5", None, None, None).text, "G P U five");
        // A dictionary file that isn't there changes nothing.
        assert_eq!(ready(&m, 3, "GPU 5", None, None, Some(Path::new("Z:/none/cmudict.dict"))).text, "G P U five");
        let _ = std::fs::remove_dir_all(&root);
    }

    /// Against the real Kokoro lexicons: prints what sherpa would get for sample lines (OMNEX_KOKORO_DIR = the
    /// kokoro-multi-lang-v1_0 folder, OMNEX_KOKORO_OUT = a folder for the extra files and the texts; --ignored).
    #[test]
    #[ignore]
    fn real_lexicon_samples() {
        let (Ok(dir), Ok(out)) = (std::env::var("OMNEX_KOKORO_DIR"), std::env::var("OMNEX_KOKORO_OUT")) else { return };
        let m = model(Path::new(&dir));
        let out = PathBuf::from(out);
        let samples = std::fs::read_to_string(out.join("samples.txt")).unwrap();
        for (sid, tag) in [(3u32, "us"), (21, "gb")] {
            let t0 = std::time::Instant::now();
            let lines: Vec<String> = samples.lines().filter(|l| !l.trim().is_empty()).map(|l| ready(&m, sid, l, Some(&samples), Some(&out), std::env::var("OMNEX_CMUDICT").ok().as_deref().map(Path::new)).text).collect();
            eprintln!("{tag}: {} lines in {:?}", lines.len(), t0.elapsed());
            std::fs::write(out.join(format!("fixed-{tag}.txt")), lines.join("\n")).unwrap();
        }
    }
}
