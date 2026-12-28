//! Text the quick voice (Kokoro) can read. sherpa-onnx 2.x has no espeak: every word missing from the
//! lexicon is skipped ("OOV word skipped"), so a reply like "That's 90% done (7 GB)" lost half its words.
//! Numbers, units, symbols, quotes, brackets, paths and file names become plain words here first.
//! Deterministic, no AI. Ideas from the voice lab's textprep.js (Orpheus), rewritten for Rust's regex (no
//! look-arounds) and for Kokoro's lexicon (it splits only on spaces and . , ! ? ; :).
use regex::{Captures, Regex};
use std::sync::LazyLock;

const ONES: [&str; 20] = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS: [&str; 10] = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const MONTHS: [&str; 12] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/// 1234 -> "one thousand two hundred thirty four". Past the trillions it reads the digits.
pub fn num_words(n: u64) -> String {
    let join = |head: String, word: &str, rest: u64| if rest == 0 { format!("{head} {word}") } else { format!("{head} {word} {}", num_words(rest)) };
    match n {
        0..=19 => ONES[n as usize].to_string(),
        20..=99 => {
            let t = TENS[(n / 10) as usize];
            if n.is_multiple_of(10) { t.to_string() } else { format!("{t} {}", ONES[(n % 10) as usize]) }
        }
        100..=999 => join(ONES[(n / 100) as usize].to_string(), "hundred", n % 100),
        1_000..=999_999 => join(num_words(n / 1_000), "thousand", n % 1_000),
        1_000_000..=999_999_999 => join(num_words(n / 1_000_000), "million", n % 1_000_000),
        1_000_000_000..=999_999_999_999 => join(num_words(n / 1_000_000_000), "billion", n % 1_000_000_000),
        1_000_000_000_000..=999_999_999_999_999 => join(num_words(n / 1_000_000_000_000), "trillion", n % 1_000_000_000_000),
        _ => digits(&n.to_string()),
    }
}

/// "007" -> "zero zero seven".
pub fn digits(s: &str) -> String {
    s.chars().filter_map(|c| c.to_digit(10)).map(|d| ONES[d as usize]).collect::<Vec<_>>().join(" ")
}

/// Years read in pairs: 2026 -> "twenty twenty six", 1900 -> "nineteen hundred", 1905 -> "nineteen oh five" (2001-2009 stay "two thousand five").
fn pair_words(n: u64) -> String {
    let (hi, lo) = (n / 100, n % 100);
    if lo == 0 {
        format!("{} hundred", num_words(hi))
    } else if lo < 10 {
        format!("{} oh {}", num_words(hi), ONES[lo as usize])
    } else {
        format!("{} {}", num_words(hi), num_words(lo))
    }
}

/// An integer as said in a sentence; `before` is the text just before it (years after "in", "since"…).
fn int_words(s: &str, before: &str) -> String {
    let plain: String = s.chars().filter(|c| *c != ',').collect();
    if plain.len() > 1 && plain.starts_with('0') {
        return digits(&plain);
    }
    let Ok(n) = plain.parse::<u64>() else { return digits(&plain) };
    let b = before.trim_end().to_lowercase();
    let year_word = ["in", "since", "from", "until", "of", "year", "by"].iter().any(|w| b.ends_with(w));
    if plain.len() == 4 && !s.contains(',') && (year_word || (1100..=2099).contains(&n)) && n % 1000 >= 10 {
        return pair_words(n);
    }
    num_words(n)
}

/// 1 -> "first", 22 -> "twenty second", 40 -> "fortieth".
pub fn ordinal(n: u64) -> String {
    let w = num_words(n);
    let (head, last) = match w.rsplit_once(' ') {
        Some((h, l)) => (format!("{h} "), l.to_string()),
        None => (String::new(), w.clone()),
    };
    let o = match last.as_str() {
        "one" => "first".to_string(),
        "two" => "second".into(),
        "three" => "third".into(),
        "five" => "fifth".into(),
        "eight" => "eighth".into(),
        "nine" => "ninth".into(),
        "twelve" => "twelfth".into(),
        l if l.ends_with('y') => format!("{}ieth", &l[..l.len() - 1]),
        l => format!("{l}th"),
    };
    format!("{head}{o}")
}

fn time_words(h: &str, m: &str) -> String {
    let hh = num_words(h.parse().unwrap_or(0));
    match m.parse::<u64>().unwrap_or(0) {
        0 => format!("{hh} o'clock"),
        mm @ 1..=9 => format!("{hh} oh {}", ONES[mm as usize]),
        mm => format!("{hh} {}", num_words(mm)),
    }
}

/// "5.1" -> "five point one"; versions ("v5.12.0") -> "five point twelve point oh".
fn version_words(parts: &[&str]) -> String {
    parts.iter().map(|p| if *p == "0" { "oh".to_string() } else { int_words(p, "") }).collect::<Vec<_>>().join(" point ")
}

fn unit_word(u: &str, one: bool) -> &'static str {
    let (many, single) = match u.to_lowercase().as_str() {
        "gb" | "gib" => ("gigabytes", "gigabyte"),
        "mb" | "mib" => ("megabytes", "megabyte"),
        "kb" | "kib" => ("kilobytes", "kilobyte"),
        "tb" | "tib" => ("terabytes", "terabyte"),
        "ghz" => ("gigahertz", "gigahertz"),
        "mhz" => ("megahertz", "megahertz"),
        "hz" => ("hertz", "hertz"),
        "ms" => ("milliseconds", "millisecond"),
        "fps" => ("frames per second", "frame per second"),
        "km" => ("kilometers", "kilometer"),
        "kg" => ("kilograms", "kilogram"),
        "mph" => ("miles per hour", "mile per hour"),
        "kph" | "km/h" => ("kilometers per hour", "kilometer per hour"),
        "tok/s" => ("tokens per second", "token per second"),
        _ => ("", ""),
    };
    if one { single } else { many }
}

/// What a file's extension sounds like ("" = leave the extension out: "notepad.exe" is just "notepad").
fn extension_words(ext: &str) -> &'static str {
    match ext.to_lowercase().as_str() {
        "exe" => "",
        "txt" => "text",
        "json" => "jason",
        "md" => "M D",
        "pdf" => "P D F",
        "png" => "P N G",
        "jpg" | "jpeg" => "J peg",
        "gif" => "gif",
        "wav" => "wave",
        "mp3" => "M P three",
        "mp4" => "M P four",
        "zip" => "zip",
        "dll" => "D L L",
        "csv" => "C S V",
        "html" => "H T M L",
        "css" => "C S S",
        "js" => "J S",
        "ts" => "T S",
        "tsx" => "T S X",
        "rs" => "R S",
        "py" => "P Y",
        "toml" => "toml",
        "yaml" | "yml" => "yammel",
        "log" => "log",
        "onnx" => "onyx",
        "gguf" => "G G U F",
        "apk" => "A P K",
        "msi" => "M S I",
        "db" => "D B",
        _ => "?",
    }
}

macro_rules! re {
    ($name:ident, $pat:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($pat).expect("valid regex"));
    };
}

re!(CODE_BLOCK, r"(?s)```.*?```");
re!(DASH_RUN, r"-{2,}");
re!(EN_DASH_RANGE, r"(\d)\s*\u{2013}\s*(\d)");
re!(MD_LINK, r"!?\[([^\]]*)\]\([^)]*\)");
re!(URL, r"(?i)\bhttps?://(?:www\.)?([^\s/?#]+)\S*");
re!(WIN_PATH, r"\b([A-Za-z]):\\((?:[^\\\s]+(?: [^\\\s]+)*\\)*)([^\\\s]*)");
re!(BACKSLASH_PATH, r"\S*\\(\S+)");
re!(UNIX_PATH, r"(?:^|\s)~?((?:/[\w.\-]+){2,})");
re!(FILE_NAME, r"\b([\w\-]+)\.([A-Za-z][A-Za-z0-9]{1,4})\b");
re!(ISO_DATE, r"\b(\d{4})-(\d{2})-(\d{2})\b");
re!(TIME_AMPM, r"(?i)\b(\d{1,2}):(\d{2})\s*([ap])(?:\.m\.|m\b)");
re!(TIME, r"\b(\d{1,2}):(\d{2})\b");
re!(HOUR_AMPM, r"(?i)\b(\d{1,2})\s*([ap])(?:\.m\.|m\b)");
re!(MONEY, r"([$£€])(\d[\d,]*)(?:\.(\d{2}))?");
re!(TEMP, r"(\d)\s*°\s*([CF])\b");
re!(DEGREES, r"(\d)\s*°");
re!(PERCENT, r"(\d)\s*%");
re!(UNIT, r"(?i)\b(\d[\d,]*(?:\.\d+)?)\s*(GiB|MiB|KiB|TiB|GB|MB|KB|TB|GHz|MHz|Hz|ms|fps|km/h|tok/s|km|kg|mph|kph)\b");
re!(TIMES_X, r"\b(\d+)x\b");
re!(VERSION_V, r"\b[vV](\d+(?:\.\d+)+)\b");
re!(VERSION_3, r"\b(\d+)\.(\d+)\.(\d+)\b");
re!(DECIMAL, r"\b(\d+)\.(\d+)\b");
re!(ORDINAL, r"(?i)\b(\d+)(st|nd|rd|th)\b");
re!(RANGE, r"\b(\d+)\s*[-–]\s*(\d+)\b");
re!(NEGATIVE, r"(^|[\s(])-(\d)");
re!(LETTER_DIGIT, r"([A-Za-z])(\d)");
re!(DIGIT_LETTER, r"(\d)([A-Za-z])");
re!(INTEGER, r"\b\d{1,3}(?:,\d{3})+\b|\b\d+\b");
re!(NUMBER_SIGN, r"#\s?(\d)");
re!(PLUS, r"(\w)\s*\+\s*(\w)");
re!(SLASH_WORDS, r"([A-Za-z])\s*/\s*([A-Za-z])");
re!(SLASH, r"(\w)\s*/\s*(\w)");
re!(AT, r"(\w)@(\w)");
re!(STRAY_APOSTROPHE, r"(^|[^A-Za-z])'+|'+([^A-Za-z]|$)");
re!(SYMBOLS, r#"[()\[\]{}<>*_#|~^\\`"=@/+%°]"#);
re!(SPACE_BEFORE_PUNCT, r"\s+([,.!?;:])");
re!(REPEATED_PUNCT, r"([,;:])(?:\s*[,;:])+");
re!(COMMA_BEFORE_STOP, r"[,;:]\s*([.!?])");
re!(DOTS, r"\.{2,}");

const ABBREVIATIONS: [(&str, &str); 10] = [
    ("e.g.", "for example"),
    ("i.e.", "that is"),
    ("etc.", "et cetera"),
    ("vs.", "versus"),
    (" vs ", " versus "),
    ("Dr. ", "Doctor "),
    ("Mr. ", "Mister "),
    ("Mrs. ", "Missus "),
    ("approx. ", "about "),
    ("w/ ", "with "),
];

fn sub(re: &Regex, s: &str, f: impl Fn(&Captures) -> String) -> String {
    re.replace_all(s, |c: &Captures| f(c)).into_owned()
}

/// The whole pass: plain words the lexicon can hold, single spaces, sentence punctuation kept.
pub fn for_kokoro(text: &str) -> String {
    // Typography first: curly quotes, dashes, ellipses, emoji.
    let mut t: String = text
        .chars()
        .map(|c| match c {
            '\u{2018}' | '\u{2019}' | '\u{02BC}' | '\u{2032}' => '\'',
            '\u{201C}' | '\u{201D}' | '\u{00AB}' | '\u{00BB}' => '"',
            '\u{00A0}' | '\u{2009}' | '\u{202F}' => ' ',
            c if c.is_control() => ' ',
            c => c,
        })
        .filter(|c| !matches!(*c as u32, 0x1F000..=0x1FAFF | 0x2600..=0x27BF | 0xFE0F | 0x200D))
        .collect();
    t = EN_DASH_RANGE.replace_all(&t, "$1-$2").into_owned();
    t = DASH_RUN.replace_all(&t, ", ").into_owned();
    t = t.replace('\u{2026}', ".").replace(['\u{2013}', '\u{2014}'], ", ").replace('\u{2192}', " to ").replace('\u{00D7}', " times ").replace('\u{2248}', " about ");
    // Markdown and links.
    t = CODE_BLOCK.replace_all(&t, " ").into_owned();
    t = sub(&MD_LINK, &t, |c| c[1].to_string());
    t = sub(&URL, &t, |c| c[1].replace('.', " dot "));
    // Paths read as their last part: "C:\Program Files\Git\usr\bin\grep.exe" -> "grep".
    t = sub(&WIN_PATH, &t, |c| if c[3].is_empty() && c[2].is_empty() { format!("the {} drive", c[1].to_uppercase()) } else if c[3].is_empty() { c[2].trim_end_matches('\\').rsplit('\\').next().unwrap_or("").to_string() } else { c[3].to_string() });
    t = sub(&BACKSLASH_PATH, &t, |c| c[1].to_string());
    t = sub(&UNIX_PATH, &t, |c| format!(" {}", c[1].rsplit('/').next().unwrap_or("")));
    for (a, b) in ABBREVIATIONS {
        t = t.replace(a, b);
    }
    // File names: "notepad.exe" -> "notepad", "notes.pdf" -> "notes dot P D F". Anything else (a sentence end
    // without a space, "5.1") stays.
    t = sub(&FILE_NAME, &t, |c| match extension_words(&c[2]) {
        "?" => c[0].to_string(),
        "" => c[1].to_string(),
        e => format!("{} dot {e}", &c[1]),
    });
    // Numbers in their spoken forms, most specific first.
    t = sub(&ISO_DATE, &t, |c| {
        let m: usize = c[2].parse().unwrap_or(0);
        match (m, c[3].parse::<u64>().unwrap_or(0)) {
            (1..=12, d @ 1..=31) => format!("{} {}, {}", MONTHS[m - 1], ordinal(d), int_words(&c[1], "in")),
            _ => c[0].replace('-', " "),
        }
    });
    t = sub(&TIME_AMPM, &t, |c| format!("{} {} M", time_words(&c[1], &c[2]), c[3].to_uppercase()));
    t = sub(&TIME, &t, |c| time_words(&c[1], &c[2]));
    t = sub(&HOUR_AMPM, &t, |c| format!("{} {} M", num_words(c[1].parse().unwrap_or(0)), c[2].to_uppercase()));
    t = sub(&MONEY, &t, |c| {
        let whole = c[2].replace(',', "");
        let one = whole == "1";
        let (many, single, cents) = match &c[1] {
            "£" => ("pounds", "pound", "pence"),
            "€" => ("euros", "euro", "cents"),
            _ => ("dollars", "dollar", "cents"),
        };
        let mut s = format!("{} {}", int_words(&whole, ""), if one { single } else { many });
        if let Some(cc) = c.get(3).map(|m| m.as_str().parse::<u64>().unwrap_or(0)).filter(|n| *n > 0) {
            s.push_str(&format!(" and {} {cents}", num_words(cc)));
        }
        s
    });
    t = sub(&TEMP, &t, |c| format!("{} degrees {}", &c[1], if &c[2] == "C" { "Celsius" } else { "Fahrenheit" }));
    t = sub(&DEGREES, &t, |c| format!("{} degrees", &c[1]));
    t = sub(&PERCENT, &t, |c| format!("{} percent", &c[1]));
    t = sub(&UNIT, &t, |c| format!("{} {}", &c[1], unit_word(&c[2], &c[1] == "1")));
    t = sub(&TIMES_X, &t, |c| format!("{} times", &c[1]));
    t = sub(&VERSION_V, &t, |c| version_words(&c[1].split('.').collect::<Vec<_>>()));
    t = sub(&VERSION_3, &t, |c| version_words(&[&c[1], &c[2], &c[3]]));
    t = sub(&DECIMAL, &t, |c| format!("{} point {}", int_words(&c[1], ""), digits(&c[2])));
    t = sub(&ORDINAL, &t, |c| ordinal(c[1].parse().unwrap_or(0)));
    t = sub(&RANGE, &t, |c| format!("{} to {}", &c[1], &c[2]));
    t = sub(&NEGATIVE, &t, |c| format!("{}minus {}", &c[1], &c[2]));
    t = sub(&NUMBER_SIGN, &t, |c| format!("number {}", &c[1]));
    // "x64" -> "x 64", "3D" -> "3 D", "mp3" -> "mp 3" (twice: "a1b2").
    for _ in 0..2 {
        t = sub(&LETTER_DIGIT, &t, |c| format!("{} {}", &c[1], &c[2]));
        t = sub(&DIGIT_LETTER, &t, |c| format!("{} {}", &c[1], &c[2]));
    }
    let snapshot = t.clone();
    t = INTEGER
        .replace_all(&snapshot, |c: &Captures| {
            let m = c.get(0).expect("whole match");
            let from = snapshot[..m.start()].char_indices().rev().nth(11).map(|(i, _)| i).unwrap_or(0);
            int_words(m.as_str(), &snapshot[from..m.start()])
        })
        .into_owned();
    // Symbols in words, then whatever is left out.
    t = t.replace('&', " and ");
    t = sub(&PLUS, &t, |c| format!("{} plus {}", &c[1], &c[2]));
    t = sub(&SLASH_WORDS, &t, |c| format!("{} or {}", &c[1], &c[2]));
    t = sub(&SLASH, &t, |c| format!("{} slash {}", &c[1], &c[2]));
    t = sub(&AT, &t, |c| format!("{} at {}", &c[1], &c[2]));
    t = t.replace(" = ", " equals ").replace(" % ", " percent ");
    t = SYMBOLS.replace_all(&t, " ").into_owned();
    t = sub(&STRAY_APOSTROPHE, &t, |c| format!("{} {}", c.get(1).map_or("", |m| m.as_str()), c.get(2).map_or("", |m| m.as_str())));
    t = DOTS.replace_all(&t, ".").into_owned();
    // Tidy spacing and punctuation runs.
    t = t.split_whitespace().collect::<Vec<_>>().join(" ");
    t = SPACE_BEFORE_PUNCT.replace_all(&t, "$1").into_owned();
    t = REPEATED_PUNCT.replace_all(&t, "$1").into_owned();
    t = COMMA_BEFORE_STOP.replace_all(&t, "$1").into_owned();
    t.trim_matches(|c: char| c.is_whitespace() || matches!(c, ',' | ';' | ':')).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_read_as_words() {
        assert_eq!(num_words(0), "zero");
        assert_eq!(num_words(47), "forty seven");
        assert_eq!(num_words(1234), "one thousand two hundred thirty four");
        assert_eq!(num_words(2_000_000), "two million");
        assert_eq!(ordinal(1), "first");
        assert_eq!(ordinal(22), "twenty second");
        assert_eq!(ordinal(40), "fortieth");
        assert_eq!(int_words("2026", ""), "twenty twenty six");
        assert_eq!(int_words("2005", ""), "two thousand five");
        assert_eq!(int_words("1995", ""), "nineteen ninety five");
        assert_eq!(int_words("1900", ""), "nineteen hundred");
        assert_eq!(int_words("8443", ""), "eight thousand four hundred forty three");
        assert_eq!(int_words("007", ""), "zero zero seven");
        assert_eq!(int_words("12,500", ""), "twelve thousand five hundred");
    }

    #[test]
    fn the_owners_sample_has_only_plain_words() {
        assert_eq!(for_kokoro("Opened the file. That's 90% done (7 GB), systems ready."), "Opened the file. That's ninety percent done seven gigabytes, systems ready.");
    }

    #[test]
    fn pc_status_reads_cleanly() {
        let s = for_kokoro("PC: CPU 39%; graphics card 47%, 5.1 of 8 GB; RAM 31 of 63.9 GB.");
        assert_eq!(s, "PC: CPU thirty nine percent; graphics card forty seven percent, five point one of eight gigabytes; RAM thirty one of sixty three point nine gigabytes.");
        assert_eq!(for_kokoro("1 GB left"), "one gigabyte left");
    }

    #[test]
    fn quotes_brackets_and_curly_apostrophes() {
        assert_eq!(for_kokoro("Say \u{201C}turn on the lights\u{201D} (or \u{2018}stop\u{2019})."), "Say turn on the lights or stop.");
        assert_eq!(for_kokoro("It\u{2019}s ready \u{2014} isn\u{2019}t it?"), "It's ready, isn't it?");
        assert_eq!(for_kokoro("the users' files"), "the users files");
    }

    #[test]
    fn paths_and_programs_read_as_names() {
        assert_eq!(for_kokoro("grep (C:\\Program Files\\Git\\usr\\bin\\grep.exe) is open"), "grep grep is open");
        assert_eq!(for_kokoro("Opened notepad.exe."), "Opened notepad.");
        assert_eq!(for_kokoro("Saved to G:\\OmnexWork\\tools\\whisper"), "Saved to whisper");
        assert_eq!(for_kokoro("Look in C:\\ now"), "Look in the C drive now");
        assert_eq!(for_kokoro("see /usr/local/bin/omnex"), "see omnex");
        assert_eq!(for_kokoro("Open notes.pdf"), "Open notes dot P D F");
        assert_eq!(for_kokoro("Go to https://www.example.com/page?x=1 now"), "Go to example dot com now");
    }

    #[test]
    fn times_dates_money_versions() {
        assert_eq!(for_kokoro("At 3:45 PM"), "At three forty five P M");
        assert_eq!(for_kokoro("At 10:00"), "At ten o'clock");
        assert_eq!(for_kokoro("At 7am"), "At seven A M");
        assert_eq!(for_kokoro("at 3:45 PM. What's next?"), "at three forty five P M. What's next?", "the full stop stays");
        assert_eq!(for_kokoro("at 9 a.m. today"), "at nine A M today");
        assert_eq!(for_kokoro("It costs $5.50"), "It costs five dollars and fifty cents");
        assert_eq!(for_kokoro("Omnex v5.12.0 is out"), "Omnex five point twelve point oh is out");
        assert_eq!(for_kokoro("on 2026-12-28"), "on December twenty eighth, twenty twenty six");
        assert_eq!(for_kokoro("It's 21°C"), "It's twenty one degrees Celsius");
        assert_eq!(for_kokoro("the 1st and 3rd"), "the first and third");
        assert_eq!(for_kokoro("pages 5-10"), "pages five to ten");
        assert_eq!(for_kokoro("pages 5\u{2013}10"), "pages five to ten");
        assert_eq!(for_kokoro("it was -5 out"), "it was minus five out");
        assert_eq!(for_kokoro("14.2 tok/s"), "fourteen point two tokens per second");
        assert_eq!(for_kokoro("2x faster"), "two times faster");
    }

    #[test]
    fn symbols_and_mixed_tokens() {
        assert_eq!(for_kokoro("lights & music + fans"), "lights and music plus fans");
        assert_eq!(for_kokoro("on/off"), "on or off");
        assert_eq!(for_kokoro("x64 and python3"), "x sixty four and python three");
        assert_eq!(for_kokoro("item #5"), "item number five");
        assert_eq!(for_kokoro("**Done**... e.g. this"), "Done. for example this");
        assert_eq!(for_kokoro("--- hi"), "hi");
    }
}
