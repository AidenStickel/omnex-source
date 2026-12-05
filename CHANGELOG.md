# Changelog

## 5.12.0 (2026-12-05): Massive Hotfix Update
- Massive Hotfix Update: every one of the 317 problems the 5.12 audit found is dealt with: 291 fixed, 24 improved, across AI Chat, Code, the browser extension, Server and sync, usage and automation, the phone app, storage and security.
- Restore a backup from inside Omnex: Settings → Backups → Restore and restart. Your current data is saved as a backup first, and each computer now makes its own daily backup, even when Omnex lives in the tray for weeks.
- Private details for browser tasks (Browser → Setup): emails, phone numbers and similar details are swapped for placeholders before the AI sees them, and put back afterwards. Code sessions ask before acting on sites they didn't open.
- Refresh (the button, F5 or Ctrl+R) reloads your data without closing what you're working on: AI Chat, Code, Studio, the PDF reader, Documents and Notes stay as they are.
- Only one Omnex runs at a time: opening it again brings the running one to the front. If Omnex can't start, it now tells you why.
- Notices that were silently dropped (browser tasks, schedules, reports, budgets, files and more) now reach the bell and the Inbox. Emergency stop also stops browser tasks and stays on across your computers.
- Phone: a dropped live link is noticed and retried, photos up to 40 MB send, and approval notifications stay hidden on the lock screen.

Fixes:
- A crash inside one part of Omnex (for example a broken PDF) no longer closes the whole app.
- Links and Open in browser buttons work again.
- Documents always save into the right document, and a deleted document can't come back.
- Choosing Redact in the privacy check can never send your text as is.
- Merging a Code session refuses to merge into the wrong branch.
- Sync can no longer get stuck after an error; a stuck sync repairs itself when Omnex opens.
- Scheduled prompts and exports run on the computer that added them, not on every computer.
- Codex: Accept edits asks before commands, mode changes also change the sandbox, and a failed start no longer leaves a session stuck on running.
- Retry in AI Chat now checks the right message before sending again, and stopping deep research stops it.
- Discard on a Code session also closes its pull request (the confirm dialog says so).
- The Fully automatic option is gone; finished runs of repeating tasks older than 30 days are cleaned up.
- Security updates for the PDF and spreadsheet tools, and portable copies in the version switcher are now signature-checked.

The full list of every fix: docs/Omnex_5.12_Massive_Hotfix_Update.pdf.

## 5.11.1 (2026-12-05): Easier extension install
- Browser → Setup now walks you through installing the extension: Install copies it and shows its folder, then you paste chrome://extensions into the address bar, turn on Developer mode and choose Load unpacked (Copy path fills in the folder). A check turns green the moment the extension connects.
- Pick Chrome, Edge, Brave, Vivaldi or Opera to see that browser's own steps.

Fixes:
- Install no longer opens an empty browser tab. Browsers don't let other programs open their extensions page, so Omnex shows you where to paste it.
- A test copy of Omnex never takes the browser helper away from your installed Omnex.

## 5.11.0 (2026-12-05): Omnex in Chrome
- Omnex in your browser: install the Omnex extension from Omnex (Browser → Setup) into Chrome, Edge, Brave, Arc, Opera or Vivaldi. It talks to Omnex through native messaging, or through a paired local WebSocket if you prefer.
- Browser tasks: Claude or ChatGPT does tasks in your own browser with your sign-ins, in a purple Omnex tab group. Many tasks run in the background, and every step shows live on the Browser page and in the extension's side panel.
- Safety first: risky steps (send, post, delete, sign in) wait for your OK. Banks, health portals, government and adult sites stay blocked until you allow them one by one. A purchase shows the item, total and card before you approve it. The AI never types a password: you sign in, or your browser or password manager fills the login.
- Shortcuts: record a task once, edit the steps, save it as a / shortcut and chain shortcuts into bigger jobs. Schedules run browser tasks at set times, and page watching tells you when a page changes (a price drop, back in stock, a new post).
- Page tools and writing help: summarize a page or video, ask across several tabs, extract tables to Excel, CSV or Word, and translate a page in place. Select text anywhere to fix, rewrite, shorten or translate it; draft email replies in Gmail and Outlook; fill forms from your profile; type / for Omnex in any text box.
- Save the web into Omnex: pages and selections go to Notes, highlights come back when you return to a page, browsing memory is there if you turn it on, and the AI can search your browser history.
- From anywhere: Do it in the browser in AI Chat, browser tools for Claude Code and Codex sessions (open your app, click through it, read console and network logs), and start, watch and approve browser tasks from the phone. Voice in the side panel: push-to-talk, or talk and hear back.
- Server: one page for everything server related, with Docker and Tailscale run fully inside Omnex. Set them up, sign in, start and stop, see containers, logs, devices and backups, and track the server's health. Five layouts in Settings → Appearance; Tabbed Console is the default.
- Live sync: your Claude and ChatGPT conversations and your Claude Code and Codex sessions sync into Omnex with every message, so you can read them and carry on in Omnex with the full context.
- A Refresh button next to the logo (or F5) refreshes everything at once: sync, plan usage, AI status, sessions, installs, the phone link and the browser.
- The Code page opens with the AI Chat look: the logo, a greeting with your name and the same composer.

## 5.10.1 (2026-12-04): Skills and connectors per project
- Skills just for one project: the new plug button on the Code page (also in each environment's menu) opens Skills and connectors. Skills you add there load only in that project's Claude Code and Codex sessions. Your other projects don't see them.
- Add a skill folder, move one of your own skills into the project, or pick "One project only…" when you install a skill from the skills store. Project skills are kept in Omnex's data folder, so your repository stays untouched.
- Turn any of your skills or connectors off for one project. Omnex passes the switches to Claude Code and Codex each time a session starts there.
- Editing an environment keeps its switches, environment files carry them, and removing an environment removes its project skills.

## 5.10.0 (2026-12-04): Coding cockpit
- Code: a new page next to Chat where Claude Code and Codex work in your projects. Start a session, watch every reply, command and file edit live, and steer it with follow-ups. No terminal window needed.
- Environments: pick a folder or create one (name it and choose where on your PC), with optional environment variables. Choose environment sits in the top bar, like the Claude app.
- Omnex finds the projects Claude Code and Codex already use, adds the recent ones by itself (with Review and Undo), and keeps their sessions in sync. Bring any of them into Omnex and continue it, or export an environment to a file or open it in Claude Code or Codex.
- A worktree for every session: each one works on its own branch in .omnex/worktrees, so Claude Code and Codex can run at once on the same repository without clashing. When it's done: Merge, Keep as branch, or Discard.
- Pick how much each session may do: Ask, Accept edits, Plan or Auto (Auto only inside a worktree). In Plan, the agent's plan is a checklist you edit and approve before anything changes. Permission prompts show as Allow / Deny cards, in the Inbox and on your phone.
- Review: the full diff against where the session started, unified or side by side. Undo a file or a single change, comment on lines and send them all as one task, and commit with a message the AI suggests and you edit.
- Pull requests: push and open a draft pull request with an AI-drafted description you edit. It turns ready when every check passes; a failing check goes back to the same session to fix (three tries at most). Review comments reach the agent after you choose them. Merge asks first.
- Run and test: Omnex finds how to start and test each project. Run starts the dev server and shows the page in a preview pane; Tests shows the results, and Send the failure to the agent hands it over.
- Type @ to point the agent at files, folders, notes, chats or a web page. One editor keeps CLAUDE.md and AGENTS.md in step, with parts only one agent reads. Side chats fork a session without touching it.
- Keep going: when a plan or account runs out mid-task, Omnex offers to continue the same task on the other agent or another account, in the same worktree, with a summary of what was done (built by Omnex or written by AI). It asks first.
- A session board on Overview and in the Code sidebar, Code sessions in History (tagged Code), cost, plan use and context per session, notifications you choose (Settings → Code sessions), and a limit on how many run at once.
- Sessions on your always-on PC: run a session on the server PC and steer it from this computer or the phone. The phone shows every session with its live log and diff: approve, comment, merge or start a task.
- Chat and Code share a new side panel with one big Menu button that holds every page, so the panel shows your pinned and recent chats, or your environments and their sessions. Settings → Appearance has ten looks and ten menus; the default is Split Panel with the Icon launcher.

## 5.9.0 (2026-12-04): Every AI, every account
- More AIs: Groq, Grok (xAI), llama.cpp, Jan, GPT4All and any OpenAI-compatible server join Claude, ChatGPT, Gemini, OpenRouter, Ollama and LM Studio. Usage → AI status shows each AI's health, speed and room left, and the model picker marks a ★ Smart pick.
- Accounts that look after themselves: when an account runs low, Omnex offers the next one (rules by percent, project or time of day), with soft budgets per account and project.
- One history: every chat from every AI in History, with folders, tags and archive. Move a chat to another AI with a summary carried over. Ctrl K opens a command palette.
- The AI makes Word, Excel, PowerPoint and PDF files. Turn on Code & files in a chat and it runs code with charts and tables in a sealed sandbox. Attach PDFs and Office files; scanned PDFs are read as pictures.
- Share a chat or publish an artifact as a link (the content travels in the link; nothing is stored). Artifacts can ask the AI and keep their own data.
- The AI can drive Omnex's built-in browser: give it a task and watch it click, type and read pages, with its own model picker and a Stop button.
- Quick entry over any app: Ctrl+Alt+Space opens a small ask box anywhere, with an optional screenshot. Click the tray icon for live meters; a full-screen wallboard and mini mode are one click away.
- Pictures in any chat: ask for a picture and it appears, made by Stable Diffusion on this PC, your OpenAI key or a free online engine. Or make it in ChatGPT inside Omnex on your own plan and save it into the chat.
- Slack inside Omnex: sign in to Slack right in the app, with no tokens or setup, in the Omnex look, with search and AI summaries.
- Google Drive in Projects (Settings → Google Drive) and an Omnex pane in Word, Excel and PowerPoint (Settings → Office).
- Writing tools: fix, rewrite, shorten and translate, slash commands, export a chat to PDF or Markdown, scheduled prompts and exports, a weekly report, and all 24 dashboard widgets with saved layouts and a time range per widget.
- Creative studio: edit and upscale pictures, and make music and video with your own keys. Local tools: a live CPU, GPU and temperature monitor, model benchmarks, best-model picks and model updates.
- Documents: a PDF reader with highlights and notes, and search inside your files, with text recognition for scans.
- Phone: an AI that runs on the phone itself, with no PC or internet (Settings → Phone AI). Hand a chat between PC and phone, send files to your phone, and let the AI use your location and calendar (off until you turn them on).
- Two looks: Carbon Pro and Light. Other looks move to the closest one.

Fixes:
- Arrange menu: dragging pages to reorder the left menu works again, and ↑/↓ buttons move them too.
- Asking for a picture in a chat makes a picture instead of a drawing written in code.

## 5.8.5 (2026-12-04): Pay what you want
- Pay what you want: Omnex stays free for everyone. Settings → About has a new Support card with suggested amounts, One time or Monthly, Ko-fi and PayPal. Payment opens in your browser; Omnex never sees your card.
- A small corner card now and then (after a big update, at most every 60 days) mentions that you can support Omnex. It never blocks anything, and "I supported" or "Don't remind me" turns it off on all your devices.
- The Windows installer's welcome page says Omnex is free and links to Ko-fi. Automatic updates skip it.
- Phone: the same Support card in Settings and the occasional corner card on Home.
- New download page at aidenstickel.github.io/Omnex: pick your device, then pay what you want or download free.

## 5.8.4 (2026-12-03): Phone and polish
- Notes on every device: a new Notes page on Windows, Mac and the phone. Notes, checklists, pins and attached files sync live through your server. Start a chat from any note.
- Phone: Allow or Deny Claude Code's permission prompts from the app or straight from the notification, see the agents working on your PC and your plan meters, and update another computer from the phone.
- Phone: Share to Omnex from any app (save as a note or ask the AI), reply to a notification without opening the app, hold the mic to send a voice message, a new home-screen usage widget, and the Carbon Pro look.
- See the AI's reasoning: when a model shares its thinking (Claude Code, Codex, Claude API), it shows folded above the answer.
- AI Chat: type your next message while the AI is still answering; it sends when the answer finishes. Drop whole folders into a chat, and pictures you attach show a preview.
- Pick up where you left off: after a crash, restart or update a card restores what was open and reruns interrupted tasks, and Overview shows what changed since your last visit.
- Account health (Accounts → Health): sign-in state and expiry for each Claude and ChatGPT account, which account did the work this week, API key age and last use, and when each device last checked in.
- Usage guards: the tray shows each AI's usage and reset countdown, and Omnex warns when a limit is climbing unusually fast and says which session is using it.
- Sync watchdog: when your server can't be reached, Omnex says why (Docker stopped, server not answering, Tailscale sharing off) and repairs it in one click on the computer that runs it.
- Beta or Stable updates (Settings → Updates), opt-in crash reports with no message content, and start-up time and memory checked against budgets.
- Arrange menu: drag to reorder the left menu and hide pages you don't use. Smoother motion, with a Reduce motion switch.

Fixes:
- Add to my voices in the Voice Library shows Adding, confirmation or the error beside the voice, and is no longer blocked by a stale permission estimate.
- Thinking levels now work with the newest Claude models over an API key (they use adaptive thinking).
- The data-analysis sandbox moves to 6.0.

The in-app What's New tab reads `src/lib/changelog.ts`. Keep both in step.

## 5.8.2 (2026-12-02): Claude accounts on a Mac
- plan_usage::claude_keychain_service: a saved Claude account's sign-in on macOS is the keychain item "Claude Code-credentials-<first 8 hex of sha256(profile folder)>"; identity falls back to the folder's .claude.json; cli_sign_out deletes that item. Roadmap: Phone and polish is now 5.8.3.

## 5.8.1 (2026-12-01): the right account, live
- live_usage::mark_in_use / in_use_home: the account in use follows recent Claude Code / Codex activity (30 min), else the account selected in Omnex; plan_usage and telemetry active_account use it. Owner saw live tracking and analytics on the account they weren't using.

## 5.8.0 (2026-12-01): Claude and ChatGPT in Omnex, agents you can steer
- Chat: Markdown answers, Artifacts (artifacts.rs: sealed artifact:// preview with its own CSP), Canvas, edit + answer versions (migration 16: message_versions, conversations.temporary/about_off/thinking), thinking levels (Claude Code MAX_THINKING_TOKENS, Codex model_reasoning_effort, Anthropic thinking, OpenAI reasoning_effort), temporary chats (never synced: trigger guards), About you, styles + style_from_sample, follow-ups, quick model picks, drop/paste files, deep research, images in chat, voice mode, memory suggestions, What's New tour.
- Agents: approvals.rs (PermissionRequest hook, Approve from Omnex), agent_sessions + Replay (replay.rs) + Resume, status_line.rs, mcp.rs connectors hub, shared_memory.rs (CLAUDE.md/AGENTS.md block), habits.rs (habits, automation stats).
- Moved to 5.8.1: phone parity, phone device updates, data-analysis sandbox, release channels/crash reports, account health.

## 5.7.1 (2026-12-01): Carbon Pro theme, workspace editing, per-account live usage
- carbon.css replaces aurora-glass.css; Carbon Pro is the default and "aurora" settings fall back to it. Line icons: NavGlyph for the menu and quick tiles, and an icon font (src/assets/carbon-icons.woff2, Lucide outlines, ISC) mapped onto the emoji code points (docs/carbon-pro-looks/build-icon-font.cjs). Muted per-AI colors in Carbon.
- Edit workspace (name, initials, photo) stored as workspace.* settings (synced).
- live_usage: one tracker per account folder (this computer's sign-in plus every saved profile with logs), active first, recorded under each account. Telemetry: X-Omnex-Account header per Claude Code folder.
- ElevenLabs one-click connect, audio plays only on click, fewer usage notices (already on main since 5.7.0).

## 5.7.0 (2026-12-01): Live foundation, Inbox, Voice Studio, version switcher
- metrics.rs (event bus, once-a-second loop, metric_raw/min/hour history, data health), telemetry.rs (127.0.0.1 OTLP JSON receiver, Claude Code hooks, Codex notify, one-click connect), insights.rs (pace, reminders, alerts, subscription value, GPU/Ollama, ElevenLabs credits, export).
- Overview dashboard widgets (28), Inbox (N74) replacing Messages, Usage insight cards, AI colors, quick tiles, Ctrl+Alt+A, multi-select delete (N52), API value under answers, cache hit rate, log format alarm.
- elevenlabs.rs + Voice Studio page, ElevenLabs in Accounts and Connections, Read aloud in chat.
- versions.rs: version switcher with OMNEX_DATA_DIR test data and folder swap for older builds, downgrade from GitHub; releases now include a portable Windows exe.

## 5.6.11 (2026-12-01): Live usage every second, live token/context tracker, Settings search + categories
- plan_usage.rs: no 60 s cache. Codex is read each second (folder walked every 10 s; the newest file is re-read only when it changes). Claude's OAuth usage check is throttled per account: 5 s while Claude Code is active, 15 s idle, 2 s floor when forced, backoff up to 2 min on 429/5xx/offline with the last good reading kept. The frontend polls every 1 s (paused while hidden).
- live_usage.rs (new, command live_usage): incremental tracking of Claude Code (projects/**/*.jsonl message.usage, deduped by message id) and Codex (sessions/**/*.jsonl token_count deltas, turn_context model, model_context_window) for the active account dir: tokens today by kind, last minute, 30-minute series, models, sessions, current session context/window, streaming flag. Shown in the menu, the chat side panel and the Usage page (LiveUsage.tsx).
- lib/accountSwitch.ts: every Claude/ChatGPT switch (menu workspace switcher, chat account chip, Accounts, notification center) goes through switchAiAccount, which emits omnex:ai-account-switched so plan usage, live usage, account lists and the workspace card refresh at once.
- Settings: tabs replaced by collapsible categories (General, Appearance, Account/sync/server, Privacy & spending, Phone & devices, Updates & about, Data, Advanced) with search and Ctrl+F; compact cards. Big collapse button next to the logo; textareas are 12 px rectangles; Messages hidden.

## 5.6.10 (2026-11-30): Multiple AI accounts, Accounts page, new look (Windows-only build)
- AccountsPage.tsx (tabs GitHub / ChatGPT / Claude / Omnex Account): several Claude Code and Codex profiles (connection-accounts/<id> as CLAUDE_CONFIG_DIR / CODEX_HOME), identity read locally, per-account plan usage (plan_usage.rs account-aware, ai_accounts), sign in / sign out / rename / remove; GitHub tokens with @login. AccountChip next to the model picker. GitHub & Skills page removed from Developer.
- New look (owner's mix of docs/menu-chat-designs): colored spaces + quick tiles, WorkspaceSwitcher (accounts + Local workspace offline), MenuUsage bars at the bottom of the menu, chat list with AI avatar and short time (MenuExtras.tsx).
- Solid panels by default (ui.glassPanels), popups always solid; new-chat GlassRing animation (ui.logoAnimation, honors reduced motion); starter cards and Your AIs row removed; chat search at the top; transparent menu logo.

## 5.6.9 (2026-11-30): Live plan usage (N51), collapsible menu, two themes removed (Windows-only build)
- plan_usage.rs + components/PlanUsage.tsx: Claude plan usage from Anthropic's OAuth usage endpoint with Claude Code's sign-in (~/.claude/.credentials.json or the macOS keychain; read-only, never refreshed by Omnex), Codex plan usage from rate_limits records in ~/.codex/sessions. 100% windows become exact limits (limit_set). Cached 60 s, polled every 2 min. Shown on Usage, Overview and the chat side panel.
- Aurora Glass uses the full sidebar (glass panel) when expanded; Collapse menu row at the bottom of every sidebar; Ctrl+B also works on AI Chat.
- Removed the Orbit and Synthwave Command themes (CommandPanel.tsx, OrbitMenu.tsx); saved unknown themes fall back to Aurora Glass.

## 5.6.8 (2026-11-30): AI Chat toolbar (N67)
- ChatWorkbench.tsx + lib/workbench.ts + src-tauri/src/workbench.rs: toolbar (hide session rail, Terminal, Changes, Browser, Files, More) and one right-hand panel at a time, remembered per chat (omnex.chatPanels); shortcuts Ctrl+` / Ctrl+Shift+G / O / E / L.
- Terminal: portable-pty shell (PowerShell / login shell) streamed to xterm.js; closing happens off-thread (ConPTY close waits for drained output); shell exit detected.
- Changes: file_changes journal recorded by AI write_file actions and Developer Studio saves; diff, Git status/diff of the project folder, undo when the file is unchanged since.
- Browser: Tauri child webview (feature unstable), http/https only, no IPC for web pages.
- Files: chat attachments, changed files, project folder (chat.folder.<projectId>, native picker, added to allowed folders).

## 5.6.7 (2026-11-30): Aurora Glass, a new logo and intro (5.6.6 was built but not published; its changes are here)
- Aurora Glass default for new installs (settings DEFAULTS.theme; first launch persists ui.theme), ui.auroraLevel 1–3 (Frosted fog / Vignette / Muted mesh) as data-aurora-level + Settings → Appearance picker.
- GlassRing.tsx logo (owner's pick) in sidebar, rail, top bar, chat start; HexMark now renders it everywhere; app icons regenerated (tauri icon from src-tauri/icons/source-glass-ring.png) and copied to the Android app.
- Intro.tsx rebuilt: constellation → glass ring + OMNEX → greeting with the profile name (lib/greeting.ts).
- AI Chat start: greeting as the title, Pick up where you left off row (handoff_list + recent chats).
- FeedbackDialog.tsx + desktop::feedback_send: first name, email and message required; opens a filled-in email to the owner's fixed address in the user's email app.
- aurora-glass.css: the existing aurora theme (same id) rebuilt from look 03 in docs/theme-looks: glass on store parts, chat, dialogs; violet/teal accent; floating rail; reduce-transparency keeps panels solid. Rail chat layout gets three columns (redesign.css).
- lib/greeting.ts: time-of-day greeting with the profile's first name (or e-mail name) on Overview (title) and the AI Chat start screen.
- Design images only (not built): docs/chat-layouts (10 different chat layouts), docs/chat-start-variants (10 start-screen variations with the same middle).

## 5.6.5 (2026-11-30): New look and Continue where you left off
- handoff.rs: handoff_list (latest Claude Code/Codex sessions via session_sync parsers + imported exports), handoff_import (claude.ai / ChatGPT export .zip or conversations.json, trimmed copy in app data/handoff, 3,000 chats × last 40 messages), handoff_forget, handoff_context (carry-over brief: earlier one-liners + recent in full, ~10k chars). ContinueDialog.tsx; entry in the chat list and the Overview Continue widget.
- Overview command center (OverviewPage.tsx) and shared store parts (components/Store.tsx, redesign.css). PageBanner.tsx: store banner with live stats on every other page; old page titles hidden.
- AI Chat: chat list (Continue, Search Ctrl K, New chat Ctrl N, Pinned, Projects, date groups, usage card), pane header with chips and Ask another AI / Compare / Panel, rounded composer with model picker and Auto, centered start screen with starters and Your AIs, answer footer (Copy, Retry, votes, branch, memory, tokens), ChatSidePanel rebuilt (This chat, Context, Usage, Files, Queue) and shown in Simple mode too (◧ hides it).
- Collapsible main menu (« / », Ctrl+B, per device); AI Chat shows the menu as icons.

## 5.6.4 (2026-11-30): Installs: apps, AI models and AI skills
- Installs is its own hub (tabs installs / aimodels / skills); removed from AI & Setup. Tour steps updated.
- skills.rs: skills_search (skillsmp.com keyword API, category allowlist, 6 h in-memory cache, optional key in the keychain), skill_detail (GitHub contents API, depth 4, 150 files, 6 MB, path checks), skill_install (copies to ~/.claude/skills and/or ~/.codex/skills with a .omnex-skill.json marker; never overwrites unmarked folders), skill_remove (marked folders only), skills_installed, skill_open (skillsmp.com/github.com only).
- SkillsStore.tsx (Hugging Face store design): featured hero, domain chips, rows, Browse categories, results with Load more, Installed, skill page with SKILL.md, files, scripts warning and per-AI install. lib/skillsCatalog.ts: 12 domains / 63 categories snapshot.
- AiModelsPage.tsx: Hugging Face store + Popular for Ollama (store cards and model pages) + On this PC, Download to Ollama/LM Studio, download strip. Local models keeps runtime, tuning and benchmarks; ModelBrowser.tsx removed.

## 5.6.3 (2026-11-30): Installs store
- InstallsPage.tsx rebuilt as look 1 "Store home" (docs/installs-looks/): recommended-next hero (first missing item by level), progress, rows by the new installCatalog `category` (local, sync, coding), search, category filter, Hide installed, per-install page (unlocks, steps, command, tip, path). Same installs_status / installs_open commands; Omnex still never downloads anything itself.
- docs/installs-integration-ideas.txt: 36 integration ideas for future Installs cards.

## 5.6.2 (2026-11-29): Hugging Face store
- Browse models → Search Hugging Face (look C): hf_hub.rs adds hf_browse (allowlisted sort/task, GGUF filter, 4 MB cap), hf_model (quant sizes from blobs, split files summed, model card front matter stripped) and hf_open_window (top-level hf-browser window, no capabilities, on_navigation limited to huggingface.co/hf.co, other links go to the system browser, emits omnex://hf-nav).
- HuggingFaceStore.tsx: trending hero, 4 rows, results grid, detail page with fit badges and Recommended size, Find a GGUF version, Live follow banner. lib/miniMarkdown.tsx renders model cards as React elements (no raw HTML).

## 5.6.1 (2026-11-29): Support Omnex
- Settings > About: Support Omnex on PayPal (desktop::open_support_page, fixed URL). Phone Settings: Support Omnex tile (url_launcher, VIEW https query in the manifest).
- README: PayPal badge, Support section, footer link and .github/FUNDING.yml on the public repo.

## 5.6.0 (2026-11-29): Teams, documents, images and research
- Workflows (workflows.rs + WorkflowsPage): graph engine (topological order, cycle check), 4 templates, saved defs as synced settings workflow.def.<id>, daily/weekday schedules run on the computer that set them, phone control {type:"workflow"}, autonomy setting automation.autonomy (ask = every step needs approval).
- Autopilot (autopilot.rs): plan → chained tasks with progress reports every N; near-limit (<10% headers) urgent report.
- Account switch offer in the out-of-usage popup (connection_alternatives).
- Documents (docs.rs, schema v14 editor_docs synced): page/blocks, doc_ai via gateway::one_shot as tracked changes, export md/docx/html, print to PDF.
- Web research (research.rs): keyless search, public pages only, cited sources; offline/firewall rules first.
- Images (images.rs): local SD WebUI/Forge API (loopback) or OpenAI gpt-image-1; phone photos become chat attachments (live link and relay).
- Speech (speech.rs + lib/speech.ts): push-to-talk WAV 16 kHz → local whisper.cpp server (loopback) or OpenAI (opt-in). No read-aloud.
- Mission control + Daily digest + Continue; feature tutorial (tour.ts, Tour.tsx; phone tutorial.dart).
- Phone 5.6: built-in notifications (flutter_local_notifications + WorkManager, no ntfy), home-screen widget (home_widget, OmnexWidgetProvider), photos, push-to-talk, web toggle, live task view, workflows, tutorial. compileSdk 37 + desugaring.
- ntfy removed (desktop no longer sends; server container removed). Settings cap 512 KB for mobile.*, autopilot.*, workflow.* keys.

## 5.5.0 (2026-11-29): Simpler, organized Omnex
- Simple / Advanced mode (per device, `device.advancedMode`; existing installs start in Advanced, new installs simple). Sidebar lists hubs (src/lib/hubs.ts); merged pages show tabs. Advanced adds Messages, Developer, the chat side panel (limits, today's usage, queue), detail on Overview and the Settings → Advanced tab (Multi-AI defaults, diagnostics, audit log). Ctrl+Shift+A toggles.
- Settings split into tabs. New Docker card (start Docker, open-with-Omnex toggle) and Devices card.
- Looks 1–3 from the 2027 roadmap as themes `mica` (new default for new installs), `graphite`, `sand` (src/v55.css), also on the phone; picker grouped Dark / Light.
- docker_app.rs: opens Docker Desktop at startup on computers that have it (device-local `device.dockerAutoStart`, default on).
- Private server guide page (AI & Setup → Private server guide; linked from Settings): 12 steps with live checks (Docker, Tailscale, Git, server health), Windows/Mac commands, progress, troubleshooting, security checklist. New `selfhost/tailnet-windows.ps1`. Omnex-Server-Kit.zip (selfhost scripts + schema) attached to releases. Docker is a required install.
- fleet.rs: each device publishes `fleet.device.<id>` {name, platform, version, at}; `fleet.updateRequest` asks targets to update. Desktops install through the signed updater automatically (FleetPrompt); phones prompt.
- Phone 5.5: Settings screen, in-app APK update from GitHub (SHA-256 checked when GitHub publishes a digest, Android installer confirms), device list + update all, simple/advanced tabs, theme follows desktop or a chosen look.
- OmniRoute switched off (providers::DISABLED): unknown to routing, chat, status lists, installs and server controls; its UI is hidden. Fixed a panic path when controlling a disabled provider.

## 5.4.0 (2026-11-29): Omnex Mobile 2.0
- Phone app 2.0 (Android): Home, Chat, Stats, Tasks and PC tabs, notifications screen, model picker grouped Local / Subscriptions / API keys, theme follows the desktop `ui.theme` setting.
- Live link (src-tauri/src/link.rs): HTTPS on port 20130 (configurable) with a self-signed certificate whose SHA-256 fingerprint syncs as `mobile.liveHost` and is pinned by the phone; only loopback/private/Tailscale peers; every request's bearer token is checked against the sync server and must be this PC's account. Routes: hello, status, stats, models, conversations, messages, tasks, control, chat (SSE), chat/cancel.
- Relay mode through the sync server: `phone_requests` gains kind (task/chat/control), payload and result (schema v13). The host runs relayed chats through the normal gateway and a fixed list of controls, and publishes `mobile.pcStatus` (every minute), `mobile.stats` and `mobile.models` (every 10 minutes).
- Push notifications through a self-hosted ntfy server (selfhost/ntfy-setup.ps1, tailnet only).
- Tests: phone pinned-TLS round trip against a real local HTTPS server, SSE parsing, task-action rules, theme mapping and screen renders; desktop HTTPS serve test with certificate fingerprint check.

## 5.2.0 (2026-11-29): Developer Studio, Omnex Mobile, Installs
Includes the 5.0 Developer Studio release.
- Developer Studio: edit files in a granted repository with every save reviewed as a line-by-line diff; stale-file protection; Git status, diffs, staging and checkpoint commits (hooks and signing off); approved commands and test runs; code search; AI code review and debugging; localhost preview.
- Omnex Mobile (Android APK): sign in to your account over Tailscale, queue prompts that run on your computer (after a usage limit resets if needed), follow tasks and read answers, see usage limits. One computer is the phone's host (Settings → Omnex Mobile).
- Installs page: required, recommended and optional software with live detection (version, location, running state), what each unlocks, install steps, copyable commands and official download pages.
- Local AI Center: search downloaded models; browse popular Ollama models with a RAM-fit check; search Hugging Face GGUF models and download them in one click.
- AI Chat and Multi-AI now share one page with a Chat / Multi-AI switch.
- Fixes: checkbox labels no longer wrap away from their box; the Developer page no longer scrolls sideways; Analytics axis labels are no longer clipped; the gateway card says "Checking…" while it loads.

## 4.10.0 (2026-11-28): OmniRoute gateway
- Optional vault key, model discovery, connection health and dedicated provider icon.
- Installed server detection and direct-process localhost start/stop in Local AI Center.
- Gateway stays cloud-classified; offline and privacy restrictions still apply.

## 4.0.0 (2026-11-27): Windows foundation
- Tauri 2 + React desktop shell. Sections: Overview, Chat, Projects, Automation, Local Models, Connections, Analytics, Settings.
- Logo intro with synthesized startup sound.
- Mock streaming chat with stop, regenerate and history in SQLite.
- Split view and extra app windows.
- Delete one or all conversations.
- Windows Credential Manager vault for API keys.
- Signed in-app updates from GitHub Releases.
- What's New tab and hidden developer mode.
