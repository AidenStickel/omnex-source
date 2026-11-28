# Project context (AI handoff)

Read this file, CLAUDE.md, the latest DEVELOPMENT_LOG.md entry and docs/roadmap.json before continuing.

## Resume here (updated 2026-11-28 after 4.8.0)

1. **First:** run `scripts\handoff-status.ps1` and read `STATUS.md` (live facts: published version, uncommitted files, server health).
2. **State at handoff:**
   - Published: **4.8.0** (Local AI Center, GitHub page + skills, multiple connected accounts) on 2026-11-28 at 2:09 PM PT, by a parallel session. The live feed lists Windows + both Macs.
   - Two sessions worked on this repo at the same time on Nov. 28. Before editing, run `git fetch` and `scripts\handoff-status.ps1`, and don't run two sessions on the repo at once.
   - The roadmap PDF no longer prints a "BUILT 2026-11-27" date label (committed in d5559ec with the handoff tools). Nothing else was uncommitted at handoff.
3. **Next steps the owner will probably ask for:**
   - First-use checks of 4.7/4.8 in the installed app on the PC and the Mac.
   - Next roadmap release: **4.9 Usage and cost** (the owner has no preference among 4.9, 5.0 Developer studio, 5.2 Mobile).
   - Leftovers: F5 (separate data per local account), F11 (beta channel), F18 (files over 50 MB). Paid signing is declined for now.
4. **Working style the owner expects:**
   - A text progress bar + ETA in every update.
   - Ask clarifying questions as popups.
   - Responses start with Purpose + EX (org rule).
   - American English, plain words.
   - Ask before publishing a release.

## Current work (2026-11-28)

Omnex 4.8.0 is being prepared after published 4.7.2. The user approved the Local AI Center and added GitHub integration, imported skills, and multiple connected GitHub/Claude/ChatGPT accounts. This is Omnex, not NestEgg. Release completion/publishing status must be checked in DEVELOPMENT_LOG.md and GitHub; a source version alone does not establish publication.

## Architecture and release process

- Tauri 2, React 19, TypeScript and Vite; plain CSS, six desktop layouts. Navigation uses page state in App.tsx and Sidebar.tsx.
- Rust backend, rusqlite migrations. Schema v10 adds device-local connection_accounts, connection_limits and github_skills.
- Existing settings/projects/chats sync through the user's self-hosted Supabase. New account profiles, credentials and skills do not sync. Database backups include their metadata/instructions, never OS-vault tokens or CLI auth files.
- Public installers: AidenStickel/Omnex. Private source: AidenStickel/omnex-source (origin). Windows built locally; Mac Apple Silicon/Intel built by .github/workflows/macos.yml on a version tag. Updater artifacts are signed locally. Never commit signing keys.
- docs/roadmap.json is the release plan; regenerate docs/Omnex_Build_Roadmap.pdf with node docs/build-roadmap-pdf.mjs. Do not maintain a second roadmap in prose.
- Required checks: npm run build, cargo test and cargo clippy --all-targets in src-tauri.
- Never write N:\Claude-Auto-Resume, the live legacy project.

## 4.8 implementation

- local_center.rs: loopback-only runtime APIs, model list/load/unload, bounded responses, background downloads with Ollama cancellation, benchmark and RAM sampling. LM Studio uses native API v1 and supports an optional OS-vault API token. Download monitoring lasts up to 12 hours.
- local_server.rs: installed CLI detection, shell-free server control, current-session ownership tracking, saved speed/resource profiles. A server already occupying the port is not adopted/stopped.
- github.rs: fixed api.github.com origin, no redirects, bounded requests, paginated repositories, directory/file browsing, branch creation and optimistic file commits. expected_login binds commits to the identity reviewed by the user. 512 KB UTF-8 file limit.
- Skills: only SKILL.md text is imported (32 KB per skill, 100 installed, 64 KB enabled total). Import verifies the reviewed blob SHA and disables the imported revision. Context assembly obeys enable/local-only settings. No scripts, dependencies, MCP servers or model weights are installed.
- accounts.rs: named token credentials in OS keyring; separate connection-accounts/<UUID> CLI homes. Claude uses CLAUDE_CONFIG_DIR; Codex uses CODEX_HOME with file credential storage in that isolated directory. Official CLI login handles browser authentication. Default preserves existing credentials/sign-in. Removing CLI metadata intentionally preserves its history/auth directory.
- Account selection is manual. A request guard covers streaming and Multi-AI one-shot calls. Named-account usage limits use a device-local table; default account limits retain their existing sync behavior. Imported default CLI transcripts do not overwrite a selected profile's limit state.

## Verification limits and follow-up

Live account sign-ins require the owner to finish the provider browser flow. No new real accounts were signed in for testing, and no real GitHub repository was edited by the UI tests. UI tests use mocked IPC; Rust tests include real loopback HTTP fixtures. Runtime GPU allocation is not full GPU utilization/capacity/temperature. Native GPU telemetry expansion, GitHub issues/PR management and a full local IDE remain future work. Model profiles store existing speed/resource presets rather than arbitrary per-model parameter overrides.

## User preferences

Give progress bars and honest ETAs. Continue autonomously through authorized implementation and checks. Single user; self-hosted server on this PC/Tailscale. Keep default Omnex Dark, intro, current encryption scope, and the unconditional Exit button. Do not add team/public-product features unless requested.
