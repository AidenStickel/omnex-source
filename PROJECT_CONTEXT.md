# Project context (AI handoff)

Read this file, CLAUDE.md, the latest DEVELOPMENT_LOG.md entry and docs/roadmap.json before continuing.

## Resume here (updated 2026-12-05: 5.12.0 published on every platform)

**5.12.0 "Massive Hotfix Update" is published on every platform**: Windows (installer, .sig, signed portable copy), both Macs (tag run 47534194599, Apple silicon job re-run), Omnex-Mobile.apk 5.12.0+27 and the server kit (tag v5.12.0 → df36e5f). latest.json lists windows-x86_64, darwin-aarch64 and darwin-x86_64. All 317 audit findings handled (291 fixed, 24 partial, 1 needs the owner's phone, 1 deferred); see docs/Omnex_5.12_Massive_Hotfix_Update.pdf. **On main, not released:** 678fe1f makes new chat messages always sort after earlier ones (the cause of the Apple silicon test race); it ships with the next release. **Next:** the owner's open decisions from the 5.12 log entry (USE-33, USE-29, CORE-24, CHAT-27, CHAT-29, CODE-37, CORE-19) and the next update's scope. Cleanup when convenient: the fixer worktrees (.claude/worktrees/agent-*), N:\CodingStuff\omnex-fix-512 (branch fix/5.12, merged) and N:\CodingStuff\omnex-fix-target.

**5.11.1 is published.** The owner asked to fix everything the 5.12 audit found ("Yes, fix everything"; publishing 5.12 still needs the owner's OK). The audit is done and committed: 317 findings (4 critical, 45 high, 146 medium, 122 low) in docs/audit-5.12/findings/*.json, docs/audit-5.12/AUDIT.md, docs/Omnex_5.12_Audit_Complete.pdf; lead-confirmed items in docs/audit-5.12/verified.json. The fix rules are in docs/audit-5.12/FIX-SPEC.md (commit 0ffa7e9). **Next:** start the fixers, one per area in its own worktree (core+automated, browser, usage-automation, shell-ui, chat-core incl. UI-05, code incl. MOB-14, server-sync, mobile), each writing docs/audit-5.12/fixes/<area>.json; then merge, run npm run build / cargo test / clippy / flutter analyze+test, live-test on a test copy (dev server on port 1430, OMNEX_DATA_DIR), bump to 5.12.0 with notes, and ask the owner before publishing (Windows first). The first launch of the fixers failed with an empty tool error before the owner paused the PC; nothing was changed by it. Disk: build folders are large (main src-tauri/target/debug is 38 GB, N: had 73 GB free) — fixers build with CARGO_INCREMENTAL=0 and CARGO_PROFILE_DEV_DEBUG=0.

### Earlier: 5.11.1 published, Windows first

**5.11.1 Easier extension install is published** (tag v5.11.1 → 024f0e4; Mac run 47512821528; Windows, both Macs, APK 5.11.1+26 and the server kit): Browser → Setup walks through Developer mode → Load unpacked, because browsers won't open chrome://extensions for other programs. The owner can install the extension from %APPDATA%\com.omnex.app\chrome\extension.


**5.11.0 Omnex in Chrome is published** (tag v5.11.0 → 2bf1acc; Windows first, then Omnex-Mobile.apk 5.11.0+25 and the server kit; both Macs from Mac run 47510545941 (main e5ca340, a macOS-only test fix)). The Omnex browser extension (extension/, Browser page, Do it in the browser, Code-session browser tools, phone screen), the Server page with Docker and Tailscale inside Omnex (five looks, Tabbed Console default), live sync of Claude/ChatGPT chats and Code sessions, the Refresh button, and the Code start screen in the Chat look. Release rule from now on: Windows first (memory feedback-windows-first). Next: the owner installs the extension (Browser → Setup → Install, Developer mode, Load unpacked), tries native messaging in real Chrome, and checks claude.ai/ChatGPT sync and the Docker/Tailscale actions on the real server; the owner's picks from docs/Omnex_Page_Layouts.pdf and the 20 feature ideas decide the next update.

### Earlier: 5.10.1 (2026-12-04)

**5.10.1 Skills and connectors per project is published** (tag v5.10.1 → 90c7ec6; Mac run 47494918510; Windows, both Macs, Omnex-Mobile.apk 5.10.1+24 and the server kit). Skills and connectors per environment (src-tauri/src/code/tools.rs, the plug panel on the Code page, "One project only…" in the skills store). Plan task 5 (pull request with a failing check fixed by the agent) passed live on the private scratch repo AidenStickel/omnex-pr-check, which still exists (the gh token can't delete repos). Coding score: 8.9 proven live, 9.1 if the phone-only and server-PC parts work. Next: the owner tries coding from the phone (task 7), a session on the server PC and connectors off with a real connector; optional: add 5.10.1 to the public README (owner's OK). Then 6.0 Platform and intelligence.

### Earlier: per-project skills and connectors built (2026-12-04)

Built and tested on main before the 5.10.1 release; see the DEVELOPMENT_LOG entry "Closing the coding 9.1 gap".

### Earlier: 5.10.0 release (2026-12-04)

**5.10.0 Coding cockpit is published** (tag v5.10.0 → 80514f2; Mac run 47413943175; public README 8e83819). The Code page (agents in your projects, worktrees, review, pull requests, run/test, keep going, phone), environments with Claude Code / Codex sync, and the shared Chat/Code side panel with the big Menu button (default look 7 + menu 10; all ten in Settings → Appearance). See DEVELOPMENT_LOG for what was and wasn't verified live. Next: the owner tries a real pull request with CI (task 5) and coding from the phone (task 7); then 6.0 Platform and intelligence.

**5.9.0 Every AI, every account is published on every platform** (tag v5.9.0 → 33acba8, Mac run 47305267720; public d201cf8 adds the share viewer docs/s.html and the Office pane docs/office/taskpane.html). Next: the owner tries the parts only they can sign in to: Slack inside Omnex, Google Drive (create the OAuth client in Settings → Google Drive), ChatGPT pictures (sign in on the ChatGPT page, then Save picture), the Office add-in (Settings → Office), and the phone AI download on the real phone (never run on a device here). Optional: fix the garbled arrows in the published 5.8.5 release notes (owner's OK needed). Then 6.0 Platform and intelligence (docs/roadmap.json).

**5.8.5 Pay what you want is published on every platform** (tag v5.8.5, Mac run 47266096677). Download page live at https://aidenstickel.github.io/Omnex/. Waiting on the owner: GitHub Sponsors link, a download banner pick (docs/Omnex_Download_Banners.pdf), a GitHub makeover pick (docs/github-makeover, node docs/github-makeover/serve.mjs), and OK for repo Website / release-notes banner. Then 5.9 Every AI, every account.

**5.6.7 Aurora Glass default + glass ring logo + constellation intro + feedback** is published on every platform (tag v5.6.7 → c392126, Mac run 46413452998; 5.6.6 was never published). README overhauled after release (public d6388b9: transparent WebP logo intro, three new brag videos, bigger comparison table; scripts in docs/readme-intro). The phone app's in-app header still has the old mark (mobile/assets/omnex-mark.png): swap it in 5.7. Social: docs/social (kit, 4 reels, all 4 posted on @omnexapp). **5.6.11 (live plan meters every second, live token/context tracker for Claude Code + Codex in the menu/chat panel/Usage page, account switch refreshes everything, Settings search + collapsible categories, collapse button by the logo, Messages hidden) is published on every platform** (Windows, both Macs, APK 5.6.11+14, server kit). Before it, **5.6.10 (multiple Claude/ChatGPT/GitHub accounts on one Accounts page, account switcher, new look: colored-spaces menu, workspace switcher with Local workspace offline, live usage in the menu, avatar chat list, animated new-chat logo, solid panels by default) is published on every platform** (Windows, both Macs, APK 5.6.10+13, server kit). 5.6.9 was Windows-only; the owner ended that rule, so releases are full again. **5.8.1 (the account in use follows Claude Code / Codex activity, not just the Omnex selection) is published for Windows + Android + server kit (tag v5.8.1 → a2fe4bd); Mac published too. Next: 5.8.2 Phone and polish. **5.8.0 (Claude and ChatGPT in Omnex: Artifacts, Canvas, versions, thinking, temporary chats, About you, styles, follow-ups, deep research, images, voice mode; agents: approve from Omnex, agents list + Replay, connectors, shared memory, status line; What's New tour) is published for Windows + Android + server kit (tag v5.8.0 → 40dcfad). Mac: if not yet done, `scriptspublish-mac.ps1 -Version 5.8.0 -RunId 46706263718` after that run succeeds (first attempt had no macOS runners). Next: 5.8.1 Phone and polish in docs/roadmap.json (phone parity N107, phone device updates N50, data-analysis sandbox N60, release channels N108, account health N110), then 5.9 Every AI, every account. **5.7.1 (Carbon Pro default theme replacing Aurora Glass, line icons, Edit workspace, live usage for every account) is published on every platform** (tag v5.7.1 → bbed14c). Next: 5.8 per the owner's swap: Agents and control + all Claude/ChatGPT features (memory omnex-decisions-5-8-swap, omnex-decisions-claude-chatgpt) + a What's New guided tour; Every AI, every account becomes 5.9. **5.7.0 Live foundation is published on every platform** (dashboard widgets, usage history + event bus, live telemetry/hooks/notify with one-click connect, Inbox, pace/forecasts/alerts/value/GPU/voice credits/export on Usage, ElevenLabs Voice Studio, version switcher + GitHub downgrade; tag v5.7.0 → b4657c6). Next: 5.8 "Every AI, every account" in docs/roadmap.json and docs/Omnex_Roadmap_5.7_to_6.0.pdf. Older note: the big 5.7 update the owner queued in docs/roadmap.json (N50–N66): phone device updates, live Claude/ChatGPT usage, multi-select delete, and the chosen Claude/ChatGPT features (Artifacts + Canvas, Memory + About you, chat basics first).

0000000000. **5.6.5 new look + Continue where you left off** is published on every platform (Windows, both Macs, APK, server kit; tag v5.6.5 → 0801c6e, Mac run 46399738254). GitHub Actions billing is fixed, so normal releases work again; the local builds\ folder rule has ended. Next: owner tries the new look and Continue in the real app (only tested with mocked data); then 5.7 Orchestration per docs/roadmap.json.

000000000. **5.6.4 Installs (Apps / AI models / AI skills)** is published for Windows + APK + server kit (tag v5.6.4 → a40941c). **Macs are missing for 5.6.3 and 5.6.4** (GitHub Actions billing). After the reset on 2026-12-01: `gh run rerun 46394548342 -R AidenStickel/omnex-source`, then `scripts\publish-mac.ps1 -Version 5.6.4 -RunId 46394548342` (5.6.3 Mac can be skipped; Macs jump to 5.6.4). Next: owner asked to build the Overview command center + every page in the new design (mockups in docs/overview-chat-looks and docs/store-style-pages).

00000000. **5.6.3 Installs store** is published for Windows, APK and server kit (tag v5.6.3 → 1471b5f). **Mac is missing**: GitHub Actions billing blocked run 46384409342. Once the owner fixes billing: `gh run rerun 46384409342 -R AidenStickel/omnex-source`, wait for success, then `scripts\publish-mac.ps1 -Version 5.6.3 -RunId 46384409342`. 36 integration ideas: docs/installs-integration-ideas.txt. Until 2026-12-01 (Actions reset) keep every new build in `builds\<version>\` (gitignored; README.txt there), not only on GitHub.

0000000. **5.6.2 Hugging Face store** is published (Windows, both Macs, APK, server kit; tag v5.6.2 → e3dc33e, Mac run 46374827074; hashes match). Search Hugging Face in Browse models is a live store (look C) plus a separate huggingface.co window the store follows. Next: owner tries the Hugging Face window in the real app (not tested live). Idea PDFs still uncommitted.

000000. **5.6.1 Support Omnex link** is published (Windows, both Macs, APK, server kit; tag v5.6.1 → 784252d, Mac run 46361318495; hashes match). PayPal link in desktop Settings > About and phone Settings, plus the public README. Idea PDFs (Next Chapter roadmap, 200 new ideas) are built but uncommitted; roadmap.json unchanged.

00000. **5.6.0 teams, documents, images and research** is published (Windows, both Macs, Omnex-Mobile.apk, Omnex-Server-Kit.zip; tag v5.6.0 → 6272fd1, Mac run 46293472649; installer SHA256 7e913dd9… matches; APK 81af5947… matches GitHub digest). Next: owner tests on real devices (push-to-talk mic permission, images, phone widget/notifications/photos); then 5.7 Orchestration polish or the owner's next request. Decisions: memory omnex-decisions-5-6; build whole updates (feedback-whole-updates).

0000. **5.5.0 Simpler, organized Omnex** is published (Windows, both Macs, Omnex-Mobile.apk, Omnex-Server-Kit.zip; tag v5.5.0 → d5bd217, Mac run 46270920828): simple/Advanced mode, hubs, Settings tabs, looks 1–3, private server guide + server kit, Docker opens with Omnex, update-all-devices, phone Settings + in-app updates, OmniRoute switched off (providers::DISABLED). Owner's 24 layout answers: memory omnex-decisions-5-5. If sync shows 502, Docker Desktop on the server PC isn't running.


000. **5.4.0 Omnex Mobile 2.0 is published** (Windows, both Macs, Omnex-Mobile.apk). Phone: Home, Chat (live link streaming or sync relay), Stats, Tasks, PC control, push via ntfy. Screenshots of the real phone screens: docs/mobile-2.0/. Next: the owner tests the APK on their phone with the PC on 5.4 (host on, Live link on, ntfy set up); then the Solid Ground items (off-site backup copy; a safe plan for the signing-key password, never change the key) or 5.5 Orchestration. The undo script also covers 5.4 (release + ntfy container).

00. **Latest (2026-11-29, Claude account 2): 5.2.0 = 5.0 Developer Studio + 5.2 Omnex Mobile + Installs page + Local AI model browser + AI Chat/Multi-AI merged.** Tag v5.2.0 (source commit 2026643). Release status: see STATUS.md and the newest DEVELOPMENT_LOG entry (do not infer from version numbers). APK: Omnex-Mobile.apk attached to the release (debug-key signed like NestEgg; build with `flutter build apk --release` in mobile/, `kotlin.incremental=false` is required because N: and the pub cache on C: differ).
   - **Undo option the owner asked for:** `scripts\undo-claude-account-2.ps1` restores the exact pre-session state (e26c462 + Codex's uncommitted Studio files + original memory) from branch `backup/before-claude-account-2` (also on origin). It archives the undone work to `archive/claude-account-2-<time>` first. Flags: `-AlsoRemoveRelease` (delete v5.2.0 release + tag), `-AlsoResetGitHub` (force-push origin/main), `-RestoreDatabase` (puts back %APPDATA%\com.omnex.app\undo-before-5.2\omnex.db, a schema v11 copy taken 00:52 before 5.2; 4.10 cannot open a v12 database). Tested in a throwaway clone; byte-identical result.
   - **Owner decisions:** 5.0 and 5.2 ship together; phone talks to the PC through the self-hosted Supabase over Tailscale (no QR; built-in server is the default); Android only, tested by the owner on their phone; Android SDK licenses accepted with the owner's OK; the 10 redesign concepts are on hold (owner said no for now; when resumed, match docs/Omnex_50_Layout_Designs.pdf: real Omnex screens, hex logo, "Where the buttons are").
   - **Not verified live:** a real phone end-to-end run (needs the owner's phone + account); the desktop queue path is covered by Rust tests including a sync round trip. The owner's host computer currently has Automation OFF and global dry run ON, so phone prompts will wait until those change.
   - **Next:** owner tests the APK; then the vision PDF's design section redo (if asked) or 5.5 Orchestration.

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
