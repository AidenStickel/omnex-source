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

### Hands (as built)

Answers 6 (operating apps on screen) and 12 (games by voice, in-game voice control). Deterministic first; the local
model plans only what code can't.

**Screen operator** (`src/lib/argus/hands/loop.ts`, `plan.ts`, `safety.ts`; Rust `src-tauri/src/argus/hands.rs`,
`hands_uia.rs`, `hands_input.rs`)
- Plan → act loop, one step at a time: read the window in front with **Windows UI Automation** (one control-view walk,
  at most 600 elements, cached name/kind/box/automation id/enabled/password), pick the next step, find its target,
  check it, act with **SendInput** (click at the control's center, Unicode typing, shortcuts, wheel), or fill a text
  box through its UIA Value pattern. Then look again.
- Next step: `quickPlan` needs no AI for Windows Settings pages ("find the Bluetooth setting" → `ms-settings:` from an
  allowlist of 42 pages), "click X", "type X in Y", "press ctrl s", "scroll down" and "open notepad" (Start menu, name,
  Enter). Anything else asks the local model (`argus.handsModel`, default `ollama::qwen4:35b-a3b`, thinking off,
  through `voice_understand`) for ONE JSON step given the task, the last 8 steps and the numbered controls (no picture).
- When a named thing isn't in the UIA list (custom-drawn apps, games), a screenshot of the window goes to the local
  vision model (same model) asking for a 0–1000 point; it stays in memory, is never saved and never goes to a cloud AI.
- Modes `argus.handsMode`: `auto` (default, fully on its own), `ask` (pauses before risky steps: typing, saving, OK /
  Apply / Install, setting switches, shortcuts), `explain` (never acts; settings pages answered from the table, the
  rest by the local model in up to 6 steps).
- **Hard limits, every mode, no setting** (checked in TS and again in Rust before each step): never types into
  password or payment fields (UIA password flag, field names, card numbers by Luhn, key-like strings, sign-in or
  payment window titles via `pc::refuse_typing`), never clicks buy / pay / checkout / subscribe, send / post / reply /
  share, delete / remove / uninstall / trash, Allow / grant, never presses Delete or Shift+Delete, never touches a UAC
  prompt (consent.exe or its title). Argus pauses, says why, and the owner does that part and says "carry on" (Argus
  never does it for them). A task that asks for those parts is told up front.
- Stops: saying "stop" (checked first of all while Argus works), **Esc** (`argus.handsEscStop`), or **flinging the
  mouse into an outer screen corner** (`argus.handsCornerStop`; only the row's four outer corners with four screens in
  a row, at least 250 px in 300 ms, Argus's own cursor moves ignored). Every step checks the stop flag in Rust first.
- A click-through banner (`public/argus-hands-overlay.html`) at the top of the screen being worked on says "Argus is
  working on screen: <task>" and how to stop it. Step limit `argus.handsMaxSteps` (default 15). Audit lines
  `argus.hands` (begin, step ok/refused).

**Games** (`src/lib/argus/hands/games.ts`; Rust `hands_games.rs`, `hands_play.rs`)
- Library scan from files the stores already wrote (no accounts, no network): Steam `libraryfolders.vdf` +
  `appmanifest_*.acf` (fully installed only, runtimes/redists skipped, LastPlayed read), Epic `.item` manifests in
  ProgramData (add-ons skipped), Riot `RiotClientInstalls.json` + Metadata (VALORANT, League, Runeterra, 2XKO; the live patchline over PBE), EA app
  games from the uninstall list (publisher Electronic Arts), GOG Galaxy registry. Cached 10 minutes; "rescan my games".
- Launch by id only (never from speech): `steam://rungameid/`, the Epic launcher link, `RiotClientServices.exe
  --launch-product=…`, or the EA/GOG game's own exe. "Start my last game" = the last one Argus launched, else Steam's
  most recently played. Nicknames ("league", "cs2", "gta five", "r6"…), ambiguity asks "Which one…?".
- In-game keys (SendInput works over fullscreen games): "record that" → Win+Alt+G (Game Bar's last 30 s), "record the
  game" → Win+Alt+R, "screenshot the game" (or a plain "screenshot" while a game is in front) → Win+Alt+PrtScn, "mute
  Discord" / "deafen me on Discord" → Discord's keybinds (`argus.discordMute` / `argus.discordDeafen`, defaults
  Ctrl+Shift+M / Ctrl+Shift+D). "What's my FPS" runs PresentMon for 2 s on the program in front when it's installed
  (`argus.fpsTool` or PATH); otherwise Argus says it can't read FPS and gives the graphics card's load (N177 counters).
- "Is a game in front?" = the foreground program lives in a scanned game's folder (polled every 5 s while in-game
  voice is on, `argus.gameVoice`).

**Voice** (`src/lib/voice/argusHandsCommands.ts`, registered with one line in `VoiceControl.tsx`): 23 catalog entries.
Screen tasks sit at the END of the catalog so every existing phrase keeps winning ("open sound settings", "rename this
chat", "show me how to…" = the companion's lessons, "launch vs code" = open app). First-of-all rule: "stop" / "go
ahead" / "carry on" / "skip that" only while Argus works or waits; "launch / play / start <game>" only for games
really installed. Phrases: "Argus, <task>" (screen verbs), "rename …", "fill in …", "organize …", "sort …", "find the
X setting", "open the X settings" (pages voice control doesn't know), "take over and …", "… on my screen", "tell me
how to …", "work on your own" / "ask me before risky steps" / "just explain", "hands off", "what games do I have",
"start my last game", "rescan my games", "launch <game>", "record that", "record the game", "screenshot the game",
"mute Discord", "deafen me on Discord", "what's my FPS".

**UI**: Companion page → "Hands and games" card (`src/components/argus/HandsCard.tsx`, lazy): mode, pictures, game
count + Rescan; full panel: the three modes with the hard limits listed, Esc / corner switches, model, step limit,
in-game voice, Discord keys, FPS tool, the game list with Launch buttons, "Try saying".

**Inventory reused**: SendInput patterns and the virtual-desk math from the hands-free mouse (`camera/mouse.rs`),
`pc::refuse_typing` from voice control, `screen_look::crop_box`/`fit` and the local-eyes path (`senses::pick_model`,
`check_pictures`, `fit_for_local`, `gateway::one_shot_images_fast`), the N177 graphics-card reading. Web forms in Chrome
go through UIA too (Chromium exposes its accessibility tree); the Omnex Chrome extension's `page.act` remains the
Browser page's path and is not used here.

**Not verified on the owner's PC** (tests use fakes; no real apps were operated): UIA walk speed on big windows
(Explorer, Chrome), the qwen4 planner's step quality and speed (about 14 tok/s; prompts are ~1–3k tokens), the vision
point accuracy, the banner's placement on the 4-monitor row, the Esc/corner watcher feel, real store folders (Riot and
EA paths, Epic namespaces), Game Bar and Discord keys over fullscreen games, PresentMon (not installed).
