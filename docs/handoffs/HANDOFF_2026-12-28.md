# Omnex handoff: continue here (written 2026-12-28 ~04:25, account 1 at 85% weekly)

**Purpose:** Let the owner's other Claude account continue Omnex exactly where this session stopped.

**EX:** Everything the owner asked for tonight is built, merged and pushed to `overhaul` (`016b5f1`), except the
**floating automation widget** (partial, saved as WIP). The **update pipeline** passed every check for build
`61fcce8` and is **waiting for an install window** (away 20+ min, or 03:00–06:00 with 5 idle min). After it installs,
it takes the **pinned golden baseline** automatically, and only then does the **24/7 worker** (a scheduled task)
start. Weekly usage is 85% on this account (resets 2026-12-31 02:00 UTC).

## How to resume
1. Type **`/handoff resume`** (skill: `%USERPROFILE%\.claude\skills\handoff\SKILL.md`).
2. Read first: this file → `CLAUDE.md` → memory `C:\Users\Aiden\.claude\projects\N--CodingStuff-Omnex\memory\MEMORY.md`
   (especially `omnex-decisions-autonomy.md`, `feedback-weekly-handoff.md`, `feedback-updates-guide.md`).
3. Run `powershell -ExecutionPolicy Bypass -File scripts\handoff-status.ps1`.

## What the owner asked for (newest first)
| Request (owner's words, short) | Status |
|---|---|
| `/handoff` (this) | ✅ this file |
| "where will new versions go? I want new test versions with a what all you changed + added pdf to this folder" (`Desktop\Omnex Stuff\Versions`) | ✅ `scripts/auto/version-drop.ps1` + `version-notes.mjs`, hooked into the pipeline; build 61fcce8 dropped by hand: `Versions\2026-12-28_0421_5.12.0_61fcce8\` |
| "moveable button … automation on or off with a toggle … information for what it's working on" | 🟡 **WIP**, branch `worktree-agent-a969b018c8605b0d3` @ `674be02` (worktree `.claude\worktrees\agent-a969b018c8605b0d3`); not checked or built |
| Golden baseline after everything is built, then automation (answers: app+data, code, local AI+voice setup; pinned forever; right after install passes; straight to 24/7) | ✅ `scripts/auto/baseline-omnex.ps1`, run by the pipeline after the next install; worker gated by `G:\OmnexWork\auto\WAIT-BASELINE` |
| Worker should "add features big and small … make Omnex, local AI, camera, Argus better, faster, smarter" | ✅ Worker prompt updated: build anything that fits the owner's goals without asking; big features get plan files in `G:\OmnexWork\auto\plans\` |
| Hand mode "VERY laggy" → 30 fps; double clap not working; voice bypassing muted mic; "LM Studio is off" warning; autopilot 10 GB download | ✅ Merged `8d06f0a`/`61fcce8` (hand model alone on GPU, 640 px, drag-tuned; clap relative to room; mic by name + in-use display; health follows real providers; 5 GB cap). Meaning model moved to Ollama (`nomic-embed-text` from a local GGUF). **Not yet on main Omnex**: in the waiting install. |
| Full autonomy (20 guardrail answers + 10 more) | ✅ Autonomy page, scripts, daily backup task (04:30), `auto` branch, worker scheduled task `omnex-autonomy-worker` (every 3 h). See memory `omnex-decisions-autonomy.md`. |
| Owner must set the worker's **permission mode** (Scheduled → task → Edit) | ⏳ Owner was doing it; check the task page |
| Updates Guide (living PDF), Beginner Glove Guide, Flex sheet, handoff skill + guide | ✅ in `Desktop\Omnex Stuff\New` |
| Update main Omnex to newest (this PC only) | ✅ installed `e5e506c` by hand at 02:33 (settings carried via WMI/node; Wikipedia moved to `G:\Apps\library`) |
| Pill Tabs whole-app redesign, Spotify, Mock AI + Roadmap removed, voice fixes, mute warning, flicker fix | ✅ merged and installed (in e5e506c) |

## Where things stand
- **Repo:** `N:\CodingStuff\Omnex`, branch `overhaul` @ `016b5f1`, in sync with `origin/overhaul` (public repo: AidenStickel/omnex-source; Auto-fix on PR #1). Local-only branch **`auto`** @ `61fcce8` (never push it).
- **Main Omnex installed:** `N:\Omnex` = build `e5e506c` (5.12.0 label). Data: `%APPDATA%\com.omnex.app` (**this app sees a stale private copy of AppData — read/write it only via WMI-launched processes**).
- **Pipeline:** `G:\OmnexWork\auto\status.json` = `waiting-install` for `61fcce8` ("a full-screen app is open"). It's a PowerShell process started via WMI; it backs up, installs, health-checks, then runs the baseline. Log: `G:\OmnexWork\auto\changelog.md` and `logs\`.
- **Backups:** `G:\OmnexBackups\2026-12-28_0231_5.12.0_pre-install` (data redone from the real AppData), `…_0252_5.12.0_manual` (212 MB, script). Daily task "Omnex Auto - Daily Backup" at 04:30.
- **Worker:** Claude desktop scheduled task `omnex-autonomy-worker` (enabled, every 3 h; prompt `C:\Users\Aiden\.claude\scheduled-tasks\omnex-autonomy-worker\SKILL.md`). It exits while `WAIT-BASELINE` exists. **No STOP file was written for this handoff** on purpose: the pipeline uses no AI tokens and the owner wants the install + baseline to finish; the worker is already paused by WAIT-BASELINE and will then run under whichever account is signed in.
- **Test copy:** `G:\OmnexWork\testcopies\voice` (port 1440, CDP 9340) — closed; code at e5e506c.
- **Background services:** Ollama `serve` (`G:\Apps\Ollama\start-ollama-fast.cmd`), speech server 8081, voice clone API 8095 — may need restarting after reboot.
- **Worktrees:** ~90 old builder worktrees under `.claude\worktrees` (merged long ago); one live WIP (widget). Clean up later with the app's Clean up worktrees (remove `node_modules` junctions with `cmd /c rmdir` first).

## What's left (in order)
1. **Let the pipeline finish** (no action unless it fails). When `status.json` says `idle` + "installed 61fcce8" and a `_baseline` folder exists in `G:\OmnexBackups`, the worker starts on its own. If it reports a problem, read `G:\OmnexWork\auto\reports\*problem*` and fix the script.
2. **Finish the floating widget:** `git -C N:\CodingStuff\Omnex\.claude\worktrees\agent-a969b018c8605b0d3 log -1` (674be02). Spec in the builder brief: own transparent always-on-top window, draggable across all monitors, position saved (`device.auto.widgetPos`), pill (status dot + "Automation" + on/off toggle = STOP file) expanding to a card (state/task, since, usage, last 3 reports, approvals, newest backup, buttons), show/hide via Autonomy page switch, voice and its Hide button (`device.auto.widget`), main Omnex only (skip when `OMNEX_DATA_DIR`), start-up JS ≤ 1500 KB (lazy). Then run all checks, merge into `overhaul`, push, `git branch -f auto overhaul`, start `scripts\auto\update-pipeline.ps1 -Branch auto` via WMI.
3. **Correct the older Smart Glove Guide / `docs/gloves/BUILD.md`** BOOT-reset step ("hold BOOT while switching on" is likely wrong for DevKits; the Beginner guide uses EN then BOOT within ~0.5 s).
4. **Owner tests after the install:** hand mode smoothness (30 fps), double clap, mic picker (Argus → Voice → Mic & switches → Yeti), no LM Studio warning, Spotify card Connect (once on main).

## Decisions and rules to keep
- Never push `auto`; never merge to `main`; never publish; never touch `%USERPROFILE%\.tauri\omnex.key`, passwords, tokens, API keys; never commit png/wav/mp3/apk/db or `selfhost/CONNECT.txt`; stage explicit paths only (public repo).
- Downloads ≤ 5 GB automatic; bigger ask. Never spend money (extra-usage credits are enabled: stop at **95%** weekly).
- Always-ask list: removing a feature; Argus's personality/voice/look; new cloud services/accounts; PC settings; Mac/phone releases. New features that fit the owner's goals: build and report.
- Rollback never automatic. Report every change (Inbox report JSON + `changelog.md` + Updates Guide entry).
- Responses to the owner: start with **Purpose:** and **EX:** (never "BLUF"), short sentences, IEEE references, tag {INF}/{ASSUME}; show % progress tables when asked.
- Amazon is blocked for Claude's browsers (all forms); give search links instead.

## Gotchas
- **AppData redirection:** this app's tools see a stale Dec 5 copy of `%APPDATA%\com.omnex.app`. Use `Invoke-CimMethod Win32_Process Create` (WMI) for anything that reads/writes it (node `node:sqlite` works for settings).
- `companionChatScreen` (and sometimes `chatPaneScreen`, camera screen tests) time out under full-suite load; re-run alone.
- `src-tauri/src/handlers.rs` and `src/lib/camera/loop.ts` sit near the 8,000-token file cap.
- Start-up JS budget is 1494/1500 KB: everything new must be lazy.
- Removing a worktree: delete its `node_modules` junction with `cmd /c rmdir` first, then `git worktree remove`.
- Glossary check (`tests/ui/omnexIndex.test.mjs`) needs an entry for every new setting/event/module; run `node docs/omnex-index/generate.mjs`.
