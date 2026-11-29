# Project context (AI handoff)

Read this file, CLAUDE.md, the latest DEVELOPMENT_LOG.md entry and docs/roadmap.json before continuing.

## Resume here (updated 2026-11-29: Claude took over from Codex)

00. **Latest (2026-11-29, Claude account 2):** Codex is stopped; Claude owns 5.0/5.2 now. Owner decisions: **ship 5.0 and 5.2 together** (one release), phone reaches the PC **via the self-hosted Supabase sync server over Tailscale** (phone needs Tailscale), owner tests the APK **on their own Android phone**. Publishing is authorized; gh is signed in as AidenStickel (admin on both repos) and the signing key is present. 5.0 Studio progress: the staged Codex files are already in the repo (identical); added a real line diff in the review dialog (`src/lib/lineDiff.ts`), Git view refresh after stage/commit, `check_unchanged` stale-file guard, and tests for stale files and a real temp-repo commit with a failing hook that must not run. 142 Rust tests pass, build passes, clippy has only the old portability warning. Studio UI was not yet checked in a browser preview. Next: preview-check Studio, then build 5.2 Android (Flutter) + desktop queue pickup, then release both. Also made `docs/Omnex_Vision_Roadmap.pdf` (150 ideas, 10 designs, updates guide; source in `docs/vision/`, rebuild with `node docs/vision/build-vision-pdf.mjs`). It's a menu of ideas, not the plan; roadmap.json is unchanged.

0. **Earlier owner request:** complete OmniRoute, 5.0 Developer Studio and 5.2 Mobile, then publish. Publication is explicitly authorized. OmniRoute 4.10.0 is published for Windows, Apple Silicon Mac and Intel Mac at https://github.com/AidenStickel/Omnex/releases/tag/v4.10.0. Tag v4.10.0 points to 174970f; successful Mac workflow 46226538844. All three updater signatures and the public three-platform manifest verified. Live installed 3.8.54 returned 426 models on an isolated test port and stopped cleanly. Frontend plus 137 baseline tests and new endpoint regression passed; clippy has only existing portability warning; six-layout mocked UI regressions passed. Roadmap duplicate Cost Extras ID corrected to N31. Next: finish 5.0 Developer Studio and 5.2 Mobile, then publish verified releases. User chose Android downloadable APK. Official Android command-line tools installed with checksum verification; license status still needs recheck. Uncommitted studio.rs/lib.rs are unfinished 5.0 work; staged newer studio.rs in Codex work/omnex-next includes review/preview/tests not yet copied.

1. **First:** run `scripts\handoff-status.ps1` and read `STATUS.md` (live facts: published version, uncommitted files, server health).
2. **State at handoff:**
   - **4.9.0 Usage and cost** is built, committed and tagged. STATUS.md shows whether it's published; publishing needs the owner's OK.
   - 4.8.0 was published by a parallel session on Nov. 28, 2026.
   - Run `git fetch` first: two sessions have worked on this repo at the same time.
3. **Next steps the owner will probably ask for:**
   - Publish 4.9.0 if it isn't published.
   - First-use checks in the installed app.
   - Next roadmap release: 5.0 Developer studio, 5.2 Omnex Mobile, 5.5 Orchestration, 5.8 Desktop assistant or 6.0 Ecosystem (the owner has no stated preference).
   - Leftovers: F5 (separate data per local account), F11 (beta channel), F18 (files over 50 MB).
   - Price list: `src-tauri/src/price_catalog.json` was checked Nov. 28, 2026. Gemini 4 Carbon/Argon prices rise Dec. 1, 2026, so refresh the list before relying on it.
3b. **Requested for the next update (2026-11-28): OmniRoute integration.** Part 1 (the provider + optional key) is done and unreleased; see the newest DEVELOPMENT_LOG entry for what's left.
   - Source: `N:\Downloads\omniroute-main.zip` (the owner linked github.com/ChrisCompton/omniroute; the zip is diegosouzapw/OmniRoute v3.6.1, MIT).
   - What it is: not a skill but a full AI gateway server (Next.js/TypeScript, ~2,200 files). It exposes one OpenAI-compatible endpoint (`http://localhost:20128/v1`, `API_KEY_SECRET` in .env) that routes to 60+ providers with "combos", automatic fallback and free/low-cost models. It also has an MCP server and A2A. Install: `npm install -g omniroute` then `omniroute`, or Docker.
   - **Recommended plan (Option A, small):**
     - Add an "OmniRoute" provider to Omnex: OpenAI-compatible, default endpoint `http://localhost:20128/v1`, optional key in the OS vault. That means a ProviderDef entry in `src-tauri/src/providers/mod.rs` + `security::CREDENTIAL_PROVIDERS` + an icon in `ProviderIcon.tsx`.
     - Let the Local AI Center (local_server.rs) detect, start and stop the installed `omniroute` CLI like other local servers, and show its health.
     - Price as $0 unless the user sets prices.
   - Don't vendor or port OmniRoute's code (too big; a separate server is cleaner).
   - Extract the zip only into its own empty folder and don't run its scripts. Install it only through npm, with the owner's OK.
   - **Caution to tell the owner:** some OmniRoute "free" providers reuse consumer subscription logins or pool accounts to avoid rate limits, which may break those providers' terms. Omnex should only connect to the gateway; the owner chooses which upstream providers to enable.
4. **Working style the owner expects:**
   - A progress bar + ETA in every update.
   - Questions as popups.
   - Purpose + EX at the top of every reply.
   - American English.
   - Ask before publishing.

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
