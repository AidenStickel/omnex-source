//! Words the Kokoro lexicon lacks. sherpa-onnx 2.x skips them, and the lexicons miss many plain forms:
//! "opened", "opens", "that's", "apps" (US and GB), "systems" (GB). This module:
//! - takes the word from the CMU pronouncing dictionary when the owner has it (cmudict.rs), else
//! - derives the phonemes of an inflected form from its base entry with standard English suffix rules
//!   (-s/-es: s, z or ɪz by the last sound; -ed: t, d or ɪd; -ing: ɪŋ; 's, 'll, 're, 've, 'd),
//! - for British voices takes a word the GB lexicon lacks from the US lexicon,
//! - joins two known halves of a compound ("websocket"), and spells acronyms as letters ("GPU" -> "G P U").
//!
//! Derived entries go to a small Omnex-made lexicon file (data folder, voice/kokoro-extra-us.txt or -gb.txt)
//! that is passed after the base lexicon (sherpa adds its entries; tested with 2.0.4). Only forms a reply
//! actually needs are written, so the file stays small and the voice starts as fast as before.
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

/// A lexicon: word (lowercase) -> phonemes, space separated ("ˈ O p ᵊ n").
#[derive(Default)]
pub struct Lexicon {
    words: HashMap<Box<str>, Box<str>>,
}

impl Lexicon {
    pub fn parse(text: &str) -> Lexicon {
        let mut words = HashMap::with_capacity(text.len() / 24);
        for line in text.lines() {
            if let Some((w, p)) = line.trim().split_once(char::is_whitespace) {
                let p = p.trim();
                if !w.is_empty() && !p.is_empty() {
                    words.entry(w.to_lowercase().into_boxed_str()).or_insert_with(|| p.into());
                }
            }
        }
        Lexicon { words }
    }
    pub fn get(&self, w: &str) -> Option<&str> {
        self.words.get(w).map(|p| &**p)
    }
}

static CACHE: Mutex<Vec<(PathBuf, Arc<Lexicon>)>> = Mutex::new(Vec::new());

/// A base lexicon, read once and kept (the GB file is about 190,000 words).
pub fn cached(path: &Path) -> Option<Arc<Lexicon>> {
    let mut c = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, l)) = c.iter().find(|(p, _)| p == path) {
        return Some(l.clone());
    }
    let l = Arc::new(Lexicon::parse(&std::fs::read_to_string(path).ok()?));
    c.push((path.to_path_buf(), l.clone()));
    Some(l)
}

/// Lets go of the base lexicons (with the warm voice).
pub fn release() {
    CACHE.lock().unwrap_or_else(|e| e.into_inner()).clear();
}

/// The Omnex-made extra lexicon: what's in it, and its file.
pub struct Extra {
    pub path: PathBuf,
    pub words: BTreeMap<String, String>,
}

impl Extra {
    pub fn open(path: PathBuf) -> Extra {
        let words = std::fs::read_to_string(&path).map(|t| Lexicon::parse(&t).words.into_iter().map(|(w, p)| (w.into_string(), p.into_string())).collect()).unwrap_or_default();
        Extra { path, words }
    }
    /// Adds new entries and appends them to the file. True when anything was added.
    pub fn add(&mut self, entries: &[(String, String)]) -> bool {
        use std::io::Write;
        let fresh: Vec<&(String, String)> = entries.iter().filter(|(w, _)| !self.words.contains_key(w)).collect();
        if fresh.is_empty() {
            return false;
        }
        if let Some(dir) = self.path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let mut body = String::new();
        for (w, p) in &fresh {
            body.push_str(&format!("{w} {p}\n"));
        }
        let wrote = std::fs::OpenOptions::new().create(true).append(true).open(&self.path).and_then(|mut f| f.write_all(body.as_bytes())).is_ok();
        for (w, p) in fresh {
            self.words.insert(w.clone(), p.clone());
        }
        wrote
    }
}

/// Where words are looked up: the voice's own lexicon, the US one for British voices, and the extra file.
pub struct Lookup<'a> {
    pub primary: &'a Lexicon,
    pub fallback: Option<&'a Lexicon>,
    pub extra: &'a BTreeMap<String, String>,
    pub british: bool,
    /// The CMU pronouncing dictionary, when its file is there: the first fallback.
    pub cmu: Option<&'a super::cmudict::Cmu>,
}

impl Lookup<'_> {
    fn known(&self, w: &str) -> bool {
        self.primary.get(w).is_some() || self.extra.contains_key(w)
    }
    /// A word's phonemes from the voice's own lexicon or the extra file (not the fallback).
    fn own(&self, w: &str) -> Option<String> {
        self.primary.get(w).map(str::to_string).or_else(|| self.extra.get(w).cloned())
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Suffix {
    S,
    Ed,
    Ing,
    Ll,
    Re,
    Ve,
    D,
}

const VOICELESS: [&str; 14] = ["p", "t", "k", "f", "θ", "s", "ʃ", "ʧ", "ʦ", "ʨ", "ç", "x", "χ", "T"];
const SIBILANT: [&str; 8] = ["s", "z", "ʃ", "ʒ", "ʧ", "ʤ", "ʦ", "ʣ"];
const VOWELS: [&str; 26] = ["A", "I", "O", "Q", "W", "Y", "ᵊ", "a", "e", "i", "o", "u", "ɑ", "ɐ", "ɒ", "æ", "ɔ", "ə", "ɚ", "ɛ", "ɜ", "ɪ", "ʊ", "ʌ", "ᵻ", "ɨ"];

/// The last sound of an entry, skipping stress and length marks.
pub fn last_sound(ph: &str) -> &str {
    ph.split_whitespace().rev().find(|t| !matches!(*t, "ˈ" | "ˌ" | "ː")).unwrap_or("")
}

/// The base entry plus a suffix, by the base's last sound. `r_ending`: the base word is spelled with a final
/// "r" (British "answer" + ing links with ɹ).
pub fn add_suffix(base: &str, s: Suffix, british: bool, r_ending: bool) -> String {
    let last = last_sound(base);
    let weak = if british { "ɪ" } else { "ᵻ" };
    let vowel = VOWELS.contains(&last);
    let tail = match s {
        Suffix::S if SIBILANT.contains(&last) => format!("{weak} z"),
        Suffix::S if VOICELESS.contains(&last) => "s".into(),
        Suffix::S => "z".into(),
        Suffix::Ed if matches!(last, "t" | "d" | "ɾ") => format!("{weak} d"),
        Suffix::Ed if VOICELESS.contains(&last) => "t".into(),
        Suffix::Ed => "d".into(),
        Suffix::Ing if british && r_ending && vowel => "ɹ ɪ ŋ".into(),
        Suffix::Ing => "ɪ ŋ".into(),
        Suffix::Ll if vowel => "l".into(),
        Suffix::Ll => "ᵊ l".into(),
        Suffix::Re if vowel => (if british { "ə" } else { "ɹ" }).into(),
        Suffix::Re => (if british { "ə" } else { "ə ɹ" }).into(),
        Suffix::Ve if vowel => "v".into(),
        Suffix::Ve => "ə v".into(),
        Suffix::D if vowel => "d".into(),
        Suffix::D => format!("{weak} d"),
    };
    format!("{base} {tail}")
}

fn doubled(b: &str) -> Option<&str> {
    let c: Vec<char> = b.chars().collect();
    let n = c.len();
    (n >= 3 && c[n - 1] == c[n - 2] && !"aeiouls".contains(c[n - 1])).then(|| &b[..b.len() - c[n - 1].len_utf8()])
}

/// Possible (base, suffix) pairs for a word, most likely first: "opened" -> ("opene", Ed), ("open", Ed)…
pub fn bases(w: &str) -> Vec<(String, Suffix)> {
    let mut v: Vec<(String, Suffix)> = Vec::new();
    let mut push = |b: &str, s: Suffix| {
        if b.len() >= 2 && !v.iter().any(|(x, y)| x == b && *y == s) {
            v.push((b.to_string(), s));
        }
    };
    for (end, s) in [("'s", Suffix::S), ("'ll", Suffix::Ll), ("'re", Suffix::Re), ("'ve", Suffix::Ve), ("'d", Suffix::D)] {
        if let Some(b) = w.strip_suffix(end).filter(|b| !b.is_empty()) {
            // One letter is enough here ("U's").
            return vec![(b.to_string(), s)];
        }
    }
    if let Some(b) = w.strip_suffix("ies") {
        push(&format!("{b}y"), Suffix::S);
    }
    if let Some(b) = w.strip_suffix("es") {
        push(&w[..w.len() - 1], Suffix::S);
        push(b, Suffix::S);
    } else if let Some(b) = w.strip_suffix('s').filter(|_| !w.ends_with("ss")) {
        push(b, Suffix::S);
    }
    if let Some(b) = w.strip_suffix("ied") {
        push(&format!("{b}y"), Suffix::Ed);
    }
    if let Some(b) = w.strip_suffix("ed") {
        push(&w[..w.len() - 1], Suffix::Ed);
        push(b, Suffix::Ed);
        if let Some(d) = doubled(b) {
            push(d, Suffix::Ed);
        }
    }
    if let Some(b) = w.strip_suffix("ing") {
        push(b, Suffix::Ing);
        push(&format!("{b}e"), Suffix::Ing);
        if let Some(d) = doubled(b) {
            push(d, Suffix::Ing);
        }
    }
    v
}

/// Phonemes for an inflected word from a base in `lex` (None when no base fits).
fn derive_in(w: &str, get: &dyn Fn(&str) -> Option<String>, british: bool) -> Option<String> {
    bases(w).into_iter().find_map(|(b, s)| get(&b).map(|p| add_suffix(&p, s, british, b.ends_with('r'))))
}

/// Built-in entries for names the lexicons don't have.
fn builtin(w: &str, british: bool) -> Option<&'static str> {
    match (w, british) {
        ("omnex", false) => Some("ˈ ɑ m n ɛ k s"),
        ("omnex", true) => Some("ˈ ɒ m n ɛ k s"),
        _ => None,
    }
}

/// Always spelled out, even when the lexicon has a word by the same letters ("OS" is not "oss").
const LETTERS_ALWAYS: [&str; 6] = ["OS", "ID", "IDs", "UI", "UX", "TV"];

fn letters(w: &str) -> String {
    let (core, plural) = match w.strip_suffix('s') {
        Some(c) if c.len() >= 2 && c.chars().all(|ch| ch.is_ascii_uppercase()) => (c, true),
        _ => (w, false),
    };
    let mut s = core.chars().map(|c| c.to_ascii_uppercase().to_string()).collect::<Vec<_>>().join(" ");
    if plural {
        s.push_str("'s");
    }
    s
}

fn is_acronym(w: &str) -> bool {
    let core = w.strip_suffix('s').filter(|c| c.len() >= 2 && c.chars().all(|ch| ch.is_ascii_uppercase())).unwrap_or(w);
    (2..=6).contains(&core.len()) && core.chars().all(|c| c.is_ascii_uppercase())
}

/// What to do with one word: keep it, say other words, or add an entry.
#[derive(Debug, PartialEq)]
enum Fix {
    Keep,
    Say(String),
    Entry(String),
}

fn fix_word(core: &str, lk: &Lookup, depth: u8) -> Fix {
    let lower = core.to_lowercase();
    if LETTERS_ALWAYS.contains(&core) {
        return Fix::Say(letters(core));
    }
    if lk.known(&lower) {
        return Fix::Keep;
    }
    if is_acronym(core) {
        return Fix::Say(letters(core));
    }
    if !lower.chars().all(|c| c.is_ascii_lowercase() || c == '\'') {
        return Fix::Keep;
    }
    if let Some(p) = builtin(&lower, lk.british) {
        return Fix::Entry(p.into());
    }
    if let Some(p) = lk.cmu.and_then(|c| c.get(&lower, lk.british)) {
        return Fix::Entry(p);
    }
    if let Some(p) = derive_in(&lower, &|b| lk.own(b), lk.british) {
        return Fix::Entry(p);
    }
    if let Some(fb) = lk.fallback {
        if let Some(p) = fb.get(&lower) {
            return Fix::Entry(p.to_string());
        }
        if let Some(p) = derive_in(&lower, &|b| fb.get(b).map(str::to_string), false) {
            return Fix::Entry(p);
        }
    }
    // "SignalRgb" -> "Signal Rgb", each part fixed on its own.
    if depth == 0 {
        let chars: Vec<char> = core.chars().collect();
        if let Some(i) = (1..chars.len()).find(|&i| chars[i - 1].is_ascii_lowercase() && chars[i].is_ascii_uppercase()) {
            let (a, b): (String, String) = (chars[..i].iter().collect(), chars[i..].iter().collect());
            return Fix::Say(format!("{} {}", say(&a, lk, 1), say(&b, lk, 1)));
        }
    }
    // Two known halves: "websocket" -> web + socket (the second half's stress made secondary).
    let n = lower.len();
    if n >= 6 && !lower.contains('\'') {
        let whole = |w: &str| lk.own(w).or_else(|| lk.fallback.and_then(|f| f.get(w)).map(str::to_string));
        for i in (3..=n - 3).rev() {
            if let (Some(a), Some(b)) = (whole(&lower[..i]), whole(&lower[i..]).or_else(|| derive_in(&lower[i..], &|x| lk.own(x), lk.british))) {
                return Fix::Entry(format!("{a} {}", b.replace('ˈ', "ˌ")));
            }
        }
    }
    // No vowels ("rgb", "vk"): letters.
    if (2..=5).contains(&n) && !lower.chars().any(|c| "aeiouy".contains(c)) {
        return Fix::Say(letters(&lower));
    }
    Fix::Keep
}

/// The word as it should be written for sherpa (entries are collected by the caller).
fn say(core: &str, lk: &Lookup, depth: u8) -> String {
    match fix_word(core, lk, depth) {
        Fix::Say(s) => s,
        _ => core.to_string(),
    }
}

/// Fixes a normalized text: returns what to send to sherpa and the new entries the extra lexicon needs.
pub fn fix_text(text: &str, lk: &Lookup) -> (String, Vec<(String, String)>) {
    let mut entries: Vec<(String, String)> = Vec::new();
    let mut out: Vec<String> = Vec::new();
    for token in text.split_whitespace() {
        let edge = |c: char| matches!(c, ',' | '.' | '!' | '?' | ';' | ':');
        let start = token.len() - token.trim_start_matches(edge).len();
        let core = token.trim_matches(edge);
        let (lead, tail) = (&token[..start], &token[start + core.len()..]);
        if core.is_empty() || !core.chars().any(char::is_alphabetic) {
            out.push(token.to_string());
            continue;
        }
        // Hyphenated words the lexicon lacks are read part by part.
        let parts: Vec<&str> = if core.contains('-') && !lk.known(&core.to_lowercase()) { core.split('-').filter(|p| !p.is_empty()).collect() } else { vec![core] };
        let mut said = Vec::new();
        for p in parts {
            match fix_word(p, lk, 0) {
                Fix::Keep => said.push(p.to_string()),
                Fix::Say(s) => {
                    // Letters and split words may need entries too ("U's").
                    for w in s.split_whitespace() {
                        if let Fix::Entry(ph) = fix_word(w, lk, 1) {
                            entries.push((w.to_lowercase(), ph));
                        }
                    }
                    said.push(s);
                }
                Fix::Entry(ph) => {
                    entries.push((p.to_lowercase(), ph));
                    said.push(p.to_string());
                }
            }
        }
        out.push(format!("{lead}{}{tail}", said.join(" ")));
    }
    entries.sort();
    entries.dedup_by(|a, b| a.0 == b.0);
    (out.join(" "), entries)
}

/// Words that come up in Argus's replies, made once when the extra file is first created (so the first replies
/// don't wait for the voice to reload).
pub const SEED: &str = "Opened opens opening closed closes closing that's it's what's here's there's who's where's today's \
    systems apps files folders windows tabs settings started starts stopped stops played plays playing paused \
    turned turns turning switched switches showed shows showing searched searches searching found finished \
    finishes finishing loaded loads loading saved saves saving deleted moved copied changed changes updated \
    updates updating installed installs installing downloaded downloads downloading checked checks checking \
    asked asks asking answered answers answering listened listening heard thinking thanks gigabytes megabytes \
    kilobytes terabytes degrees percent minutes seconds hours days messages notes reminders timers alarms \
    lights songs devices cameras monitors screens gestures commands voices models replies results errors \
    you'll I'll we'll that'll you're we're they're you've we've I've I'd you'd camera's Argus's Omnex Omnex's";

#[cfg(test)]
mod tests {
    use super::*;

    const US: &str = "open ˈ O p ᵊ n\nthat ð æ t\nsystem s ˈ ɪ s t ə m\nbox b ˈ ɑ k s\nlike l ˈ I k\nstop s t ˈ ɑ p\nwant w ˈ ɑ n t\nneed n ˈ i d\ntry t ɹ ˈ I\nrun ɹ ˈ ʌ n\nmake m ˈ A k\napp ˈ æ p\nweb w ˈ ɛ b\nsocket s ˈ ɑ k ə t\ng ʤ ˈ i\np p ˈ i\nu j ˈ u\nc s ˈ i\no ˈ O\ns ˈ ɛ s\nr ˈ ɑ ɹ\nb b ˈ i\nsignal s ˈ ɪ ɡ n ə l\nfile f ˈ I l\nit ˈ ɪ t\nthe ð ə\nos ˈ ɑ s\nram ɹ ˈ æ m\n";
    const GB: &str = "open ˈ Q p ᵊ n\nthat ð a t\nsystem s ˈ ɪ s t ɪ m\nanswer ˈ ɑː n s ə\n";

    fn lk<'a>(p: &'a Lexicon, f: Option<&'a Lexicon>, e: &'a BTreeMap<String, String>, british: bool) -> Lookup<'a> {
        Lookup { primary: p, fallback: f, extra: e, british, cmu: None }
    }

    #[test]
    fn suffixes_follow_the_last_sound() {
        assert_eq!(add_suffix("ˈ O p ᵊ n", Suffix::Ed, false, false), "ˈ O p ᵊ n d");
        assert_eq!(add_suffix("l ˈ I k", Suffix::Ed, false, false), "l ˈ I k t");
        assert_eq!(add_suffix("w ˈ ɑ n t", Suffix::Ed, false, false), "w ˈ ɑ n t ᵻ d");
        assert_eq!(add_suffix("w ˈ ɒ n t", Suffix::Ed, true, false), "w ˈ ɒ n t ɪ d");
        assert_eq!(add_suffix("ˈ O p ᵊ n", Suffix::S, false, false), "ˈ O p ᵊ n z");
        assert_eq!(add_suffix("ˈ æ p", Suffix::S, false, false), "ˈ æ p s");
        assert_eq!(add_suffix("b ˈ ɑ k s", Suffix::S, false, false), "b ˈ ɑ k s ᵻ z");
        assert_eq!(add_suffix("ð æ t", Suffix::S, false, false), "ð æ t s");
        assert_eq!(add_suffix("ˈ O p ᵊ n", Suffix::Ing, false, false), "ˈ O p ᵊ n ɪ ŋ");
        assert_eq!(add_suffix("ˈ ɑː n s ə", Suffix::Ing, true, true), "ˈ ɑː n s ə ɹ ɪ ŋ");
        assert_eq!(add_suffix("ð æ t", Suffix::Ll, false, false), "ð æ t ᵊ l");
        assert_eq!(add_suffix("j ˈ u", Suffix::Re, false, false), "j ˈ u ɹ");
        assert_eq!(last_sound("n ˈ i ː"), "i");
    }

    #[test]
    fn bases_cover_the_common_spellings() {
        let has = |w: &str, b: &str, s: Suffix| bases(w).iter().any(|(x, y)| x == b && *y == s);
        assert!(has("opened", "open", Suffix::Ed));
        assert!(has("liked", "like", Suffix::Ed));
        assert!(has("stopped", "stop", Suffix::Ed));
        assert!(has("tried", "try", Suffix::Ed));
        assert!(has("boxes", "box", Suffix::S));
        assert!(has("tries", "try", Suffix::S));
        assert!(has("opens", "open", Suffix::S));
        assert!(has("running", "run", Suffix::Ing));
        assert!(has("making", "make", Suffix::Ing));
        assert!(has("that's", "that", Suffix::S));
        assert!(!has("class", "clas", Suffix::S));
    }

    #[test]
    fn missing_words_get_entries_and_acronyms_letters() {
        let us = Lexicon::parse(US);
        let e = BTreeMap::new();
        let (text, entries) = fix_text("Opened the file. That's it, systems ready: GPU apps.", &lk(&us, None, &e, false));
        assert_eq!(text, "Opened the file. That's it, systems ready: G P U apps.");
        let map: HashMap<_, _> = entries.into_iter().collect();
        assert_eq!(map["opened"], "ˈ O p ᵊ n d");
        assert_eq!(map["that's"], "ð æ t s");
        assert_eq!(map["systems"], "s ˈ ɪ s t ə m z");
        assert_eq!(map["apps"], "ˈ æ p s");
        assert_eq!(map.len(), 4, "{map:?}");
    }

    #[test]
    fn plural_acronyms_camel_case_and_compounds() {
        let us = Lexicon::parse(US);
        let e = BTreeMap::new();
        let l = lk(&us, None, &e, false);
        let (text, entries) = fix_text("Two GPUs, the OS and RAM. SignalRgb on a websocket; Omnex!", &l);
        assert_eq!(text, "Two G P U's, the O S and RAM. Signal R G B on a websocket; Omnex!");
        let map: HashMap<_, _> = entries.into_iter().collect();
        assert_eq!(map["u's"], "j ˈ u z");
        assert_eq!(map["websocket"], "w ˈ ɛ b s ˌ ɑ k ə t");
        assert_eq!(map["omnex"], "ˈ ɑ m n ɛ k s");
    }

    #[test]
    fn british_voices_use_gb_first_then_us() {
        let (us, gb) = (Lexicon::parse(US), Lexicon::parse(GB));
        let e = BTreeMap::new();
        let (_, entries) = fix_text("Opened systems; apps", &lk(&gb, Some(&us), &e, true));
        let map: HashMap<_, _> = entries.into_iter().collect();
        assert_eq!(map["opened"], "ˈ Q p ᵊ n d", "British base");
        assert_eq!(map["systems"], "s ˈ ɪ s t ɪ m z", "British base, British suffix");
        assert_eq!(map["apps"], "ˈ æ p s", "from the US lexicon");
    }

    #[test]
    fn the_cmu_dictionary_comes_before_the_suffix_rules() {
        let us = Lexicon::parse(US);
        let e = BTreeMap::new();
        let cmu = super::super::cmudict::Cmu::parse("opened OW1 P AH0 N D\nwebsocket W EH1 B S AA2 K AH0 T\n");
        let l = Lookup { primary: &us, fallback: None, extra: &e, british: false, cmu: Some(&cmu) };
        let (_, entries) = fix_text("Opened opens websocket", &l);
        let map: HashMap<_, _> = entries.into_iter().collect();
        assert_eq!(map["opened"], "ˈ O p ə n d", "from cmudict");
        assert_eq!(map["opens"], "ˈ O p ᵊ n z", "not in cmudict: the suffix rules");
        assert_eq!(map["websocket"], "w ˈ ɛ b s ˌ ɑ k ə t");
    }

    #[test]
    fn known_words_and_extra_entries_are_left_alone() {
        let us = Lexicon::parse(US);
        let mut e = BTreeMap::new();
        e.insert("opened".to_string(), "x".to_string());
        let (text, entries) = fix_text("Opened the file, 42 it", &lk(&us, None, &e, false));
        assert_eq!(text, "Opened the file, 42 it");
        assert!(entries.is_empty());
    }

    #[test]
    fn the_extra_file_grows_only_with_new_words() {
        let dir = std::env::temp_dir().join(format!("omnex-lexfix-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.join("kokoro-extra-us.txt");
        let mut x = Extra::open(path.clone());
        assert!(x.add(&[("opened".into(), "ˈ O p ᵊ n d".into())]));
        assert!(!x.add(&[("opened".into(), "ˈ O p ᵊ n d".into())]));
        let again = Extra::open(path.clone());
        assert_eq!(again.words.get("opened").map(String::as_str), Some("ˈ O p ᵊ n d"));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "opened ˈ O p ᵊ n d\n");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
