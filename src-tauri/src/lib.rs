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
mod elevenlabs;
mod versions;
mod hf_hub;
mod skills;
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
mod speech;
mod voice;
mod phone_extras;
mod phone_pair;
mod phone_voice;
mod voice_tts;
mod voice_studio; // Voice Studio (local): projects, takes, new voices, effects, export
mod voice_library;
mod pc;
mod voice_scan; // "update voice commands": scan, local-AI suggestions, learned commands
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
            app.manage(gateway::Streams::default());
            app.manage(gateway::ModelCache::default());
            app.manage(automation::Automation::default());
            app.manage(desktop::TrayState::default());
            app.manage(cloud::Cloud::default());
            notify::init(app.handle());
            channels::init(app.handle());
            providers::tuning::load(&app.state::<storage::Db>());
            automation::start(app.handle().clone());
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
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            plan_usage::plan_usage, plan_usage::ai_accounts, live_usage::live_usage, metrics::metrics_sources, metrics::metrics_series, metrics::metrics_totals, telemetry::telemetry_status, telemetry::telemetry_connect, telemetry::agents_live, insights::plan_pace, insights::reset_remind, insights::reset_reminders, insights::local_live, insights::voice_credits, insights::plan_value, insights::metrics_export, insights::model_list_price, versions::versions_list, versions::versions_add_folder, versions::version_launch, versions::versions_github, versions::version_download, versions::version_install, versions::version_forget_data, versions::versions_open_folder, versions::version_test_info, elevenlabs::el_status, elevenlabs::el_voices, elevenlabs::el_voice_settings, elevenlabs::el_voice_settings_save, elevenlabs::el_voice_edit, elevenlabs::el_voice_delete, elevenlabs::el_models, elevenlabs::el_tts, elevenlabs::el_design, elevenlabs::el_design_save, elevenlabs::el_pick_audio, elevenlabs::el_save_recording, elevenlabs::el_clone, elevenlabs::el_library, elevenlabs::el_library_add, elevenlabs::el_sts, elevenlabs::el_sfx, elevenlabs::el_isolate, elevenlabs::el_transcribe, elevenlabs::el_history, elevenlabs::el_history_audio, elevenlabs::el_save_as, elevenlabs::el_open_folder, elevenlabs::el_preview, elevenlabs::el_open_site, elevenlabs::el_connect_start, elevenlabs::el_connect_stop, elevenlabs::el_permissions_refresh, github::github_accounts_info, github::github_open_token_page, accounts::connection_account_rename, accounts::cli_sign_out, workbench::workbench_folder_get, workbench::workbench_folder_pick, workbench::workbench_folder_clear, workbench::term_open, workbench::term_write, workbench::term_resize, workbench::term_close, workbench::changes_list, workbench::changes_diff, workbench::changes_revert, workbench::files_for_chat, workbench::file_open, workbench::file_preview, workbench::browser_show, workbench::browser_hide, workbench::browser_nav, studio::studio_review, studio::studio_preview, studio::studio_files, studio::studio_read, studio::studio_git, studio::studio_propose, studio::studio_decide, studio::studio_search, mobile::mobile_status, mobile::mobile_set_host, mobile::mobile_open_download, hf_hub::hf_browse, hf_hub::hf_model, hf_hub::hf_open_window, skills::skills_search, skills::skills_key_status, skills::skills_key_set, skills::skill_detail, skills::skill_install, skills::skill_remove, skills::skills_installed, skills::skill_open, handoff::handoff_import, handoff::handoff_forget, handoff::handoff_list, handoff::handoff_context, installs::installs_status, installs::installs_open, mobile::mobile_link_status, mobile::mobile_link_set, docker_app::docker_app_status, docker_app::docker_app_set_autostart, docker_app::docker_app_start, fleet::fleet_status, notify::briefing_notify, autopilot::autopilot_start, autopilot::autopilot_list, autopilot::autopilot_stop, workflows::workflow_templates, workflows::workflow_run, workflows::workflow_list, workflows::workflow_save, workflows::workflow_delete, channels::update_channel_get, channels::update_channel_set, channels::update_check_channel, channels::update_install_channel, channels::crash_reports, channels::crash_reports_set, channels::crash_report_js, channels::crash_reports_clear, channels::crash_reports_email, channels::perf_ready, channels::perf_status, channels::perf_page, health::account_health, watchdog::watchdog_check, watchdog::watchdog_fix, resume::session_save, resume::session_resume_info, resume::session_resume_dismiss, resume::since_last_visit, resume::since_last_visit_seen, notes::notes_list, notes::note_save, notes::note_delete, notes::note_attach, notes::note_attach_paths, notes::note_file_remove, notes::note_file_open, notes::note_file_preview, docs::doc_list, docs::doc_get, docs::doc_save, docs::doc_delete, docs::doc_ai, docs::doc_export, images::image_engines, images::image_generate, images::image_recent, images::image_open_folder, comfy::comfy_workflow_set, library::library_browse, library::library_filters, library::library_icon, library::library_download, library::library_pause, library::library_shelf, library::library_delete, library::library_folder_pick, library::library_list, library::library_article, library::library_reader_status, library::library_reader_setup, learn::learn_status, learn::learn_start, learn::learn_stop, learn::learn_options, learn::learn_refresh, speech::speech_status, speech::speech_transcribe, senses::senses_ask, senses::senses_ask_text, senses::senses_look, senses::senses_status, senses::senses_free_memory_set, voice::voice_status, voice::voice_wake_check, voice::voice_understand, voice::voice_speak, voice::voice_save_clip, fleet::fleet_request_update, fleet::fleet_mark_handled, improve::improve_status, improve::improve_start, improve::improve_stop, improve::improve_resume, improve::improve_change_undo, improve::improve_change_decide, improve::improve_area_set, improve::improve_reserve_set, selfbuild::app::selfbuild_status, selfbuild::app::selfbuild_toggle, selfbuild::app::selfbuild_resume, selfbuild::app::selfbuild_config_save, selfbuild::app::selfbuild_setup, selfbuild::app::selfbuild_keep, selfbuild::app::selfbuild_undo, selfbuild::app::selfbuild_idea_add, selfbuild::app::selfbuild_open_next, selfbuild::app::selfbuild_pick_folder, selfbuild::app::selfbuild_page_open, selfbuild::app::selfbuild_picture, selfbuild::app::selfcheck_info, selfbuild::app::selfcheck_ready, selfbuild::app::selfcheck_page, selfbuild::app::selfcheck_done, voice_tts::natural_voice_status, voice_tts::voice_tts_local, pc::pc_action, voice::voice_server_info, voice::voice_speak_server, phone_voice::phone_voice_answer, phone_pair::phone_pair_status, phone_pair::phone_pair_start, phone_pair::phone_pair_cancel, phone_pair::phone_pair_remove, voice_library::voice_library_read, voice_library::voice_library_preview, voice_library::voice_server_voices, voice_library::voice_server_preview, voice_library::voice_speak_stream,
            // N196 Skills manager 2.
            skills::skill_check, skills::skill_update_check, skills::skill_test,
            planbuild::planbuild_start, planbuild::planbuild_list, planbuild::planbuild_stop, // N184
            route_learn::router_learned, // N185
            voice3::voice3_store, voice3::voice3_app_names, voice3::voice3_data, voice3::hearing::hearing_transcribe, voice3::hearing::hearing_control, voice3::hearing::hearing_vocab_set, voice3::stream::hearing_stream_start, voice3::stream::hearing_stream_push, voice3::stream::hearing_stream_end, voice3::windows::voice3_windows, voice3::windows::voice3_close, voice3::windows::voice3_pc,
            voice_scan::commands::voice_commands_scan, voice_scan::commands::voice_learned_open, voice_scan::commands::voice_scan_default_roots,
            voice_scan::commands::voice_scan_job_status, voice_scan::commands::voice_scan_job_control, voice_scan::commands::voice_scan_job_results,
            voice_scan::commands::voice_scan_pending_get, voice_scan::commands::voice_scan_pending_put, voice_scan::commands::voice_scan_discard,
            voice_scan::commands::voice_learned_get, voice_scan::commands::voice_learned_save, voice_scan::commands::voice_learned_set_on,
            voice_scan::commands::voice_learned_remove, voice_scan::commands::voice_learned_export, voice_scan::commands::voice_learned_import_pick,
            voice_scan::custom::voice_learned_used, voice_scan::custom::voice_history_add, voice_scan::custom::voice_history_recent,
            voice_scan::custom::voice_chat_prompts, voice_scan::custom::voice_targets_check, voice_scan::custom::voice_hotkeys_apply,
            voice_scan::custom::voice_hotkey_check, voice_scan::commands::voice_apps_count,
            github::github_connect,
            github::github_disconnect,
            local_center::local_runtime_token,
            local_center::local_models,
            local_center::local_model_action,
            local_center::local_downloads,
            local_center::local_download_start,
            local_center::local_download_cancel,
            local_center::local_hardware,
            accounts::connection_accounts, accounts::connection_alternatives,
            accounts::connection_account_add,
            accounts::connection_account_select,
            accounts::connection_account_remove,
            local_server::local_server_status,
            local_server::local_server_control,
            local_server::local_profiles,
            local_server::local_profile_save,
            local_server::local_profile_remove,
            modes::gpu_mode_get, modes::gpu_mode_set, modes::gpu_mode_auto_set,
            kits::kit_list, kits::kit_status, kits::kit_set,
            setup_wizard::wizard_scan, setup_wizard::wizard_download, setup_wizard::wizard_start, setup_wizard::wizard_test_running,
            engine::engine_list, engine::engine_save, engine::engine_find, engine::engine_pick, engine::engine_start, engine::engine_stop, engine::engine_restart, engine::engine_status, engine::engine_logs,
            commands::app_info,
            commands::settings_get_all,
            commands::settings_set,
            commands::conversation_list,
            commands::conversation_create,
            commands::message_versions,
            commands::message_edit,
            commands::version_restore,
            commands::conversation_options,
            commands::temporary_purge,
            artifacts::artifact_put,
            approvals::agent_permissions,
            gateway::style_from_sample,
            gateway::memory_suggest,
            mcp::mcp_list,
            habits::habits,
            replay::session_replay,
            habits::automation_stats,
            images::chat_image,
            images::image_read, images::image_fetch, ai_status::ai_status, ai_status::ai_status_public, ai_status::model_hints, rotation::rotation_check, rotation::rotation_rules_save, rotation::budget_status, rotation::budget_set, history::conversation_organize, history::chat_brief, history::history_folders,
            telemetry::agent_sessions,
            telemetry::agent_resume,
            shared_memory::shared_memory_status,
            shared_memory::shared_memory_sync,
            mcp::mcp_add,
            mcp::mcp_remove,
            approvals::agent_permission_decide,
            mcp_server::mcp_server_status, mcp_server::mcp_server_set, mcp_server::mcp_server_client_save, mcp_server::mcp_server_client_new_key,
            mcp_server::mcp_server_client_remove, mcp_server::mcp_server_pi_setup, mcp_server::mcp_server_requests, mcp_server::mcp_server_request_decide,
            home_queue::home_ai_queue, home_queue::home_ai_limits_set,
            commands::conversation_rename,
            commands::conversation_set_model,
            commands::conversation_delete,
            commands::conversation_delete_all,
            commands::conversation_messages,
            commands::credential_status,
            commands::credential_store,
            commands::credential_delete,
            commands::diagnostics_run,
            commands::audit_recent,
            commands::open_data_dir,
            commands::window_open,
            gateway::provider_status_list,
            gateway::provider_models,
            gateway::provider_set_endpoint,
            gateway::chat_preflight,
            gateway::chat_send,
            gateway::chat_regenerate,
            gateway::chat_cancel,
            gateway::usage_summary,
            gateway::usage_daily,
            gateway::cli_sign_in,
            gateway::cli_install,
            gateway::offline_set,
            attachments::attachments_pick,
            attachments::attachments_from_paths, attachments::attachment_preview,
            attachments::attachment_from_bytes,
            attachments::attachment_discard, attachments::attachment_bytes, attachments::attachment_doc_info, outputs::run_store, outputs::run_load, outputs::output_open, outputs::output_save_as, outputs::output_attach, share::conversation_import_shared, share::share_scan, share::share_redact, artifacts::artifact_ask, artifacts::artifact_data_get, artifacts::artifact_data_set, browser_agent::browser_agent_read, browser_agent::browser_agent_act, browser_agent::browser_agent_think, quick::quick_send, quick::quick_hide, quick::quick_open, gdrive::gdrive_status, gdrive::gdrive_config_set, gdrive::gdrive_sign_in, gdrive::gdrive_sign_out, gdrive::gdrive_list, gdrive::gdrive_links, gdrive::gdrive_link, gdrive::gdrive_unlink, gdrive::gdrive_sync, office::office_status, fleet::fleet_forget_device, slackweb::slackweb_show, slackweb::slackweb_hide, slackweb::slackweb_theme, slackweb::slackweb_nav, gptweb::gptweb_show, gptweb::gptweb_hide, gptweb::gptweb_nav, gptweb::gptweb_save_latest, handoff_devices::handoff_to_phone, handoff_devices::send_files_to_phone, messaging::slack_setup_url, messaging::slack_search, messaging::slack_ai, texttools::text_tool, texttools::file_save_as, filesearch::files_search, everything::search_everything, everything::search_status, everything::search_settings_set, everything::search_update_now, everything::search_rebuild, routine::scheduled_prompts, routine::scheduled_prompts_save, routine::scheduled_prompt_run, routine::scheduled_exports, routine::scheduled_exports_save, routine::export_folder_pick, routine::export_now, routine::time_tick, routine::weekly_report, routine::templates_to_cli, routine::wallboard_open, desktop::popover_hide, desktop::app_show_main, desktop::mini_mode, creative::image_edit, creative::image_upscale, creative::music_make, creative::video_make, creative::creative_open, localtools::hw_now, localtools::model_benchmark, localtools::best_models, localtools::best_model_use, localtools::local_update_now, evals::eval_questions, evals::eval_run, evals::eval_stop, evals::eval_save, evals::eval_delete, evals::eval_history, docread::pdf_pick, docread::pdf_notes_get, docread::pdf_notes_set, office::office_install, office::office_uninstall,
            projects::project_list,
            projects::project_create,
            projects::project_update,
            projects::project_delete,
            projects::conversation_move,
            projects::memory_list,
            projects::memory_save,
            projects::memory_delete,
            projects::conversation_branch,
            projects::search_messages,
            portability::import_conversations,
            portability::project_export,
            portability::project_import,
            portability::snapshot_create,
            portability::snapshot_list,
            portability::snapshot_restore,
            portability::snapshot_delete,
            backup::backup_now,
            backup::backup_list,
            backup::backup_open_dir,
            backup::backup_restore,
            office::office_new_code, // 5.12 (CORE-28)
            gateway::conversation_summarize,
            gateway::conversation_summary,
            knowledge::document_add,
            knowledge::document_list,
            knowledge::document_delete,
            knowledge::kb_build_index,
            knowledge::kb_search,
            automation::automation_status,
            automation::automation_set,
            automation::automation_emergency_stop,
            automation::task_list,
            automation::task_create,
            automation::task_attempts,
            automation::task_action,
            automation::task_delete,
            automation::automation_user_active,
            automation::task_move,
            limits::usage_meter,
            limits::usage_limit_clear,
            desktop::shortcuts_set,
            desktop::window_fullscreen,
            desktop::app_location_warning,
            desktop::move_to_applications,
            desktop::open_releases_page,
            code::code_call, chrome::chrome_call, refresh::refresh_all, code::remote::code_remote, code::remote::code_hosts,
            desktop::open_support_page, desktop::support_options, desktop::feedback_send,
            desktop::app_quit,
            providers::tuning::local_tuning_get,
            providers::tuning::local_tuning_set,
            providers::tuning::ollama_ctx_info,
            providers::tuning::ollama_ctx_set,
            notify::notifications_list,
            notify::notifications_unread,
            notify::notifications_mark_read,
            notify::notifications_clear,
            notify::notification_add,
            cloud::auth_status,
            cloud::auth_configure,
            cloud::auth_sign_up,
            cloud::auth_sign_in,
            cloud::auth_sign_in_saved,
            cloud::auth_accounts,
            cloud::auth_forget_account,
            cloud::auth_profile,
            cloud::auth_profile_set,
            cloud::auth_change_password,
            cloud::auth_upgrade_local,
            cloud::vault_recovery_key,
            cloud::vault_unlock_recovery,
            cloud::auth_start_fresh,
            cloud::server_health,
            cloud::auth_reset_password,
            cloud::auth_google,
            cloud::auth_sign_out,
            cloud::auth_use_offline,
            cloud::sync_now,
            cloud::sync_resync,
            cloud::vault_create,
            cloud::vault_unlock,
            session_sync::session_sync_folders,
            session_sync::session_sync_set,
            session_sync::session_sync_now,
            // 5.11 live sync
            chatsync::chatsync_import, chatsync::chatsync_status, chatsync::chatsync_set, chatsync::chatsync_now, chatsync::chatsync_forget_deleted,
            actions::actions_list,
            actions::actions_set_enabled,
            actions::action_decide,
            actions::action_grants,
            actions::action_grant_add,
            actions::action_grant_remove,
            templates::template_list,
            templates::template_save,
            templates::template_delete,
            gateway::cli_open_session,
            stats::system_stats,
            stats::drives,
            stats::known_folders,
            stats::storage_breakdown,
            messaging::slack_connect,
            messaging::slack_status,
            messaging::slack_disconnect,
            messaging::slack_conversations,
            messaging::slack_users,
            messaging::slack_history,
            messaging::slack_send,
            messaging::slack_open_dm,
            // 4.9 Usage and cost
            usage::price_catalog,
            usage::price_refresh_openrouter,
            usage::usage_report,
            usage::conversation_cost,
            usage::cost_preview,
            usage::subscription_list,
            usage::subscription_save,
            usage::subscription_delete,
            usage::subscription_presets,
            usage::task_set_cost_cap,
            usage::task_cost,
            usage::usage_export_csv,
            // 4.9 Multi-AI
            multi::multi_estimate,
            multi::multi_run,
            multi::multi_cancel,
            multi::prompt_improve,
            router::router_pick,
            router::router_candidates,
            router::fallback_next,
            personas::persona_list,
            personas::persona_save,
            personas::persona_delete,
            personas::persona_add_starters,
            personas::persona_assign,
            personas::persona_assigned,
            scoring::score_vote,
            scoring::score_blind_vote,
            scoring::score_votes,
            scoring::score_leaderboard,
            catalog::model_cards,
            catalog::preset_list,
            catalog::preset_apply,
            // 5.11 Server page
            server::overview::server_overview,
            server::docker::docker_info, server::docker::docker_containers, server::docker::docker_stats, server::docker::docker_inspect,
            server::docker::docker_container_action, server::docker::docker_logs, server::docker::docker_logs_stop,
            server::docker::docker_images, server::docker::docker_image_action, server::docker::docker_volumes,
            server::docker::docker_compose_list, server::docker::docker_compose_action, server::docker::docker_engine,
            server::docker::docker_hub_login, server::docker::docker_hub_login_web, server::docker::docker_hub_logout,
            server::install::server_install, server::install::docker_license_accept,
            installs::place::installs_place_info, installs::place::installs_place_check, installs::place::installs_place_save, installs::place::installs_pick_folder, installs::place::installs_install, installs::voicelab::voicelab_status, installs::voicelab::voicelab_start, installs::voicelab::voicelab_stop, installs::voicelab::running_services, installs::jobs::installs_stop, installs::jobs::installs_reveal, installs::jobs::services_memory, installs::place::installs_mine, installs::place::installs_uninstall, installs::place::installs_move,
            server::tailscale::ts_status, server::tailscale::ts_serve_status, server::tailscale::ts_profiles, server::tailscale::ts_ping,
            server::tailscale::ts_login, server::tailscale::ts_login_cancel, server::tailscale::ts_logout, server::tailscale::ts_switch,
            server::tailscale::ts_connect, server::tailscale::ts_exit_node, server::tailscale::ts_serve_set, server::tailscale::ts_funnel_set,
            server::tailscale::ts_open_admin,
            server::backups::server_backups, server::backups::server_backup_now, server::backups::server_backup_schedule,
            server::backups::server_backup_open, server::backups::server_selfhost_pick, server::backups::server_backup_copy_pick,
            server::tracking::server_tracking, server::tracking::server_tracking_set, server::tracking::server_incidents_clear,
            // Voice Studio (local)
            voice_studio::vs_info, voice_studio::vs_set_root, voice_studio::vs_projects, voice_studio::vs_project_load, voice_studio::vs_project_save,
            voice_studio::vs_project_slug, voice_studio::vs_project_trash, voice_studio::vs_take, voice_studio::vs_take_import, voice_studio::vs_audio,
            voice_studio::vs_preview_fx, voice_studio::vs_preview_design, voice_studio::vs_check_recording, voice_studio::vs_make_voice,
            voice_studio::vs_library_voices, voice_studio::vs_lines_library, voice_studio::vs_transcribe, voice_studio::vs_ai, voice_studio::vs_pick_folder,
            voice_studio::vs_pick_file, voice_studio::vs_read_script, voice_studio::vs_open_folder, voice_studio::vs_export, voice_studio::vs_godot_check, voice_studio::vs_fx_data,
        ])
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
                resume::on_exit(app);
            }
        });
}
