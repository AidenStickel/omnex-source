use super::*;
use std::collections::HashMap;

fn base() -> PathBuf {
    PathBuf::from(if cfg!(windows) { r"G:\Apps" } else { "/apps" })
}

fn sys32() -> PathBuf {
    PathBuf::from(if cfg!(windows) { r"C:\Windows\System32" } else { "/sys32" })
}

fn cfg_from(pairs: &[(&str, &str)]) -> (OpenCfg, CloseCfg) {
    let m: HashMap<String, String> = pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
    let get = |k: &str| m.get(k).cloned();
    (OpenCfg::read(&get), CloseCfg::read(&get))
}

#[test]
fn defaults_match_the_owners_answers() {
    let (o, c) = cfg_from(&[]);
    assert!(o.on && o.speech && o.orpheus && o.ollama && o.preload && o.docker && o.tailscale && o.lights);
    assert_eq!((o.quick_model.as_str(), o.smart_model.as_str()), (QUICK_DEFAULT, SMART_DEFAULT));
    assert!(o.speech_cmd.is_empty() && o.lights_cmd.is_empty(), "start commands are found automatically until set");
    assert!(c.on && c.quit_on_close && c.ask_busy && c.ollama && c.lmstudio && c.voice && c.docker && c.tailscale && c.camera && c.test_copy && c.jobs);
    let (o, c) = cfg_from(&[("device.startup.lights", "0"), ("device.shutdown.docker", "false"), ("argus.quickModel", " qwen3:4b "), ("argus.hardModel", "  ")]);
    assert!(!o.lights && !c.docker);
    assert_eq!(o.quick_model, "qwen3:4b");
    assert_eq!(o.smart_model, SMART_DEFAULT, "blank falls back");
    assert!(!wanted("lights", &o) && wanted("speech", &o));
    let (off, _) = cfg_from(&[("device.startup.on", "0")]);
    assert!(items(11434).iter().all(|i| !wanted(i.key, &off)), "the master switch turns every start off");
}

#[test]
fn words_keep_quoted_spaces() {
    assert_eq!(split_words(r#""G:\Apps\Ollama\ollama app.exe" serve"#), vec![r"G:\Apps\Ollama\ollama app.exe", "serve"]);
    assert_eq!(split_words("  a  b\t\"\" c "), vec!["a", "b", "", "c"]);
    assert!(split_words("   ").is_empty());
}

#[test]
fn start_commands_run_with_their_own_host() {
    let b = base();
    let all = |_: &Path| true;
    let cmd = b.join("start-ollama-fast.cmd");
    let Launch::Run { program, args, dir, .. } = parse_command(&format!("\"{}\"", cmd.display()), &sys32(), &all).unwrap() else { panic!() };
    assert_eq!(program, sys32().join("cmd.exe"));
    assert_eq!(args, vec!["/d".to_string(), "/c".into(), cmd.display().to_string()]);
    assert_eq!(dir.as_deref(), Some(b.as_path()));
    // The owner's SignalRGB line: "wscript.exe <script>.vbs" (the host word is skipped).
    let vbs = b.join("start-signalrgb-lowvram.vbs");
    let Launch::Run { program, args, .. } = parse_command(&format!("wscript.exe {}", vbs.display()), &sys32(), &all).unwrap() else { panic!() };
    assert_eq!(program, sys32().join("wscript.exe"));
    assert_eq!(args.last().unwrap(), &vbs.display().to_string());
    // A program with words: whisper-server.exe -m <model> --port 8081.
    let exe = b.join("whisper-server.exe");
    let Launch::Run { program, args, .. } = parse_command(&format!("{} -m \"{}\" --port 8081", exe.display(), b.join("my models").join("base.bin").display()), &sys32(), &all).unwrap() else { panic!() };
    assert_eq!(program, exe);
    assert_eq!(args.len(), 4);
    assert!(args[1].contains("my models"));
    // Refusals: relative, missing, extra words after a .cmd, odd characters for cmd.
    assert!(parse_command("whisper-server.exe -m x", &sys32(), &all).unwrap_err().contains("full path"));
    assert!(parse_command(&exe.display().to_string(), &sys32(), &|_| false).unwrap_err().contains("isn't on this computer"));
    assert!(parse_command(&format!("{} now", cmd.display()), &sys32(), &all).unwrap_err().contains("extra words"));
    assert!(parse_command(&b.join("a&b.cmd").display().to_string(), &sys32(), &all).unwrap_err().contains("specially"));
    assert!(parse_command("", &sys32(), &all).is_err());
}

#[test]
fn automatic_commands_come_from_what_omnex_found() {
    let b = base();
    let lab = b.join("voicelab");
    let cli = b.join("tools").join("whisper.cpp").join("bin").join("Release").join(if cfg!(windows) { "whisper-cli.exe" } else { "whisper-cli" });
    let model = b.join("tools").join("whisper.cpp").join("models").join("ggml-base.en.bin");
    let server = cli.with_file_name(if cfg!(windows) { "whisper-server.exe" } else { "whisper-server" });
    let ollama = b.join("Ollama").join("ollama.exe");
    let f = Found { sys32: sys32(), lab: Some(lab.clone()), whisper_cli: Some(cli.clone()), whisper_model: Some(model.clone()), ollama: Some(ollama.clone()), docker: true, tailscale_ipn: None, signalrgb_launcher: Some(b.join("SignalRgbLauncher.exe")) };
    let (cfg, _) = cfg_from(&[]);
    let speech_script = b.join("tools").join(SPEECH_SCRIPT);
    let gpu = lab.join(ORPHEUS_MODEL_SCRIPTS[0]);
    let api = lab.join(ORPHEUS_API_SCRIPT);
    let fast = b.join("Ollama").join(OLLAMA_SCRIPT);
    let have = |set: Vec<PathBuf>| move |p: &Path| set.iter().any(|x| x == p);
    let ex = have(vec![speech_script.clone(), gpu.clone(), lab.join(ORPHEUS_MODEL_SCRIPTS[1]), api.clone(), fast.clone(), server.clone(), model.clone(), b.join("SignalRgbLauncher.exe")]);
    let script_of = |l: Launch| match l {
        Launch::Run { args, .. } => args.last().cloned().unwrap_or_default(),
        Launch::Docker => "docker".into(),
    };
    // The speech launcher beside the tools wins over the plain whisper-server line.
    assert_eq!(script_of(launch_for("speech", &cfg, &f, &ex).unwrap()), speech_script.display().to_string());
    assert_eq!(script_of(launch_for("orpheus-model", &cfg, &f, &ex).unwrap()), gpu.display().to_string(), "the graphics card script first");
    assert_eq!(script_of(launch_for("orpheus-api", &cfg, &f, &ex).unwrap()), api.display().to_string());
    assert_eq!(script_of(launch_for("ollama", &cfg, &f, &ex).unwrap()), fast.display().to_string());
    assert_eq!(launch_for("docker", &cfg, &f, &ex).unwrap(), Launch::Docker);
    assert!(launch_for("tailscale", &cfg, &f, &ex).unwrap_err().contains("Tailscale"));
    let Launch::Run { env, .. } = launch_for("lights", &cfg, &f, &ex).unwrap() else { panic!() };
    assert!(env.iter().any(|(k, v)| k == "QT_OPENGL" && v == "software"), "low graphics-memory mode");
    // Without the speech launcher: whisper-server with the model on 127.0.0.1:8081.
    let ex2 = have(vec![server.clone(), model.clone()]);
    let Launch::Run { program, args, .. } = launch_for("speech", &cfg, &f, &ex2).unwrap() else { panic!() };
    assert_eq!(program, server);
    assert!(args.windows(2).any(|w| w == ["--port", "8081"]) && args.contains(&"127.0.0.1".to_string()));
    // A setting wins over everything found.
    let (set, _) = cfg_from(&[("device.startup.speechCmd", &format!("\"{}\"", b.join("mine.cmd").display()))]);
    assert!(script_of(launch_for("speech", &set, &f, &|_| true).unwrap()).ends_with("mine.cmd"));
    // Nothing found: a one-line reason.
    let none = Found { sys32: sys32(), ..Default::default() };
    for k in ["speech", "orpheus-model", "ollama", "docker", "lights"] {
        assert!(!launch_for(k, &cfg, &none, &|_| false).unwrap_err().is_empty(), "{k}");
    }
}

#[test]
fn running_means_the_port_answers_or_the_process_is_there() {
    let items = items(11434);
    let by = |k: &str| items.iter().find(|i| i.key == k).unwrap().clone();
    assert!(is_running(&by("ollama"), true, &[]));
    assert!(!is_running(&by("ollama"), false, &[(4, "ollama app".into())]), "a port item needs its port");
    assert!(is_running(&by("lights"), false, &[(9, "signalrgb".into())]));
    assert!(!is_running(&by("tailscale"), false, &[(9, "tailscaled".into())]), "the service alone isn't the app");
    assert_eq!(proc_name("Ollama App.EXE"), "ollama app");
}

#[test]
fn only_processes_a_start_made_are_ours_and_only_those_are_stopped() {
    let before: Vec<Proc> = vec![(10, "ollama".into()), (11, "explorer".into())];
    let after: Vec<Proc> = vec![(10, "ollama".into()), (11, "explorer".into()), (20, "ollama app".into()), (21, "ollama".into()), (22, "notepad".into())];
    let new = new_procs(&before, &after, &["ollama", "ollama app"]);
    assert_eq!(new, vec![(20, "ollama app".to_string()), (21, "ollama".to_string())], "the owner's own ollama (10) isn't ours");
    let started = vec![Started { key: "ollama".into(), procs: new }, Started { key: "lights".into(), procs: vec![(30, "signalrgb".into())] }];
    let now = |pid: u32| match pid {
        20 => Some("ollama app".to_string()),
        21 => Some("chrome".to_string()), // the id was reused by another program
        30 => Some("signalrgb".to_string()),
        _ => None,
    };
    assert_eq!(ours_to_stop(&started, &["ollama"], &now), vec![20], "a reused id is never stopped");
    assert!(ours_to_stop(&started, &["speech"], &now).is_empty());
}

#[test]
fn closing_stops_voice_servers_by_port_and_never_omnex_itself() {
    let owners = [(8081, 100), (8094, 101), (8095, 102), (8443, 103), (8090, 7)];
    let name = |pid: u32| Some(match pid { 100 => "whisper-server", 101 => "llama-server", 102 => "node", 103 => "node", 7 => "omnex", _ => "x" }.to_string());
    assert_eq!(voice_targets(&owners, &name, 7), vec![100, 101, 102], "8443 isn't a voice port; Omnex is never stopped");
    let odd = |_: u32| Some("explorer".to_string());
    assert!(voice_targets(&owners, &odd, 1).is_empty(), "unknown programs on a voice port are left alone");
}

#[test]
fn the_test_copy_closes_but_not_this_copy_or_the_browser_relay() {
    let procs = vec![
        (1, "omnex.exe".to_string(), vec![]),
        (2, "Omnex.exe".to_string(), vec!["--x".to_string()]),
        (3, "omnex.exe".to_string(), vec!["--chrome-host".to_string()]),
        (4, "omnex.exe".to_string(), vec!["chrome-extension://abc/".to_string()]),
        (5, "notepad.exe".to_string(), vec![]),
    ];
    assert_eq!(other_copies(&procs, 1, "omnex.exe"), vec![2]);
}

#[test]
fn the_busy_question_names_what_is_busy() {
    assert_eq!(busy_question(&Busy::default()), None);
    assert_eq!(busy_question(&Busy { downloads: 1, ..Default::default() }).unwrap(), "A download is still running. Close anyway?");
    assert_eq!(busy_question(&Busy { downloads: 2, ..Default::default() }).unwrap(), "2 downloads are still running. Close anyway?");
    assert_eq!(busy_question(&Busy { downloads: 1, builds: 1, song: false }).unwrap(), "A download and a build are still running. Close anyway?");
    assert_eq!(busy_question(&Busy { builds: 3, ..Default::default() }).unwrap(), "3 builds are still running. Close anyway?");
    assert_eq!(busy_question(&Busy { song: true, ..Default::default() }).unwrap(), "A song is still playing. Close anyway?");
    assert_eq!(busy_question(&Busy { downloads: 1, builds: 0, song: true }).unwrap(), "A download is still running, and a song is playing. Close anyway?");
}
