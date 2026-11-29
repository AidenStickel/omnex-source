# Known bugs and limitations

| Area | Issue | Plan |
|---|---|---|
| Chat | Real providers were verified against the documented wire formats and a local fake server only. No live Claude or OpenAI key has been tested from this machine. | Test with real keys |
| Chat | PDF attachments are not supported yet; only text, code and images are. | 4.x |
| Split view | Both panes stream independently, but there is no "send to both" yet. | Feature 43/44, release 4.8 |
| Context | Token counts before sending are estimates (about 4 characters per token). Reported usage comes from the provider. | — |
| Knowledge | Chat context retrieval uses keyword search (FTS). Meaning search is in the Knowledge tab and needs a local Ollama embedding model (`ollama pull nomic-embed-text`). | Use embeddings in context (4.x) |
| Knowledge | The embedding model can only be changed through the `kb.embedModel` setting. | Settings UI |
| Pricing | Only Claude prices are built in. Other cloud models need a price entered in Settings before they count toward the budget. | — |
| Automation | Tasks run one at a time, by design. | — |
| Usage limits | When a provider does not state its reset time, Omnex waits an estimated 60 minutes and labels it "estimated". | — |
| Computer actions | Windows Settings can only be opened, not changed. File actions need a granted folder. Commands time out after 60 s. | By design |
| Session Sync | Only local Claude Code and Codex sessions sync. claude.ai and ChatGPT web chats are cloud-only, so use Import for those. | — |
| macOS | The build is unsigned and has not been tested on a real Mac. Computer actions on Mac use /Applications and zsh. In-app Mac updates need the signing secret in GitHub. | Test on a Mac |
| Phone app | Android only (APK, signed with this PC's debug key like NestEgg). It needs Tailscale on the phone (or home Wi-Fi for the live link), and one computer must be the host (Settings → Omnex Mobile). Queued tasks need Automation on and dry run off on that computer. | — |
| Phone app | Without the live link, chats go through the sync server: no streaming, and the reply appears a few seconds after the PC finishes. Statistics and models then come from snapshots the PC publishes every 10 minutes (status every minute). | By design |
| Phone app | The live link has been tested end to end with a local HTTPS server and the PC-side serve test, but not yet from a real phone to the real PC. Windows may ask to allow Omnex on private networks the first time. | Test on the phone |
| Phone app | Push notifications need the ntfy app on the phone and `selfhost\ntfy-setup.ps1` run once on the PC. They only arrive while the phone is on the tailnet. | — |
| Phone app | Chat attachments (images, files) and voice aren't on the phone yet. | 5.6+ |
| Updates | "Update all devices" makes other computers install only while Omnex is open on them, and only once that version is on GitHub. Phones always need you to tap Install (Android rule). Devices on 5.4 or older don't report their version until they're updated once by hand. | By design |
| Phone app | In-app updates need "Install unknown apps" allowed for Omnex the first time; Android shows that prompt. | — |
| OmniRoute | Switched off for now (owner's request). Bring it back by removing it from DISABLED in src-tauri/src/providers/mod.rs and src/lib/installCatalog.ts, and OMNIROUTE_ENABLED in LocalModelsPage. | Later |
| Push-to-talk | Local speech needs a whisper.cpp server running on the PC (Settings → General → Push-to-talk). The first use may ask for microphone permission; not yet tested on the owner's PC. | Test |
| Images | Local generation needs Stable Diffusion WebUI or Forge started with --api; cloud needs an OpenAI key. Cloud image cost isn't added to the budget yet. | 5.7 |
| Documents | PDF export uses the print window ("Save as PDF"). Word export keeps headings, paragraphs and bullets but not bold/italic. | Later |
| Phone notifications | Android runs background checks about every 15 minutes, so alerts can arrive up to ~15 min late while the app is closed. | By design |
| Workflows | Steps in parallel branches still run one at a time (the queue runs one task at a time). | By design |
| Looks | Looks 1–3 change colors, fonts and shapes; their alternative layouts from the roadmap PDF aren't used (owner's choice). | — |
| Installs | Omnex only detects software and opens official download pages; it doesn't install anything itself. Some tools need an Omnex restart before they're detected. | By design |
| Local AI | The popular Ollama list was checked on 2026-11-29 and doesn't update by itself; Hugging Face search is live. | Refresh with each release |
| Usage alerts | Only Claude Code, Codex and API keys are detected. The claude.ai website and the ChatGPT app can't be read. | By design |
| Usage alerts | "Low usage" needs rate-limit headers (Anthropic/OpenAI APIs). Subscription plans only report when they're out. | — |
| Multi-AI | Multi-AI answers appear when each step finishes (not streamed); Stop applies between steps. Presets can't add brand-new providers. | Later |
| Updates | No beta channel yet. Rollback = install an earlier version from GitHub (Settings → Updates → Previous versions). | — |
| Accounts | Several local accounts on one PC still share data (F5 not built). | — |
| Cloud sync | Not yet tested against a live Supabase project. | Test after setup |
| Cloud sync | Chats and settings are protected by row-level security and encryption at rest, but are not end-to-end encrypted. Only API keys and tokens are. | Option: encrypt everything with the passphrase |
| Cloud sync | Deleting an API key on one PC does not delete it on the others; adds and changes do sync. | 4.6.x |
| Cloud sync | A PC whose data belongs to one account can't sign in to a different account. | Add "start fresh" |
| Cloud sync | Files over 50 MB are not uploaded (Supabase free-tier limit). | — |
| Accounts | The built-in server is the owner's Tailscale address. Computers outside that tailnet fall back to local accounts. | Public server if shared with others |
| Sync server | Runs on the owner's PC. Sync between computers needs that PC on with Docker and Tailscale running. Backups run nightly at 2:30 AM into `selfhost/backups` (same drive). | Copy backups off the PC; VPS later |
| Accounts | Local accounts (made while the server was unreachable) don't move to the cloud by themselves. Use Settings → Account → Sign in to cloud. They can't be reset by email. | — |
| Accounts | Several local accounts on one PC share the same Omnex data. | — |
| Automation | A task with an unknown outcome needs a person to check it, by design. | — |
| Themes | Aurora's frosted glass uses `backdrop-filter`, which costs GPU on low-end laptops. Use "Reduce transparency". | — |
| Updates | The signing key has no password. | Add a password before public release |
| Installer | Not code-signed with an Authenticode certificate, so SmartScreen warns on first install. | Before public distribution |
| Legacy | `N:\Claude-Auto-Resume\State\current_task.json` is 113,726,588 bytes; the cause is unknown. | Release 3.1 |
| Dev | In `tauri dev`, Vite hot reload during a stream logs "Couldn't find callback id". The message row is still finalized. | Dev-only, harmless |
