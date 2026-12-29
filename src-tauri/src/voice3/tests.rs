use std::path::{Path, PathBuf};
use std::sync::Mutex;

use super::hearing::*;
use super::stream::Joiner;
use super::windows::*;
use super::*;

fn tmp(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("omnex-voice3-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

#[test]
fn the_store_keeps_only_known_kinds_and_valid_json() {
    let d = tmp("store");
    assert!(store_write(&d, "brain", r#"{"v":1}"#).is_ok());
    assert_eq!(store_read(&d, "brain").unwrap(), r#"{"v":1}"#);
    assert!(store_write(&d, "../evil", "{}").is_err());
    assert!(store_write(&d, "brain", "not json").is_err());
    assert!(store_write(&d, "brain", &format!("\"{}\"", "x".repeat(MAX_STORE))).is_err());
    assert_eq!(store_read(&d, "scorecard").unwrap(), "");
    // The meaning ladder's index and the owner's small model have their own files.
    assert!(store_write(&d, "meanings", r#"{"v":1,"items":[]}"#).is_ok());
    assert!(store_write(&d, "brainmodel", r#"{"v":1}"#).is_ok());
    assert!(store_write(&d, "quiz", "[]").is_ok());
    assert!(store_write(&d, "drafts", "[]").is_ok());
    assert_eq!(store_read(&d, "meanings").unwrap(), r#"{"v":1,"items":[]}"#);
}

#[test]
fn each_profile_has_its_own_brain_test_history_and_scorecard() {
    let d = tmp("profiles");
    assert!(store_write(&d, "brain@sam", r#"{"v":1,"who":"sam"}"#).is_ok());
    assert!(store_write(&d, "brain", r#"{"v":1}"#).is_ok());
    assert_eq!(store_read(&d, "brain@sam").unwrap(), r#"{"v":1,"who":"sam"}"#);
    assert_eq!(store_read(&d, "brain").unwrap(), r#"{"v":1}"#);
    assert!(store_write(&d, "voicetest@sam", "{}").is_ok());
    assert!(store_write(&d, "scorecard@jo-2", "[]").is_ok());
    // Only the per-person kinds, and only plain profile ids (no paths, no capitals, not too long).
    assert!(store_write(&d, "meanings@sam", "{}").is_err());
    assert!(store_write(&d, "brain@../x", "{}").is_err());
    assert!(store_write(&d, "brain@Sam", "{}").is_err());
    assert!(store_write(&d, "brain@", "{}").is_err());
    assert!(store_write(&d, &format!("brain@{}", "a".repeat(25)), "{}").is_err());
    assert!(store_write(&d, "brain@sam@x", "{}").is_err());
}

#[test]
fn record_my_voice_keeps_clips_and_a_test_manifest() {
    let d = tmp("data");
    std::fs::create_dir_all(d.join("clips")).unwrap();
    let wav = wav16(&vec![0i16; 32_000], 16000);
    let s = save_clip(&d, "0001-open-notepad", &wav, " open notepad ").unwrap();
    assert_eq!(s.clips, 1);
    assert!((s.seconds - 2.0).abs() < 0.01);
    let s = save_clip(&d, "0001-open-notepad", &wav, "open notepad").unwrap();
    assert_eq!(s.clips, 1, "saving again replaces");
    assert!(save_clip(&d, "../../x", &wav, "x").is_ok_and(|s| s.clips == 2), "names are cleaned");
    assert_eq!(clip_name("../.."), None);
    let m: Vec<serde_json::Value> = serde_json::from_str(&std::fs::read_to_string(d.join("manifest.json")).unwrap()).unwrap();
    assert_eq!(m[0]["text"], "open notepad");
}

fn wav16(samples: &[i16], rate: u32) -> Vec<u8> {
    let mut v = Vec::new();
    let data = samples.len() * 2;
    v.extend_from_slice(b"RIFF");
    v.extend_from_slice(&((36 + data) as u32).to_le_bytes());
    v.extend_from_slice(b"WAVEfmt ");
    v.extend_from_slice(&16u32.to_le_bytes());
    v.extend_from_slice(&1u16.to_le_bytes());
    v.extend_from_slice(&1u16.to_le_bytes());
    v.extend_from_slice(&rate.to_le_bytes());
    v.extend_from_slice(&(rate * 2).to_le_bytes());
    v.extend_from_slice(&2u16.to_le_bytes());
    v.extend_from_slice(&16u16.to_le_bytes());
    v.extend_from_slice(b"data");
    v.extend_from_slice(&(data as u32).to_le_bytes());
    for s in samples {
        v.extend_from_slice(&s.to_le_bytes());
    }
    v
}

#[test]
fn recordings_become_the_servers_request() {
    let (rate, s) = wav_to_f32(&wav16(&[0, 16384, -32768], 16000)).unwrap();
    assert_eq!(rate, 16000);
    assert_eq!(s, vec![0.0, 0.5, -1.0]);
    assert!(wav_to_f32(b"nope").is_err());
    let req = offline_request(16000, &s);
    assert_eq!(&req[..4], &16000i32.to_le_bytes());
    assert_eq!(&req[4..8], &12i32.to_le_bytes());
    assert_eq!(req.len(), 8 + 12);
    assert_eq!(f32::from_le_bytes([req[12], req[13], req[14], req[15]]), 0.5);
}

#[test]
fn replies_give_text_and_a_confidence() {
    let (t, c) = parse_reply(r#"{"text":" Open RovePlay ","ys_log_probs":[-0.1,-0.1,-0.1]}"#);
    assert_eq!(t, "Open RovePlay");
    assert!((c.unwrap() - (-0.1f64).exp()).abs() < 1e-9);
    assert_eq!(parse_reply(r#"{"text":"hi"}"#), ("hi".into(), None));
    assert_eq!(parse_reply("garbage").0, "");
}

#[test]
fn know_my_words_hotwords_and_prompt() {
    let lines = hotword_lines(&["RovePlay".into(), "roveplay".into(), "x".into(), "a very long phrase with many words".into(), "EverBetter Portal".into(), "Visual Studio Code".into()]);
    assert!(lines.contains(&"Omnex".to_string()), "core words first");
    assert_eq!(lines.iter().filter(|l| l.eq_ignore_ascii_case("roveplay")).count(), 1, "no duplicates");
    assert!(!lines.iter().any(|l| l.to_lowercase().contains("everbetter")), "owner's limit");
    assert!(!lines.iter().any(|l| l.split(' ').count() > 3));
    assert!(lines.contains(&"Visual Studio Code".to_string()));
    let many: Vec<String> = (0..1000).map(|i| format!("App{i}")).collect();
    assert!(hotword_lines(&many).len() <= 300);
    let p = whisper_prompt(&lines);
    assert!(p.starts_with("Omnex, RovePlay") && p.len() <= 220);
}

/// A confidence-only picker, kept to compare with the window's pick in the live test (it didn't help: Parakeet
/// is confidently wrong on its misses).
fn needs_second_opinion(text: &str, conf: Option<f64>) -> bool {
    !text.trim().is_empty() && conf.is_some_and(|c| c < 0.6)
}

#[test]
fn the_wake_phrase_leads_the_hint_file() {
    let w = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    let f = hint_file(&w(&["Hey Pal", "Hey Argus"]), &w(&["open steam", "hey pal"]));
    let l: Vec<&str> = f.lines().collect();
    assert_eq!(&l[..2], ["Hey Pal :2.0", "Hey Argus :2.0"]);
    assert!(l.contains(&"Omnex") && l.contains(&"open steam"));
    assert!(!l.contains(&"hey pal"), "listed once");
    assert!(!hint_file(&[], &w(&["open steam"])).contains(':'));
}

#[test]
fn only_our_own_leftover_server_is_replaced() {
    let hints = Path::new(r"C:\data\voice3\hotwords.txt");
    let cmd = |port: &str, h: &str| vec!["sherpa.exe".to_string(), format!("--port={port}"), format!("--hotwords-file={h}")];
    assert!(is_leftover(&cmd("8083", r"C:\data\voice3\hotwords.txt"), 8083, hints));
    assert!(!is_leftover(&cmd("8183", r"C:\data\voice3\hotwords.txt"), 8083, hints));
    assert!(!is_leftover(&cmd("8083", r"D:\test copy\hotwords.txt"), 8083, hints));
    assert!(!is_leftover(&["sherpa.exe".into(), "--port=8083".into()], 8083, hints));
}

#[test]
fn a_second_listen_only_when_parakeet_was_unsure() {
    assert!(needs_second_opinion("tai pillow", Some(0.4)));
    assert!(!needs_second_opinion("open notepad", Some(0.95)));
    assert!(!needs_second_opinion("", Some(0.1)), "nothing heard: nothing to check");
    assert!(!needs_second_opinion("open notepad", None));
    assert!(differs("Volume up.", "Volume out."));
    assert!(!differs("Open Notepad.", "open notepad"));
    assert!(!differs("", "open notepad"), "an empty second listen is no help");
}

#[test]
fn the_model_slot_pick_is_honored() {
    assert!(slot_says_whisper(Some("whisper.cpp")));
    assert!(!slot_says_whisper(Some("sherpa-onnx")));
    assert!(!slot_says_whisper(None), "unset: the default (Parakeet)");
}

#[test]
fn the_whisper_loop_guard() {
    assert!(!looks_looped("open the omnex settings", 2.0));
    assert!(looks_looped("thank you thank you thank you thank you", 2.0));
    assert!(looks_looped(&"word ".repeat(30), 2.0));
}

#[test]
fn models_are_found_and_hotwords_need_the_bpe_vocab() {
    let root = tmp("models");
    let m = root.join("x").join("sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8");
    std::fs::create_dir_all(&m).unwrap();
    for f in ["encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"] {
        std::fs::write(m.join(f), b"x").unwrap();
    }
    assert_eq!(find_model(std::slice::from_ref(&root), "parakeet-tdt-0.6b"), Some(m.clone()));
    assert_eq!(find_model(std::slice::from_ref(&root), "nemotron-speech-streaming"), None);
    let hot = root.join("hot.txt");
    let a = parakeet_args(&m, 8083, 4, Some(&hot));
    assert!(a.contains(&"--port=8083".into()) && a.contains(&"--model-type=nemo_transducer".into()));
    assert!(!a.iter().any(|x| x.starts_with("--hotwords")), "no bpe.vocab: plain greedy");
    std::fs::write(m.join("bpe.vocab"), b"x").unwrap();
    let a = parakeet_args(&m, 8083, 2, Some(&hot));
    assert!(a.contains(&"--hotwords-score=1.5".into()) && a.contains(&"--num-threads=2".into()) && a.contains(&"--decoding-method=modified_beam_search".into()));
    assert!(live_args(&m, 8084, 4).contains(&"--end-tail-padding=0.8".into()));
}

#[test]
fn the_hearing_program_is_found_without_the_natural_voice_models() {
    // The owner's test copy had sherpa-onnx installed but no Kokoro voice, so fast hearing stayed off.
    let root = tmp("sherpa-bin");
    let bin = root.join("sherpa-onnx").join("sherpa-onnx-v2.0.4-win-x64-shared-MT-Release").join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    assert_eq!(find_sherpa_bin(std::slice::from_ref(&root)), None);
    std::fs::write(bin.join(server_exe(false)), b"x").unwrap();
    assert_eq!(find_sherpa_bin(std::slice::from_ref(&root)), Some(bin));
}

#[test]
fn live_words_join_segments() {
    let mut j = Joiner::default();
    assert_eq!(j.take(r#"{"text":"open","segment":0}"#), ("open".into(), false));
    assert_eq!(j.take(r#"{"text":"open spotify","segment":0,"is_final":true}"#).0, "open spotify");
    assert_eq!(j.take(r#"{"text":"and play","segment":1}"#).0, "open spotify and play");
    assert_eq!(j.take(r#"{"text":"and play lo-fi","segment":1,"is_eof":true}"#), ("open spotify and play lo-fi".into(), true));
}

// ---------- windows ----------

#[derive(Default)]
struct FakeDesk {
    wins: Mutex<Vec<WinInfo>>,
    fg: Mutex<Option<WinInfo>>,
    log: Mutex<Vec<String>>,
    /// Windows that show a "Save?" dialog instead of closing.
    stubborn: Vec<isize>,
}

impl FakeDesk {
    fn log(&self) -> Vec<String> {
        self.log.lock().unwrap().clone()
    }
}

impl Desk for FakeDesk {
    fn windows(&self) -> Vec<WinInfo> {
        self.wins.lock().unwrap().clone()
    }
    fn foreground(&self) -> Option<WinInfo> {
        self.fg.lock().unwrap().clone()
    }
    fn exists(&self, id: isize) -> bool {
        self.wins.lock().unwrap().iter().any(|w| w.id == id)
    }
    fn close(&self, id: isize) -> Result<(), String> {
        self.log.lock().unwrap().push(format!("close {id}"));
        if self.stubborn.contains(&id) {
            let w = self.wins.lock().unwrap().iter().find(|w| w.id == id).cloned().unwrap();
            *self.fg.lock().unwrap() = Some(WinInfo { id: 900, title: "Notepad".into(), exe: w.exe, pid: w.pid, own: false });
        } else {
            self.wins.lock().unwrap().retain(|w| w.id != id);
        }
        Ok(())
    }
    fn focus(&self, id: isize) -> Result<(), String> {
        self.log.lock().unwrap().push(format!("focus {id}"));
        Ok(())
    }
    fn keys(&self, combo: &[&str]) -> Result<(), String> {
        self.log.lock().unwrap().push(format!("keys {}", combo.join("+")));
        if combo == ["alt", "n"] {
            // "Don't save": the stubborn window closes.
            let fg = self.fg.lock().unwrap().clone();
            if let Some(f) = fg {
                self.wins.lock().unwrap().retain(|w| w.pid != f.pid);
            }
        }
        Ok(())
    }
    fn wait(&self, _: u64) {}
}

fn w(id: isize, title: &str, exe: &str) -> WinInfo {
    WinInfo { id, title: title.into(), exe: exe.into(), pid: id as u32 + 1000, own: false }
}

fn desk() -> FakeDesk {
    FakeDesk {
        wins: Mutex::new(vec![
            w(1, "todo.txt - Notepad", "notepad"),
            w(2, "Inbox - Gmail - Google Chrome", "chrome"),
            w(3, "*budget.txt - Notepad", "notepad"),
            w(4, "● main.rs - omnex - Visual Studio Code", "code"),
            w(5, "Never Gonna Give You Up - YouTube - Google Chrome", "chrome"),
            WinInfo { id: 9, title: "Omnex".into(), exe: "omnex".into(), pid: std::process::id(), own: true },
        ]),
        ..Default::default()
    }
}

#[test]
fn app_windows_are_found_by_spoken_name_front_first_with_unsaved_marks() {
    let d = desk();
    let list = d.windows();
    let np = windows_of("notepad", &list);
    assert_eq!(np.iter().map(|x| x.id).collect::<Vec<_>>(), vec![1, 3]);
    assert_eq!(np.iter().map(|x| x.unsaved).collect::<Vec<_>>(), vec![false, true]);
    assert_eq!(windows_of("note pad", &list).len(), 2, "spaces don't matter");
    assert_eq!(windows_of("VS Code", &list)[0].id, 4);
    assert!(windows_of("VS Code", &list)[0].unsaved);
    assert_eq!(windows_of("chrome", &list).len(), 2);
    assert!(windows_of("omnex", &list).is_empty(), "never Omnex itself");
    assert!(unsaved("*todo.txt - Notepad") && unsaved("main.rs ● - Code") && !unsaved("todo.txt - Notepad"));
}

#[test]
fn closing_asks_like_clicking_x_saves_with_ctrl_s_and_answers_dont_save() {
    let d = desk();
    let r = close(&d, &[1], "close").unwrap();
    assert_eq!(r, CloseResult { closed: 1, asking: vec![], left: 0 });
    let r = close(&d, &[3], "save").unwrap();
    assert_eq!(r.closed, 1);
    assert_eq!(&d.log()[1..4], &["focus 3".to_string(), "keys ctrl+s".into(), "close 3".into()]);
    let mut d = desk();
    d.stubborn = vec![3];
    let r = close(&d, &[3], "close").unwrap();
    assert_eq!(r.asking, vec!["*budget.txt - Notepad".to_string()], "the app's own Save? question is left to the owner");
    let r = close(&d, &[3], "discard").unwrap();
    assert_eq!(r.closed, 1, "Don't save answered");
    assert!(d.log().contains(&"keys alt+n".to_string()));
    assert!(close(&d, &[9], "close").unwrap().closed == 0, "Omnex is never closed");
    assert!(close(&d, &[1], "kill").is_err());
}

#[test]
fn whats_open_now_playing_snap_and_close_others() {
    let d = desk();
    let apps = open_apps(&d.windows());
    let chrome = apps.iter().find(|a| a.exe == "chrome").unwrap();
    assert_eq!(chrome.count, 2);
    assert_eq!(chrome.label, "Google Chrome");
    assert!(!apps.iter().any(|a| a.exe == "omnex"));
    assert_eq!(now_playing(&d.windows()), Some("Never Gonna Give You Up".into()));
    let spot = vec![w(1, "Spotify Premium", "spotify"), w(2, "Daft Punk - One More Time", "spotify")];
    assert_eq!(now_playing(&spot), Some("Daft Punk - One More Time".into()));
    assert_eq!(now_playing(&[w(1, "Spotify Premium", "spotify")]), None);
    assert_eq!(snap(&d, "chrome", "left").unwrap(), "Snapped chrome to the left.");
    assert!(d.log().contains(&"keys win+left".to_string()));
    assert!(snap(&d, "chrome", "up").is_err());
    let msg = close_others(&d);
    assert_eq!(msg, "Closed 5 windows.");
    assert_eq!(d.windows().len(), 1, "only Omnex is left");
}

#[test]
fn the_latest_download_is_a_document_and_everbetter_is_never_touched() {
    let dir = tmp("downloads");
    std::fs::write(dir.join("setup.exe"), b"x").unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    std::fs::write(dir.join("report.pdf"), b"x").unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    std::fs::write(dir.join("EverBetter plan.pdf"), b"x").unwrap();
    assert_eq!(latest_download(&dir).unwrap().file_name().unwrap(), "report.pdf");
    assert!(blocked("my Ever-Better notes") && blocked("EVERBETTER") && !blocked("better ever"));
}

// ---------- live: real clips through the real recognizers (run by hand) ----------

fn squashed(s: &str) -> String {
    let nums = [("zero", "0"), ("one", "1"), ("two", "2"), ("three", "3"), ("four", "4"), ("five", "5"), ("six", "6"), ("seven", "7"), ("eight", "8"), ("nine", "9"), ("ten", "10"), ("twelve", "12"), ("twenty", "20"), ("forty", "40")];
    let mut t = format!(" {} ", s.to_lowercase().replace(" dot ", ".").replace("per cent", "percent").replace('%', " percent").replace("minimise", "minimize"));
    t = t.chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    for (w, d) in nums {
        t = t.replace(&format!(" {w} "), &format!(" {d} "));
    }
    t.chars().filter(|c| c.is_alphanumeric()).collect()
}

#[test]
fn live_normalizer_treats_spoken_forms_alike() {
    assert_eq!(squashed("Open Spotify and play lo-fi."), squashed("open spotify and play lofi"));
    assert_eq!(squashed("Set the volume to forty percent"), squashed("set the volume to 40%"));
    assert_eq!(squashed("go to github dot com"), squashed("Go to github.com"));
    assert_ne!(squashed("Tai Pillow"), squashed("type pillow"));
}

/// Runs the recorded/synthesized command clips (manifest from the 2026-12-24 evaluation, or OMNEX_VOICE_CLIPS)
/// through Parakeet (started here on 8083 if needed, stopped after) and through whisper base.en on 8081 the way
/// 5.12 sent it, and through the new whisper fallback. Prints accuracy and latency. `cargo test -- --ignored live_`
#[test]
#[ignore]
fn live_accuracy_parakeet_vs_whisper_base_en() {
    let manifest = std::env::var("OMNEX_VOICE_CLIPS").unwrap_or_else(|_| r"G:\OmnexWork\scratch\voice3eval\clips\manifest.json".into());
    let clips: Vec<serde_json::Value> = serde_json::from_str(&std::fs::read_to_string(&manifest).expect("clip manifest")).unwrap();
    let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
    rt.block_on(async {
        let mut started = None;
        if !crate::installs::port_open(PARAKEET_PORT).await {
            let bin = PathBuf::from(r"G:\OmnexWork\tools\sherpa-onnx\sherpa-onnx-v2.0.4-win-x64-shared-MT-Release\bin");
            let model = find_model(&[PathBuf::from(r"G:\OmnexWork\models")], "parakeet-tdt-0.6b").expect("Parakeet model");
            let hot = std::env::temp_dir().join("omnex-voice3-live-hotwords.txt");
            std::fs::write(&hot, hotword_lines(&[]).join("\n")).unwrap();
            let mut c = std::process::Command::new(bin.join(server_exe(false)));
            c.args(parakeet_args(&model, PARAKEET_PORT, 4, Some(&hot))).current_dir(std::env::temp_dir()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
            started = Some(c.spawn().expect("start Parakeet"));
            for _ in 0..80 {
                if crate::installs::port_open(PARAKEET_PORT).await {
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(250)).await;
            }
        }
        let prompt = whisper_prompt(&hotword_lines(&[]));
        let mut rows: Vec<(&str, usize, usize, Vec<u128>)> = vec![("parakeet v2 int8 + hotwords (new main)", 0, 0, vec![]), ("whisper base.en as 5.12 sent it", 0, 0, vec![]), ("whisper base.en + prompt + ac512 (new fallback)", 0, 0, vec![]), ("both at once, whisper when Parakeet unsure", 0, 0, vec![]), ("both at once, either right (upper bound)", 0, 0, vec![])];
        // Warm up.
        if let Some(c) = clips.first() {
            let wav = std::fs::read(c["file"].as_str().unwrap()).unwrap();
            let (r, s) = wav_to_f32(&wav).unwrap();
            let _ = parakeet(PARAKEET_PORT, r, &s).await;
            let _ = whisper("http://127.0.0.1:8081/inference".into(), wav, String::new(), None).await;
        }
        let mut wrong = vec![];
        for c in &clips {
            let want = squashed(c["text"].as_str().unwrap());
            let wav = std::fs::read(c["file"].as_str().unwrap()).unwrap();
            let (rate, samples) = wav_to_f32(&wav).unwrap();
            // Both recognizers at once, as the app does (the window picks the one that is a command).
            let t0 = std::time::Instant::now();
            let secs = samples.len() as f32 / rate as f32;
            let (p, w) = tokio::join!(parakeet(PARAKEET_PORT, rate, &samples), whisper("http://127.0.0.1:8081/inference".into(), wav.clone(), prompt.clone(), Some(512)));
            let both_ms = t0.elapsed().as_millis();
            let (pt, pc) = p.unwrap_or_default();
            let wt = w.unwrap_or_default();
            let wt = if looks_looped(&wt, secs) { String::new() } else { wt };
            let pick = if needs_second_opinion(&pt, pc) && !wt.is_empty() { wt.clone() } else { pt.clone() };
            for (k, ok) in [(3, squashed(&pick) == want), (4, squashed(&pt) == want || squashed(&wt) == want)] {
                rows[k].3.push(both_ms);
                rows[k].2 += 1;
                rows[k].1 += ok as usize;
            }
            for (i, row) in rows.iter_mut().enumerate().take(3) {
                let t0 = std::time::Instant::now();
                let got = match i {
                    0 => parakeet(PARAKEET_PORT, rate, &samples).await.map(|r| r.0),
                    1 => whisper("http://127.0.0.1:8081/inference".into(), wav.clone(), String::new(), None).await,
                    _ => {
                        let secs = samples.len() as f32 / rate as f32;
                        let t = whisper("http://127.0.0.1:8081/inference".into(), wav.clone(), prompt.clone(), Some(512)).await.unwrap_or_default();
                        if looks_looped(&t, secs) { whisper("http://127.0.0.1:8081/inference".into(), wav.clone(), prompt.clone(), None).await } else { Ok(t) }
                    }
                }
                .unwrap_or_default();
                row.3.push(t0.elapsed().as_millis());
                row.2 += 1;
                if squashed(&got) == want {
                    row.1 += 1;
                } else if i == 0 {
                    wrong.push(format!("{} → {}", c["text"], got));
                }
            }
        }
        println!("\nclips: {} ({manifest})", clips.len());
        for (name, ok, n, mut ms) in rows {
            ms.sort();
            println!("{name:<50} right {ok}/{n} = {:.1}%   median {} ms   p90 {} ms", 100.0 * ok as f64 / n.max(1) as f64, ms[ms.len() / 2], ms[(ms.len() * 9 / 10).min(ms.len() - 1)]);
        }
        println!("parakeet misses: {wrong:#?}");
        if let Some(mut c) = started {
            let _ = c.kill();
            let _ = c.wait();
        }
    });
}
