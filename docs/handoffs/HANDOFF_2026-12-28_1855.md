# Omnex handoff: continue here (written 2026-12-28 ~18:55, account 1 at 86% weekly)

**Purpose:** Let the owner's other Claude account continue Omnex exactly where this session stopped.

**EX:** Main Omnex runs the newest build `f6a76e9` (installed 18:46, backup first). Today added: Mac hand control
(Intel Mac build ready in Versions), the Code page progress card and home-model label, Ollama 32k context, and a merge
of the worker's branches. Nothing is running. Three owner questions are open (below). The owner was testing whether
Argus hears "Hey Pal" and the double clap; hearing traffic was confirmed after the restart, the owner's yes/no was
not yet received.

## How to resume
1. Type **`/handoff resume`**.
2. Read: this file → `CLAUDE.md` → memory `C:\Users\Aiden\.claude\projects\N--CodingStuff-Omnex\memory\MEMORY.md`
   (`omnex-decisions-autonomy.md`, `omnex-pocketed-heynixi-ideas.md`, `reference-ollama-models-on-g.md`).
3. Run `powershell -ExecutionPolicy Bypass -File scripts\handoff-status.ps1`.

## What the owner asked for (newest first)
| Request | Status |
|---|---|
| `/handoff` | ✅ this file |
| "test to see if argus can hear me" / "double clap doesnt seem to work" | ✅ Cause: voice stream stalled at 18:30 {INF: after the Ollama restart}; the 18:46 restart fixed it. Hearing log showed 4 phrases at 18:48. ⏳ Ask the owner: did Argus answer "Hey Pal", did the clap beep? Wake phrase is **"Hey Pal"** (setting `device.voice.wakePhrase`). |
| "Yes, build and swap" | ✅ f6a76e9 installed 18:46 via `G:\OmnexWork\tmp\now\install-f6a76e9.ps1`; backup `G:\OmnexBackups\2026-12-28_1845_5.12.0_pre-install` (241 MB, checked) |
| Progress tracker for the Code page ("doesn't show like anything is building") | ✅ f6a76e9: `src/lib/codeProgress.ts`, `src/components/code/RunProgress.tsx`, thinking count from `agent.rs` (`Out::Thinking`) |
| "claude code is not what its building with" | ✅ b33fe8f: Home sessions show the model (`homeAgentName` in `src/lib/homeAi.ts`) |
| Calculator app test with local AI (Code page, Home) | ⏳ Session was stopped by the swap. Owner can type "continue" or restart with `qwen3:4b` (fits the RX 6600; qwen4 took 20+ min before its first reply). Folder `N:\CodingStuff\calculator-test`, environment "Calculator test". |
| "Yes, set 32k" | ✅ `OLLAMA_CONTEXT_LENGTH=32768` in `G:\Apps\Ollama\start-ollama-fast.cmd` (backup `.bak-20261228`) + user env var |
| Mac build with everything + "hands on mode to work on mac" + Intel only | ✅ `Desktop\Omnex Stuff\Versions\2026-12-28_mac-intel_5.12.0_7b5b974_hands-on\` (dmg, What Changed PDF, showcase PDF). Compiled on GitHub (run 52424585038); **not yet run on a real Mac**. |
| Mac showcase PDF | ✅ `docs/Omnex_Mac_Showcase.pdf` (also in Omnex Stuff\New) |
| Reviews: heynixi, OpenJarvis, Jarvis Desktop, Mark-LVIII | ✅ heynixi + OpenJarvis + Jarvis Desktop ideas pocketed (13, memory note). ⏳ Mark-LVIII ideas not yet pocketed (owner not asked yet / no answer). |

## Open owner questions (ask once, plainly; the owner often uses Remote Control)
1. Did Argus answer "Hey Pal"? Did the double clap beep?
2. Change the wake phrase to "Hey Argus"? (do it only with Omnex closed, or in Argus → Voice)
3. Fix the cut-off environment menu on the Code page (opens upward off-screen)?
4. Pocket the Mark-LVIII ideas: accessibility-tree screen agent, universal undo, quote-checked research, crash-proof background tasks, lip-sync, windows by app name, Face Lock + PIN, HUD appearance panel?

## Where things stand
- `overhaul` @ `f6a76e9`, pushed, clean. Local `auto` fast-forwarded to `f6a76e9` (so the worker can't downgrade the
  install). **The `auto` worktree `G:\OmnexWork\auto\wt-20261228b` has uncommitted worker edits** in
  `src/lib/argus/talk/talkAnswer.ts`, `talkCommands.ts`, `talkOps.ts`: the worker's work in progress; leave them.
- Worker branches `auto-hands`, `auto-mute`, `auto-mishears`, `auto-voice` are all merged into overhaul.
- No STOP file; worker status idle. No jobs running from this session.
- PR #1 (overhaul → main) open on the public repo; Auto-fix is on; last CI fix 0931494 (Spotify test flake).

## Done and verified
- f6a76e9: `npm run build` (start-up JS **1500/1500 KB, at the limit**: any new start-up code must be lazy),
  cargo test 1,580 passed, clippy clean, UI tests codeProgress/homeAi/pillCode/fileSizes pass.
- Mac hand control (`src-tauri/src/camera/mac.rs`, `macmap.rs` with 6 tests): compiled on GitHub's Mac; untested on hardware.

## What's left
1. Get the owner's answers to the open questions; act on them.
2. If the owner tests the Mac: map results to `docs/Omnex_Mac_Showcase.pdf` section numbers; fix what fails
   (rebuild: `gh workflow run macos.yml --ref overhaul -f arch=intel`, then download to Versions).
3. Pocketed ideas stay unbuilt until the owner says go (memory `omnex-pocketed-heynixi-ideas.md`).

## Rules to keep
Never push `auto`, merge to main, publish, or touch keys/tokens; stage explicit paths and check for apk/png/wav/db
before commits (public repo); downloads need the owner's OK unless covered by autonomy rules; stop at 95% weekly;
anything touching `%APPDATA%` (Omnex settings, logs) must run via WMI (this app sees a stale copy); launch apps via
WMI; responses start with Purpose/EX; Amazon is blocked for Claude.

## Gotchas
- qwen4 on the RX 6600 is mostly in RAM: the Code page's first Home step takes 20+ minutes. Use `qwen3:4b` for demos.
- Voice can stall after Ollama restarts {INF}: toggle the mic button or restart Omnex.
- The Code page Home server is `http://127.0.0.1:11434` (Ollama speaks Anthropic format; `/health` 404 counts as ready).
- Mac code can't be compiled on this PC: use the macOS workflow (Intel-only option added).
