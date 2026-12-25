# Known bugs and limitations

| Area | Issue | Plan |
|---|---|---|
| Chat | Real providers were verified against the documented wire formats and a local fake server only. No live Claude or OpenAI key has been tested from this machine. | Test with real keys |
| Chat | Artifact and code-runner pages block WebRTC, but a page can still reach a fresh blank child frame. Closing that fully needs a WebView2 flag that affects every window (CHAT-27). | Owner decision |
| Chat | Large JPEG, WebP and GIF pictures over Claude's limit are blocked with a message instead of being shrunk; PNGs are shrunk (CHAT-29). | Add the image crate's jpeg feature |
| Context | Token counts before sending are estimates (about 4 characters per token). Reported usage comes from the provider. | — |
| Knowledge | Chat context retrieval uses keyword search (FTS). Meaning search (Knowledge tab and History → Everything) needs an embedding model on this PC: the local Ollama (`ollama pull nomic-embed-text`) or any local server with `/v1/embeddings` (N195). | Use embeddings in context (4.x) |
| Pricing | Built-in prices cover Claude, OpenAI, Gemini, Mistral, DeepSeek and live OpenRouter. Other models need a price in Settings before they count toward the budget (answers without reported tokens are estimated). | — |
| Automation | Tasks run one at a time, by design. | — |
| Usage limits | When a provider does not state its reset time, Omnex waits an estimated 60 minutes and labels it "estimated". | — |
| Computer actions | Windows Settings can only be opened, not changed. File actions need a granted folder. Commands time out after 60 s. | By design |
| Session Sync | claude.ai and ChatGPT web chats sync live through the Omnex browser extension (since 5.11.0), along with local Claude Code and Codex sessions. Import still works for older exports. | — |
| Code | On Windows, agents and dev servers aren't ended by a job object if Omnex crashes; on macOS and Linux a timed-out run is killed (CODE-37). | Add windows-sys |
| Code | The phone has no Clean up after a GitHub merge: its Merge is refused with a hint (CODE-23). N204 added the warning before writing to a session still live in the CLI. | Phone |
| Import | Big chat imports commit in batches and run off the main thread, but the whole JSON file is still read into memory (CORE-14). | Streaming parser |
| Connectors | Claude Code and Codex keep connector tokens in plain text in ~/.claude.json and ~/.codex/config.toml; Omnex says so on the Connectors page (CORE-19). | If the CLIs support env references |
| macOS | The build is unsigned and has not been tested on a real Mac. Computer actions on Mac use /Applications and zsh. | Test on a Mac |
| Phone app | Android only (APK, signed with this PC's debug key like NestEgg). It needs Tailscale on the phone (or home Wi-Fi for the live link), and one computer must be the host (Server → Phone and PCs). Queued tasks need Automation on and dry run off on that computer. | — |
| Phone app | Without the live link, chats go through the sync server: no streaming, and the reply appears a few seconds after the PC finishes. Statistics and models then come from snapshots the PC publishes every 10 minutes (status every minute). | By design |
| Phone app | The live link has been tested end to end with a local HTTPS server and the PC-side serve test, but not yet from a real phone to the real PC. Windows may ask to allow Omnex on private networks the first time. | Test on the phone |
| Phone app | Chat file attachments other than photos are not on the phone yet. | Later |
| Phone app | 5.12 makes only one part of the app refresh the sign-in token while the app is open (MOB-18). Needs a real phone to confirm token rotation no longer signs the phone out. | Test on the phone |
| Phone app | N204 moved the sign-in session to secure storage (Android Keystore), with a one-time move from the old place; the move is tested with fakes, not yet on a phone (MOB-13). | Test on a phone |
| Phone app | Some Code-tab icons and diff marks keep the dark-look colors on Light (MOB-34). The synced task list now holds 100 tasks, like the live link (MOB-29, N204). | Later |
| Updates | "Update all devices" makes other computers install only while Omnex is open on them, and only once that version is on GitHub. Phones always need you to tap Install (Android rule). Devices on 5.4 or older don't report their version until they're updated once by hand. | By design |
| Updates | Portable copies from 5.12 on are signature-checked in the version switcher; copies of 5.11.1 and earlier have no signature and download unchecked (SRV-25). | — |
| Phone app | In-app updates need "Install unknown apps" allowed for Omnex the first time; Android shows that prompt. | — |
| OmniRoute | Switched off for now (owner's request). Bring it back by removing it from DISABLED in src-tauri/src/providers/mod.rs and src/lib/installCatalog.ts, and OMNIROUTE_ENABLED in LocalModelsPage. | Later |
| Push-to-talk | Local speech needs a whisper.cpp server running on the PC (Settings → General → Push-to-talk). The first use may ask for microphone permission; not yet tested on the owner's PC. | Test |
| Voice control | The wake phrase needs the local whisper.cpp server (it is never sent to the cloud); without it, use the hotkey (Ctrl+Shift+Space) or the 🎙 button. The hotkey works only while the Omnex window has focus. PC actions (windows, keys, typing, media, power) are Windows only; on a Mac, apps, sites, folders, volume and screenshots work. Timers and reminders don't survive a restart. The natural voice loads its model on the first reply (about 4 s), then replies take well under a second. | Test |
| Images | Local generation needs Stable Diffusion WebUI or Forge started with --api; cloud needs an OpenAI key. Cloud image cost isn't added to the budget yet. | Later |
| Documents | PDF export uses the print window ("Save as PDF"). Word export keeps headings, paragraphs and bullets but not bold/italic. | Later |
| Phone notifications | Without a push app, Android runs background checks about every 15 minutes (every 2 minutes with the app open), so alerts and approvals can arrive up to ~15 min late while the app is closed. N204 adds instant alerts through UnifiedPush (for example the ntfy app on your own ntfy server); the 30-second target is not yet measured on a real phone. Expired approvals are dropped (MOB-05). | Test on a phone |
| Workflows | Steps in parallel branches still run one at a time (the queue runs one task at a time). | By design |
| Installs | Get asks which drive or folder to use. Omnex installs apps that have a winget id in its own list with winget into that folder (Docker and Tailscale through the Server installer) and opens the maker's download page for everything else. Some installers ignore the chosen folder; Omnex checks afterwards and says where the app went. Some tools need an Omnex restart before they're detected. | By design |
| Local AI | The popular Ollama list was checked on 2026-11-29 and doesn't update by itself; Hugging Face search is live. | Refresh with each release |
| Usage alerts | Omnex reads Claude and ChatGPT plan percentages live (since 5.6.9) and sends step and pace notices before a window runs out. Use on claude.ai and in the ChatGPT app counts toward the same plan windows. | — |
| Multi-AI | Multi-AI answers appear when each step finishes (not streamed); Stop applies between steps. Presets can't add brand-new providers. | Later |
| Cloud sync | Chats and settings are protected by row-level security on the server, but are stored in plain form in its Postgres volume and in server backups (including a copy of the server's .env). Only API keys and tokens are end-to-end encrypted. | Option: encrypt backup dumps (age/gpg) |
| Cloud sync | Files over 50 MB are not uploaded (Supabase free-tier limit). | — |
| Accounts | The built-in server is the owner's Tailscale address. Computers outside that tailnet fall back to local accounts. | Public server if shared with others |
| Accounts | Several local accounts on one PC share the same Omnex data (F5 not built). | — |
| Sync server | Runs on the owner's PC. Sync between computers needs that PC on with Docker and Tailscale running. Backups run nightly at 2:30 AM into `selfhost/backups`; copy them to another drive with Server → Backups → Second copy. Restores stop on real errors; backups aren't yet in per-database pg_dump format (SRV-15). | VPS later |
| Accounts | Local accounts (made while the server was unreachable) don't move to the cloud by themselves. Use Settings → Account → Sign in to cloud. They can't be reset by email. | — |
| Automation | A task with an unknown outcome needs a person to check it, by design. | — |
| Looks | About 1,200 lines of unused layout CSS (Bento, Synthwave, Orbit, Workbench) remain; they share class names with live CSS (UI-28). | Remove after a visual check |
| Updates | The signing key has no password. | Add a password before public release |
| Installer | Not code-signed with an Authenticode certificate, so SmartScreen warns on first install. | Before public distribution |
| Legacy | `N:\Claude-Auto-Resume\State\current_task.json` is 113,726,588 bytes; the cause is unknown. | Release 3.1 |
| Dev | In `tauri dev`, Vite hot reload during a stream logs "Couldn't find callback id". The message row is still finalized. | Dev-only, harmless |
| Dev | A dev build using the real data folder focuses the installed Omnex if it's running (one Omnex at a time); set OMNEX_DATA_DIR to run both. | By design |
