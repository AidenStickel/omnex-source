//! The CMU Pronouncing Dictionary (cmudict, BSD-style license; the owner keeps a copy on this PC, never in the
//! repo) as the first fallback for words Kokoro's lexicon lacks. It has the inflected forms the lexicons miss
//! ("opened OW1 P AH0 N D"). ARPAbet is mapped to Kokoro's (misaki) phoneme symbols, US or British.
//! Measured 2026-12-28 on every 20th word found in both cmudict and Kokoro's lexicons: US 63% exact, 94% of
//! phonemes the same; British 50% exact, 91% the same (most misses are stress marks and weak vowels).
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

/// Per computer (device.* never syncs): the CMU pronouncing dictionary (cmudict.dict) the quick voice falls back on
/// for words its lexicon lacks. Empty = the default place; a missing file is simply not used.
pub const SETTING: &str = "device.voice.cmudict";
/// Where the owner's copy lives by default.
pub const DEFAULT_PATH: &str = if cfg!(windows) { r"G:\Apps\dictionaries\cmudict\cmudict.dict" } else { "" };

pub struct Cmu {
    words: HashMap<Box<str>, Box<str>>,
}

impl Cmu {
    /// "word  PH1 PH2 # comment" lines; "word(2)" variants are skipped (the first one is the common one).
    pub fn parse(text: &str) -> Cmu {
        let mut words = HashMap::with_capacity(text.len() / 24);
        for line in text.lines() {
            let line = line.split('#').next().unwrap_or("").trim();
            let Some((w, p)) = line.split_once(char::is_whitespace) else { continue };
            if w.ends_with(')') || p.trim().is_empty() {
                continue;
            }
            words.entry(w.to_lowercase().into_boxed_str()).or_insert_with(|| p.trim().into());
        }
        Cmu { words }
    }
    /// A word in Kokoro's symbols.
    pub fn get(&self, w: &str, british: bool) -> Option<String> {
        self.words.get(w).map(|a| to_kokoro(a, british))
    }
}

static CACHE: Mutex<Option<(PathBuf, Arc<Cmu>)>> = Mutex::new(None);

/// The dictionary at `path`, read once (about 135,000 words); None when the file isn't there.
pub fn cached(path: &Path) -> Option<Arc<Cmu>> {
    let mut c = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, d)) = c.as_ref().filter(|(p, _)| p == path) {
        return Some(d.clone());
    }
    let d = Arc::new(Cmu::parse(&std::fs::read_to_string(path).ok()?));
    *c = Some((path.to_path_buf(), d.clone()));
    Some(d)
}

pub fn release() {
    *CACHE.lock().unwrap_or_else(|e| e.into_inner()) = None;
}

/// The dictionary file to use: the setting, else the default place.
pub fn path_from(setting: Option<&str>) -> Option<PathBuf> {
    let p = setting.map(str::trim).filter(|s| !s.is_empty()).unwrap_or(DEFAULT_PATH);
    (!p.is_empty()).then(|| PathBuf::from(p))
}

struct Ph<'a> {
    base: &'a str,
    stress: Option<char>,
}

fn vowel(b: &str) -> &'static str {
    match b {
        "AA" => "ɑ",
        "AE" => "æ",
        "AH" => "ʌ",
        "AO" => "ɔ",
        "AW" => "W",
        "AY" => "I",
        "EH" => "ɛ",
        "ER" => "ɜ ɹ",
        "EY" => "A",
        "IH" => "ɪ",
        "IY" => "i",
        "OW" => "O",
        "OY" => "Y",
        "UH" => "ʊ",
        "UW" => "u",
        _ => "",
    }
}

fn consonant(b: &str) -> &'static str {
    match b {
        "B" => "b",
        "CH" => "ʧ",
        "D" => "d",
        "DH" => "ð",
        "F" => "f",
        "G" => "ɡ",
        "HH" => "h",
        "JH" => "ʤ",
        "K" => "k",
        "L" => "l",
        "M" => "m",
        "N" => "n",
        "NG" => "ŋ",
        "P" => "p",
        "R" => "ɹ",
        "S" => "s",
        "SH" => "ʃ",
        "T" => "t",
        "TH" => "θ",
        "V" => "v",
        "W" => "w",
        "Y" => "j",
        "Z" => "z",
        "ZH" => "ʒ",
        _ => "",
    }
}

/// ARPAbet ("OW1 P AH0 N D") to Kokoro's symbols ("ˈ O p ᵊ n d" British-style, "ˈ O p ə n d" US). Stress goes
/// right before the vowel, like the lexicons. US: flapped t (ɾ) between a vowel and an unstressed vowel, weak ᵻ in
/// -es/-ed. British: no r unless a vowel follows, long vowels (iː, uː, ɑː, ɔː, ɜː), centring ɛː/ɪə/ʊə, ᵊ in -tion/-al.
pub fn to_kokoro(arpa: &str, british: bool) -> String {
    let p: Vec<Ph> = arpa
        .split_whitespace()
        .map(|t| {
            let stress = t.chars().last().filter(char::is_ascii_digit);
            Ph { base: t.trim_end_matches(|c: char| c.is_ascii_digit()), stress }
        })
        .collect();
    let is_v = |i: usize| p.get(i).is_some_and(|x| x.stress.is_some());
    let base = |i: usize| p.get(i).map_or("", |x| x.base);
    let mut out: Vec<&str> = Vec::new();
    for (i, x) in p.iter().enumerate() {
        let (b, next, prev) = (x.base, base(i + 1), if i > 0 { base(i - 1) } else { "" });
        let Some(s) = x.stress else {
            if british && b == "R" && !is_v(i + 1) {
                continue;
            }
            if !british && b == "T" && i > 0 && (is_v(i - 1) || prev == "R") && p.get(i + 1).is_some_and(|n| n.stress == Some('0')) {
                out.push("ɾ");
                continue;
            }
            out.push(consonant(b));
            continue;
        };
        let r_no_vowel = next == "R" && !is_v(i + 2);
        let final_weak = i + 2 == p.len() && ((next == "Z" && matches!(prev, "S" | "Z" | "SH" | "ZH" | "CH" | "JH")) || (next == "D" && matches!(prev, "T" | "D")));
        let v: &str = match (b, s) {
            ("AH" | "IH", '0') if final_weak => if british { "ɪ" } else { "ᵻ" },
            ("AH", '0') if british && matches!(next, "N" | "L") && !is_v(i + 2) => "ᵊ",
            ("AH", '0') => "ə",
            ("ER", '0') if british => if is_v(i + 1) { "ə ɹ" } else { "ə" },
            ("ER", '0') => "ə ɹ",
            ("ER", _) if british => if is_v(i + 1) { "ɜ ː ɹ" } else { "ɜ ː" },
            ("IY", '0') => "i",
            ("AA", _) if british => if r_no_vowel { "ɑ ː" } else { "ɒ" },
            ("AE", _) if british => "a",
            ("AO", _) if british => "ɔ ː",
            ("OW", _) if british => "Q",
            ("IY", _) if british => "i ː",
            ("UW", _) if british => "u ː",
            ("EH", _) if british && r_no_vowel => "ɛ ː",
            ("IH", _) if british && r_no_vowel => "ɪ ə",
            ("UH", _) if british && r_no_vowel => "ʊ ə",
            _ => vowel(b),
        };
        match s {
            '1' => out.push("ˈ"),
            '2' => out.push("ˌ"),
            _ => {}
        }
        out.push(v);
    }
    out.into_iter().filter(|t| !t.is_empty()).collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arpabet_maps_to_kokoro_symbols() {
        // Same as Kokoro's US lexicon.
        assert_eq!(to_kokoro("S IH1 S T AH0 M Z", false), "s ˈ ɪ s t ə m z");
        assert_eq!(to_kokoro("DH AE1 T S", false), "ð ˈ æ t s");
        assert_eq!(to_kokoro("P ER0 S EH1 N T", false), "p ə ɹ s ˈ ɛ n t");
        assert_eq!(to_kokoro("B AA1 K S AH0 Z", false), "b ˈ ɑ k s ᵻ z");
        assert_eq!(to_kokoro("W AA1 N T IH0 D", false), "w ˈ ɑ n t ᵻ d");
        assert_eq!(to_kokoro("OW1 P AH0 N D", false), "ˈ O p ə n d");
        assert_eq!(to_kokoro("S IH1 T IY0", false), "s ˈ ɪ ɾ i", "flapped t");
        // British.
        assert_eq!(to_kokoro("OW1 P AH0 N D", true), "ˈ Q p ᵊ n d");
        assert_eq!(to_kokoro("P ER0 S EH1 N T", true), "p ə s ˈ ɛ n t");
        assert_eq!(to_kokoro("DH AE1 T", true), "ð ˈ a t");
        assert_eq!(to_kokoro("N IY1 D IH0 D", true), "n ˈ i ː d ɪ d");
        assert_eq!(to_kokoro("K AA1 R", true), "k ˈ ɑ ː");
        assert_eq!(to_kokoro("B AA1 K S", true), "b ˈ ɒ k s");
        assert_eq!(to_kokoro("EH1 R IY0", true), "ˈ ɛ ɹ i", "r kept before a vowel");
    }

    #[test]
    fn the_file_parses_and_variants_and_comments_are_skipped() {
        let d = Cmu::parse("'bout B AW1 T\na EY1\na(2) AH0\naalborg AO1 L B AO0 R G # place, danish\nopened OW1 P AH0 N D\n");
        assert_eq!(d.get("a", false).as_deref(), Some("ˈ A"));
        assert_eq!(d.get("aalborg", false).as_deref(), Some("ˈ ɔ l b ɔ ɹ ɡ"));
        assert_eq!(d.get("opened", true).as_deref(), Some("ˈ Q p ᵊ n d"));
        assert_eq!(d.get("missing", false), None);
    }

    #[test]
    fn the_setting_or_the_default_place() {
        assert_eq!(path_from(Some("D:\\x\\cmudict.dict")), Some(PathBuf::from("D:\\x\\cmudict.dict")));
        assert_eq!(path_from(Some("  ")), path_from(None));
        assert!(cached(Path::new("Z:/no/such/cmudict.dict")).is_none(), "a missing file is simply not used");
    }

    /// Accuracy against Kokoro's lexicons (OMNEX_KOKORO_DIR and OMNEX_CMUDICT set; --ignored --nocapture).
    #[test]
    #[ignore]
    fn accuracy_against_kokoro() {
        let (Ok(k), Ok(c)) = (std::env::var("OMNEX_KOKORO_DIR"), std::env::var("OMNEX_CMUDICT")) else { return };
        let cmu = Cmu::parse(&std::fs::read_to_string(c).unwrap());
        for (file, british) in [("lexicon-us-en.txt", false), ("lexicon-gb-en.txt", true)] {
            let lex = super::super::lexfix::Lexicon::parse(&std::fs::read_to_string(Path::new(&k).join(file)).unwrap());
            let mut words: Vec<&str> = cmu.words.keys().map(|w| &**w).filter(|w| w.chars().all(|c| c.is_ascii_lowercase() || c == '\'') && lex.get(w).is_some()).collect();
            words.sort();
            let (mut n, mut exact, mut same) = (0usize, 0usize, 0f64);
            for w in words.iter().step_by(20) {
                let (a, b) = (cmu.get(w, british).unwrap(), lex.get(w).unwrap().to_string());
                n += 1;
                exact += (a == b) as usize;
                let (ta, tb): (Vec<&str>, Vec<&str>) = (a.split(' ').collect(), b.split(' ').collect());
                same += 1.0 - lev(&ta, &tb) as f64 / ta.len().max(tb.len()) as f64;
            }
            eprintln!("{file}: {n} words, {:.1}% exact, {:.1}% of phonemes the same", exact as f64 * 100.0 / n as f64, same * 100.0 / n as f64);
        }
    }

    fn lev(a: &[&str], b: &[&str]) -> usize {
        let mut prev: Vec<usize> = (0..=b.len()).collect();
        for i in 1..=a.len() {
            let mut cur = vec![i];
            for j in 1..=b.len() {
                cur.push((prev[j] + 1).min(cur[j - 1] + 1).min(prev[j - 1] + usize::from(a[i - 1] != b[j - 1])));
            }
            prev = cur;
        }
        prev[b.len()]
    }
}
