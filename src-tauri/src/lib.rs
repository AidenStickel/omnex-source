mod handlers; // every Tauri command (kept out of lib.rs for the N200 size limit)
mod untar;
mod studio;
// 5.11: the Omnex browser extension (Chrome, Edge, Brave, Arc, Opera, Vivaldi).
mod chrome;
// 5.11: the app-wide Refresh button.
mod refresh;
mod artifacts;
mod approvals;
mod mcp;
mod mcp_server; // N205: Omnex as a tool for other AIs
mod home_queue; // N206: Home AI on every device
mod shared_memory;
mod status_line;
mod habits;
mod replay;
mod metrics;
mod telemetry;
mod insights;
mod gpu;
#[path = "argus/guardian.rs"]
mod argus_guardian; // Argus Guardian and away (spec 2026-12-27-argus-jarvis.md)
mod elevenlabs;
mod versions;
mod hf_hub;
mod skills;
mod local_skills;
mod handoff;
mod mobile;
mod push;
mod improve_phone;
mod senses;
mod installs;
mod link;
mod accounts;
mod github;
mod local_center;
mod local_server;
// 5.13 (N175): starts, stops and watches the home AI engine.
mod engine;
// N197: the setup wizard (home AI in one evening).
mod setup_wizard;
// N198: tool kits per project (critics live in personas.rs).
mod kits;
// N176: Code, Images or Game: who gets the graphics card.
mod modes;
mod actions;
mod attachments;
mod cloud;
mod automation;
mod backup;
mod fullbackup; // Settings → Backup: everything onto a drive for a new PC
mod catalog;
mod commands;
// N200: Rust structs checked against the TypeScript interfaces in src/lib/api.ts.
#[cfg(test)]
mod contracts;
mod context;
mod desktop;
mod diagnostics;
mod error;
mod firewall;
mod gateway;
mod knowledge;
mod limits;
mod messaging;
mod multi;
mod notify;
mod personas;
mod portability;
mod pricing;
mod projects;
mod providers;
mod router;
mod scheduler;
mod scoring;
mod docker_app;
mod fleet;
mod autopilot;
mod planbuild; // N184: plan in the cloud, build at home
mod route_learn; // N185: router that learns from results
mod docs;
mod notes;
mod health;
mod channels;
mod watchdog;
mod guards;
mod resume;
mod comfy;
mod images;
mod learn;
mod library;
mod zim;
#[allow(dead_code)] // 5.15: rules for the Improve page; the page and loop call these
mod improve;
mod selfbuild; // N208 Build itself (Omnex Next)
mod evals; // N191: graded questions for Improve; N178: the graded benchmark
mod brain; // portable brain
mod speech;
mod voice;
mod phone_extras;
mod phone_pair;
mod phone_voice;
mod phone_voice_stream;
mod voice_tts;
mod voice_studio; // Voice Studio (local): projects, takes, new voices, effects, export
mod voice_library;
mod clone_voice; // Justin's voice on demand: idle unload, load on demand, set-line cache
mod voice_pron; // pronunciation list for the voice lab's speech server
mod pc;
mod argus_control; // Argus Control: SignalRGB, wallpaper, game watcher
mod argus_control_ha; // Argus Control: Home Assistant
mod voice_scan; // "update voice commands": scan, local-AI suggestions, learned commands
mod model_slots; // a model per voice task
mod onepress; // one-press local AI setup: best models for this PC, installed and tested
mod voice3; // Voice control 3
mod workflows;
mod research;
mod security;
mod session_sync;
mod chatsync;
mod stats;
mod storage;
mod structured;
mod sync;
mod templates;
mod usage;
mod workbench;
mod plan_usage;
mod live_usage;
mod ai_status;
mod rotation;
mod history;
mod docread;
mod outputs;
mod runner;
mod share;
mod browser_agent;
mod quick;
mod gdrive;
mod phonectx;
mod office;
mod slackweb;
mod gptweb;
mod handoff_devices;
mod texttools;
mod filesearch;
mod everything; // N195: Search everything you own
mod routine;
mod creative;
mod localtools;
mod code;
mod server; // 5.11 Server page
mod startup; // 5.12: setup-failure message and single-instance guard
mod dltrack; // Downloads: one queue for everything Omnex downloads
mod companion; // Companion: the desktop companion's window
mod argus_talk; // Argus: spoken answers, weather, voiceprint
mod lyrics; // Lyrics and captions in the companion's bubble
mod spotify; // Spotify for Argus: sign-in, playback on this PC, library, ducking, beat, listening log
mod camera; // Camera: webcam recordings folder, files and the local vision models
mod gloves; // Smart gloves: DIY glove packets over UDP 9876, pairing, haptics (spec 2026-12-27-gloves)
mod argus; // Argus: the JARVIS-like assistant (Hands: apps on screen, games)
mod ready; // Ready on open + Close: start everything when Omnex opens, shut it down when it quits
#[path = "argus/mind.rs"]
mod argus_mind; // Argus Mind: memory, inbox, research, builder and the cloud fallback (spec 2026-12-27-argus-jarvis)
mod auto; // Autonomy: the 24/7 worker's reports in the Inbox, STOP, answers, backups, Omnex Lab (spec 2026-12-28-autonomy)

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 5.11: when a browser starts Omnex as its native messaging host, or Claude Code / Codex start it as an
    // MCP server, run only the relay (no window) and exit.
    let args: Vec<String> = std::env::args().collect();
    if args.iter().skip(1).any(|a| a == "--chrome-host" || a.starts_with("chrome-extension://")) {
        std::process::exit(chrome::bridge::run_native_host());
    }
    if args.iter().skip(1).any(|a| a == "--chrome-mcp") {
        std::process::exit(chrome::bridge::run_mcp());
    }
    channels::mark_launch();
    let mut builder = tauri::Builder::default();
    // 5.12 (CORE-05): a second launch focuses the running copy instead of opening a second one on the same data.
    if startup::single_instance_wanted() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| desktop::show_main(app)));
    }
    let built = builder
        // 5.8 (N54): artifact previews, served with their own strict security policy (artifacts.rs).
        .register_uri_scheme_protocol("artifact", |ctx, req| artifacts::route(ctx.app_handle(), req.uri().path()))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(|app, shortcut, event| desktop::on_shortcut(app, shortcut, event.state())).build())
        .setup(|app| {
            // 5.7 (N123): finish an interrupted version-switch folder swap before opening the data.
            versions::recover_swap(app.path());
            let dir = crate::versions::data_dir(app.path())?;
            startup::remember_data_dir(&dir);
            let restored = backup::apply_pending_restore(&dir)?; // 5.12 (CORE-08)
            let db = storage::Db::open(&dir)?;
            if let Some(name) = restored {
                db.audit("backup.restored", &name)?;
            }
            let recovered = db.recover_interrupted()?;
            let unknown = db.automation_recover()?;
            if unknown > 0 {
                db.audit("automation.recover", &format!("{unknown} task(s) need review after restart"))?;
            }
            attachments::cleanup_stale(&db);
            let _ = db.purge_temporary(None); // 5.8 (N57): temporary chats never outlive the session
            db.audit("app.start", &format!("v{} (recovered {recovered} interrupted streams)", app.package_info().version))?;
            accounts::load(&db)?;
            resume::on_start(&db);
            app.manage(db);
            local_skills::init(app.handle()); // local AI skills: data and Documents folders
            app.manage(gateway::Streams::default());
            app.manage(gateway::ModelCache::default());
            app.manage(automation::Automation::default());
            app.manage(desktop::TrayState::default());
            app.manage(cloud::Cloud::default());
            notify::init(app.handle());
            channels::init(app.handle());
            providers::tuning::load(&app.state::<storage::Db>());
            automation::start(app.handle().clone());
            argus::aware::start(app.handle().clone()); // Argus awareness + private day log (spec 2026-12-27-jarvis-next)
            session_sync::start(app.handle().clone());
            cloud::start(app.handle().clone());
            mobile::start(app.handle().clone());
            everything::start(app.handle().clone()); // N195
            mcp_server::start(app.handle().clone()); // N205 (off unless switched on)
            home_queue::start(&app.state::<storage::Db>()); // N206: saved per-device limits
            {
                let handle = app.handle().clone();
                std::thread::spawn(move || docker_app::autostart(&handle));
            }
            desktop::apply_fullscreen(app.handle());
            if let Err(e) = desktop::setup(app.handle()) {
                eprintln!("tray setup failed: {e}");
            }
            let handle = app.handle().clone();
            std::thread::spawn(move || backup::auto(&handle));
            // 5.7: the once-a-second usage loop (poll, record history, push to the window).
            metrics::start(app.handle().clone());
            // 5.7: localhost listener for Claude Code / Codex telemetry, hooks and notify events.
            telemetry::start(app.handle().clone());
            // 5.9: the Office add-ins talk to Omnex here (127.0.0.1 only, pairing code).
            office::start(app.handle().clone());
            // 5.10: Code page environments and agent sessions.
            code::init(app.handle());
            // 5.11: the browser extension bridge, browser tasks, schedules and page watching.
            chrome::init(app.handle());
            // 5.13 (N175): engines switched to "Start with Omnex" start a few seconds after launch.
            engine::start_with_omnex(app.handle().clone());
            // N176: the card's mode in the title and tray, and the full-screen game watcher.
            modes::setup(app.handle());
            // N188: Learn's weekly refresh (once a week at most; off with its switch or in Offline mode).
            learn::start(app.handle().clone());
            // Downloads: history, settings and the omnex://downloads event loop.
            dltrack::start(app.handle().clone(), &dir);
            companion::start(app.handle());
            ready::start(app.handle()); // Ready on open (spec 2026-12-27-ready-on-open)
            clone_voice::start(app.handle()); // Justin's voice: unload when idle, load on demand
            gloves::start(app.handle()); // Smart gloves: listens on 127.0.0.1:9876 (every network with Gloves over Wi-Fi)
            auto::start(app.handle()); // Autonomy: worker reports into the Inbox every 15 s
            Ok(())
        })
        // Close: the main window's X fully quits Omnex (asking once when something is busy) unless switched off.
        .on_window_event(|w, e| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = e
                && w.label() == "main"
                && ready::close::wants_quit(w.app_handle())
            {
                api.prevent_close();
                ready::close::begin(w.app_handle().clone());
            }
        })
        .invoke_handler(crate::handlers::omnex_handlers!())
        .build(tauri::generate_context!());
    // 5.12 (CORE-04): a setup error shows a message instead of the process disappearing.
    let app = match built {
        Ok(app) => app,
        Err(e) => {
            startup::show_failure(&e.to_string());
            std::process::exit(1);
        }
    };
    app.run(|app, event| {
            // 5.8.4 (N129): a normal quit marks the session closed (see resume.rs).
            if let tauri::RunEvent::Exit = event {
                code::shutdown();
                local_server::shutdown(); // 5.12 (CORE-27)
                engine::shutdown(); // 5.13 (N175): only the engines Omnex started
                voice3::hearing::stop_ours(); // Voice control 3: only the speech servers Omnex started
                ready::close::shutdown(app); // Close: brains, voice, sync, the test copy (device.shutdown.*)
                resume::on_exit(app);
            }
        });
}
