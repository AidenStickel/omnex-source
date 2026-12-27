# Argus: a full JARVIS-like system (owner's 20 answers, 2026-12-27)

Argus is the holographic companion (spec 2026-12-27-hologram-companion.md). The owner wants it to be a full
JARVIS-like assistant, as capable as possible, local first. Original name and look; no Marvel names or likeness.
Build order chosen by the owner: **Control first**, then everything else, all in one update.

## The 20 answers

| # | Topic | Answer |
|---|---|---|
| 1 | Proactivity | All three as a Companion setting: speaks up when it matters (default) / very proactive / only when asked |
| 2 | Briefings | Morning briefing, evening wrap-up, on-demand "status report"; each can be turned off |
| 3 | Personality | Dry British butler / strictly professional / adapts to me; all selectable, **default: adapts** |
| 4 | Conversation | Keeps talking without the wake word once started; barge-in (interrupt it); obeys only the owner's voice; whisper mode |
| 5 | Smart home | Full capability (lights/RGB, Home Assistant hub, TV/speakers); the owner only has **SignalRGB** now, so voice control of SignalRGB comes first |
| 6 | Operating apps on screen | Three modes as a setting (ask before risky steps / fully on its own / just explain); **default: fully on its own**; money, purchases and passwords always need the owner |
| 7 | PC guardian | Health (temps, graphics memory, disk, RAM; warns and closes hogs), security (odd logins, unknown programs starting, someone at the PC while the owner is away), performance modes (gaming / AI, auto-switch when a game starts) |
| 8 | HUD panels | Floating cyan panels beside Argus when relevant (weather, timers, PC stats, results, lesson steps), fading when done |
| 9 | Memory | Remembers everything, searchable ("what did I say about X last week?"), local, deletable |
| 10 | Inbox | Read and summarize email, draft replies (approved before sending), calendar (read, add, remind), Discord and texts (approved before sending) |
| 11 | Protocols | Ready-made (Gaming, Work, Night, …) plus the owner's own, made by voice |
| 12 | Gaming | Voice control in games, launch games by voice, performance watch, tips and lookups for the game being played |
| 13 | Builder | Build apps and sites by voice (Code mode), fix PC problems (asks before system changes), make its own skills (approved) |
| 14 | Research | Deep research reports with sources; live web answers |
| 15 | Privacy | Local first; cloud AI for hard questions, saying so |
| 16 | Other devices | Skipped (undecided): don't build |
| 17 | Away | Saves non-urgent things and briefs the owner when the camera sees them return |
| 18 | Four monitors | Setting: follow attention / stay where put / home-and-visit; **default: stays where put** |
| 19 | Self-improvement | Setting: overnight with approval for big changes / fully automatic / only when asked; **default: overnight with approval** |
| 20 | First | Control first |

## Build split (parallel builders, each in its own worktree)

1. **Control: protocols, SignalRGB, smart home, performance modes** (answers 5, 11, 7c, 12 partly)
2. **Guardian and away** (answers 7a, 7b, 17, 12 performance watch)
3. **Hands: operating apps on screen** (answer 6), plus gaming voice control and launcher (12)
4. **Talk: conversation, personality, proactivity, briefings, HUD panels, monitors** (answers 1, 2, 3, 4, 8, 18)
5. **Mind: memory, inbox, research, builder, own skills, self-improvement, cloud fallback, game tips** (answers 9, 10, 12 tips, 13, 14, 15, 19)

Each builder first inventories what Omnex already has (modes, the graphics-card monitor N177, three modes N176,
screen help, memory, research, Code mode, skills, the self-improve autopilot, phone ntfy, camera presence…) and
extends it rather than duplicating it. Each adds an as-built section below.

## As built

### Guardian (as built)

Answers 7a (health), 7b (security), 12 (performance watch while gaming) and 17 (tell me when I'm back).
Deterministic code only; no AI wording and no tokens. Everything stays on this PC.

**Inventory reused, not duplicated.** N177's card reader (`gpu.rs`: load, memory, NVIDIA heat), `localtools::sample`
(CPU, RAM, ACPI temperature), N176's full-screen detector (`modes::screen_now`), voice control's idle time
(`voice3_idle`), the camera's presence events (`memBus` "presence") and people view (`people/peopleRun.ts`: main-user
lock, face recognition), the companion's bubble/voice (`cmdKit`, `talk.chatterAloud`, `quietNow`), the notification
center (when the companion is off) and the companion's own "I'm back" / "I'm leaving". The phone ntfy link is not
used: answer 17 says "tell me when I'm back", so nothing is pushed to the phone. Voice control's "how's my PC doing"
(`pc_status`) is left as is; the existing heat toast (`hw.heatWarn`) keeps working.

**Rust** (`src-tauri/src/argus/guardian.rs` + `guardian_sense.rs` + `guardian_sec.rs`, loaded with `#[path]` from
`lib.rs` so no shared `argus/mod.rs` is needed; 10 commands in `handlers.rs`):
- `guardian_health`: CPU load, RAM, fixed disks, the main card (N177) plus temperatures from LibreHardwareMonitor's
  local web server (`127.0.0.1:8085/data.json`, processor Tctl/Tdie or Package, GPU core and hot spot; a refused
  connection is retried after a minute) or the ACPI thermal zone; graphics memory per program from
  `\GPU Process Memory(*)\Dedicated Usage`; top programs by graphics memory, RAM and CPU; the game being played (an
  exe inside Steam/Epic/Riot/EA/Origin/GOG/Ubisoft/Xbox game folders, never launchers or crash/anti-cheat helpers);
  whether something is full screen. Without a temperature source a note tells the owner how to turn one on (nothing
  is installed or downloaded).
- `guardian_startup_check` / `guardian_startup_trust`: Run/RunOnce keys (`reg query`), both Startup folders, services
  and enabled scheduled tasks (one PowerShell call, JSON). The first look saves the baseline silently; later looks
  report new items once (`fresh`) and keep them `pending` until "Looks fine". Tasks are keyed by the program they
  run, not their arguments. Signatures via `Get-AuthenticodeSignature` (paths passed in an environment variable,
  never in the script text), cached per item.
- `guardian_new_programs`: running exes never seen before (the first look only fills the list, capped at 6,000);
  only unsigned ones are returned. Build-tool throwaways (`\target\`, `build-script-*`, `node_modules`, `.cargo`,
  `.rustup`) are never news.
- `guardian_signins`: event 4625 from the Security log (`wevtutil`, last 24 h). Without administrator rights the
  answer is `access: "denied"` and the card and voice say so.
- `guardian_close(pid, name, confirmed)`: refuses without `confirmed`, refuses Windows parts, Defender, the home AI
  and Omnex, re-checks that the pid still belongs to the same program, then closes it and writes the audit log.
- `guardian_log*`: `guardian/log.json` (last 500 entries: kind health/security/away/game, level info/warn/urgent,
  told or not).

**Window** (`src/lib/argus/guardian/`, all lazy except the voice catalog):
- `settings.ts`: per-PC keys `device.guardian.*` (never synced): on, health, security, away, gaming (all on);
  limits (graphics memory 90%, graphics card 85 °C, processor 90 °C, RAM 90%, disk 10 GB free, hog 1.5 GB);
  allow-to-close list (empty: always ask); startup, newPrograms, signins, watchPresence (on); away after 10 min.
  Proactivity is read from the Talk part's `argus.proactivity` (default "matters").
- `rules.ts`: alerts and hogs (never the home AI, the game or Windows), a 30-minute cool-down per alert (worse = at
  once, fixed = forgotten), and delivery: away → saved for the briefing; "matters" → warnings and urgent said,
  notes logged; "very" → everything said; "asked" → logged, urgent shown silently; quiet mode / quiet hours →
  bubble only; companion off → notification center.
- `gaming.ts`: a game counts after two readings; warns on heat that throttles (card ≥ limit or hot spot ≥ limit+15,
  processor ≥ limit), graphics memory ≥ 95%, and a program not running at the game's start taking ≥ 25% CPU or
  ≥ 500 MB graphics memory for two readings; logs a wrap-up line when the game closes.
- `away.ts`: away = idle ≥ the set minutes, or the camera saw you leave with a minute of no input, or "guard my PC";
  never while a game or something full screen runs (controllers and films move no mouse). Back = input, the camera
  seeing you sit down, or your face (face recognition); while guarding only your face or "stop guarding" / "I'm
  back" ends it, and input or someone sitting down is logged as "Someone used the PC at … while you were away"
  (once per 5 minutes). With face recognition, an unknown face for 5 s while away is logged. `briefingText` makes
  "While you were away: …" (most serious first, repeats counted, at most three, then "…and N more").
- `watch.ts`: the main-window loop (10 s tick; health every 30 s, 10 s while gaming; new programs every minute;
  startup 2 min after start then every 30 min; sign-ins every 15 min). Started 20 s after launch by `voiceRun.ts`.
- `report.ts`: `guardianSummary(): Promise<string[]>` for the Talk part's status report (to be wired at merge),
  `guardianAwayLines(since)` and `guardianLeaving()`, which the companion's "I'm back" / "I'm leaving" now call
  (two added lines in `companion/ops1bMore.ts`), so there is one "While you were away", not two.

**Voice** (`voiceActions.ts`, registered by one import in `voice/v3/resolve.ts`; handlers in `voiceRun.ts`):
"guardian status" / "how are my temps" / "PC health report", "close hogs" / "what's using my graphics card" / "free
up my GPU" (closes allow-listed hogs, names the rest), "close the hog <name>" (always asks first), "guard my PC" /
"watch the computer while I'm gone", "stop guarding", "what happened while I was away", "run a security check" /
"check my startup programs".

**UI**: a lazy Guardian card on the Companion page (`src/components/argus/GuardianCard.tsx`, `GuardianFull.tsx`):
the PC line, hogs with Close (asks first unless allow-listed) and "Always allow", the four switches; All settings
adds the limits, temperature source note, allow list, gaming, security checks with "Check now" / "Looks fine" /
"All look fine", sign-in status, away minutes, "Guard the PC now" / "Stop guarding", and the log with Clear.

**Tests**: `tests/ui/argusGuardian.test.mjs` (12), `tests/ui/argusGuardianScreen.test.mjs` (3), Rust unit tests in
the three guardian files, plus an ignored live test (`cargo test --lib live_health -- --ignored --nocapture`). Checked
live on an RX 6600: the per-program graphics memory counter returns each program's share, and without a
temperature source the note shows. Not verified on real hardware: LibreHardwareMonitor's JSON on this PC, Authenticode timing for many new items, the Security log as
administrator, and camera-based intruder logging end to end.
