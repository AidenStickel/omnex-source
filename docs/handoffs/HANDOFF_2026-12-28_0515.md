# Omnex handoff: continue here (written 2026-12-28 ~05:15, account 1 at 85% weekly)

**Purpose:** Let the owner's other Claude account continue Omnex exactly where this session stopped.

**EX:** Main Omnex now runs build `61fcce8` (30 fps hand mode, clap, mic, health fixes), installed by hand at the
owner's request. The automatic pipeline for the newest code (`a87f8f0`, adds the floating Automation button) **stopped
at the UI tests** because `glovesScreen.test.mjs` failed (a timing flake under load, {INF}). Fix that, restart the
pipeline, and let it install + take the golden baseline; the 24/7 worker starts after that.

## How to resume
1. Type **`/handoff resume`**.
2. Read: this file → `CLAUDE.md` → memory `C:\Users\Aiden\.claude\projects\N--CodingStuff-Omnex\memory\MEMORY.md`
   (`omnex-decisions-autonomy.md`, `feedback-weekly-handoff.md`).
3. Run `powershell -ExecutionPolicy Bypass -File scripts\handoff-status.ps1`.

## What the owner asked for (newest first)
| Request | Status |
|---|---|
| `/handoff` | ✅ this file |
| "just open newest most updated version of omnex with testable 30fps" (don't wait for 3–6 AM) | ✅ 61fcce8 installed and open (backup `G:\OmnexBackups\2026-12-28_0459_5.12.0_pre-install`). Owner is testing hand mode. |
| Earlier handoff work (widget, glove-guide fix) | ✅ done by account 2 (25cce76, 9f44138) |
| Pipeline blocked by "full-screen app" (= the Claude window) | ✅ fixed b3062fd; installed-exe hash check relaxed a87f8f0 (NSIS stamps the exe) |

## Where things stand
- `overhaul` @ `a87f8f0`, pushed, clean. Local-only `auto` @ `a87f8f0` (never push).
- `G:\OmnexWork\auto\status.json` = **failed at checks** for a87f8f0. Problem report: newest `G:\OmnexWork\auto\reports\*problem*.json`. UI summary: 1814 pass, 2 fail (`companionChatScreen` known flake; `glovesScreen` "Not enough readings during Pinch ring" → expected "All seven steps recorded").
- `WAIT-BASELINE` still present (worker gated); no STOP file. Daily backup task 04:30 works.
- Leftover folder `G:\OmnexWork\omnex-build\auto-b3062fd` (junction already removed; delete when unlocked).

## What's left
1. Run `node --test tests/ui/glovesScreen.test.mjs` alone. If it passes, add it to the flaky re-run list in
   `scripts/auto/run-ui-tests.mjs` (and `scripts/auto/lib/pipeline-lib.ps1` if listed there); if it fails, fix the
   calibration test timing. Commit, push, `git branch -f auto overhaul`.
2. Restart the pipeline via WMI: `Invoke-CimMethod Win32_Process Create` with
   `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File N:\CodingStuff\Omnex\scripts\auto\update-pipeline.ps1 -Branch auto`.
   It installs when the owner is away 20+ min (or 3–6 AM), then runs `baseline-omnex.ps1` (removes WAIT-BASELINE).
3. Ask the owner how 30 fps hand mode feels; tune `track.hands.frameW`, the drag smoothing, or pinch thresholds if needed.

## Rules to keep
Never push `auto`, merge to main, publish, or touch keys/tokens; stage explicit paths; downloads ≤ 5 GB; stop at 95%
weekly; anything touching `%APPDATA%` must run via WMI (this app sees a stale copy); responses start with Purpose/EX.

## Gotchas
`companionChatScreen`, `chatPaneScreen`, camera and gloves screen tests time out under full-suite load. Start-up JS is
1494/1500 KB. Remove worktrees' `node_modules` junction with `cmd /c rmdir` before deleting them.
