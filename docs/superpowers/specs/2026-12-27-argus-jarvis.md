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
### Mind (as built)

Answers 9, 10, 12 (tips), 13, 14, 15 and 19. Logic in `src/lib/argus/mind/`, Rust in `src-tauri/src/argus/mind*.rs`
(module `argus_mind`, loaded with `#[path]` so other parts can add their own files under `src-tauri/src/argus/`),
phrases in `src/lib/voice/argusMindCommands.ts` (one install line in `companionCommands.ts`), UI in the lazy
"Argus mind" card on the Companion page (`src/components/argus/mind/`). Deterministic code decides wherever it can;
the local model writes only summaries, drafts, reports, fix plans and skills.

- **Settings** (`settings.ts`, raw keys): `argus.selfImprove` = overnight (default) / auto / asked;
  `argus.mind.cloud` = hard (default) / never / ask; memory on; embeddings auto (on when Knowledge has an embedding
  model); local model `ollama::qwen4:35b-a3b` (measured 14.2 tok/s, 10/10 logic), quick model `ollama::qwen3:1.7b`
  (131.8 tok/s), cloud `claude-cli::sonnet` (plan sign-in, no API key); LM Studio's always-thinking qwen3.5-4b is not
  used on interactive paths. Live answers on, °F, BBC news; build agent Claude Code with Accept edits in a new empty
  folder (Documents\Omnex Projects); own skills on; Discord/text notifications on; reminders 10 min before.
- **Memory (9)**: every voice turn (heard text through a new `heardHooks` list in `v3/turnLog.ts`, replies through
  `ranHooks`) and every companion-chat turn (not private chats) goes into `argus_turns` + FTS5 `argus_turns_fts` in
  the main DB; embeddings (local only, 10-minute back-off after a failure) add meaning search. "What did I say about
  the GPU last week?" is parsed by plain code (time windows: today, yesterday, last week, 3 days ago, on Monday…).
  The Memory tab searches, browses by day, deletes by item / day / all (asks first).
- **Inbox (10)**: email over IMAP/SMTP (hand-written client on rustls + webpki-roots, already in the tree) with an
  app password stored in Windows Credential Manager (`keyring`, entry `argus-mail`); MIME / quoted-printable /
  base64 / encoded words parsed in TS; summaries and reply drafts from the local model; `argus_mail_send` refuses
  without `approved` (the card's Send or a spoken yes to the `argus_send` action, which always asks first).
  Outlook.com needs OAuth, which is not built. Calendar: an .ics feed (read only, with daily/weekly/monthly/yearly
  repeats) plus events added by voice (kept on this PC), spoken agenda and reminders. Discord and phone texts are read
  from a copy of Windows' notification database (`wpndatabase.db`, read only; texts arrive there through Phone Link);
  replies are approve-first and never automated: Argus copies the reply and opens Discord / Phone Link for the owner
  to press Enter (Discord's terms forbid automating a personal account; Phone Link has no send API).
- **Research (14) and game tips (12)**: "deep research on X" runs three key-less DuckDuckGo searches, reads the top
  pages (`research::web`), has the local model write a cited report, and saves it in Documents. Live answers come
  from a fixed list of key-less feeds (Open-Meteo, BBC/NPR/Google News RSS, ESPN's public scoreboard, DuckDuckGo
  instant answers, Wikipedia summaries) through `argus_feed`; they replace the companion's open-the-browser weather and
  news only while live answers are on. Game tips read the game's name from the window in front.
- **Builder (13)**: "build me a timer app" makes a free folder, a Code mode environment and a session (agent and mode
  from the settings) and opens the Code page. "Fix my PC problem: …" reads the last day's Critical/Error events
  (`wevtutil`) plus memory and disk facts, the local model proposes up to 4 PowerShell steps as JSON, plain rules mark
  system changes, and each step runs only after the owner's approval; Rust refuses formatting, partitions, boot
  changes, security off, restore-point deletion, downloads and similar steps even when approved.
- **Own skills and self-improvement (13, 19)**: things Argus couldn't do (failed voice turns, "I can't…" replies)
  are noted by gist; the job (overnight 1–6 am while idle 10+ min and not in Game mode, once a night, skipping while
  the voice autopilot runs) drafts a local skill for misses asked twice, saves it off, tests it with the local model,
  and leaves it waiting for the owner's OK (overnight) or turns it on when the test passes (auto; never trusted, never
  risky tools). "Asked" runs only on "improve yourself".
- **Cloud (15)**: plain-code hardness score (proofs, code, long-form, comparisons, length); hard questions go to the
  cloud model and the answer starts "I asked Claude for that." "Ask Claude / ChatGPT …" and "think hard about …"
  force it, "answer locally …" and "keep everything local" keep it here, offline mode always stays local; a cloud
  failure falls back to the local answer.
- **Phrases**: about 50 entries in the "Argus" group (recall, ask Claude/ChatGPT/the cloud, weather/news/scores/quick
  facts, deep research, tips, email/texts/Discord, send it, calendar, build me, fix my PC, run fix step N, learn how
  to, improve yourself + modes, new skills). Tests: `tests/ui/argusMind*.test.mjs` (5 files, 29 tests, one a screen test of the card) and Rust unit
  tests in `mind.rs`, `mind_mem.rs`, `mind_mail.rs`, `mind_notes.rs`.
- **Checked on the owner's PC**: the notification database copies and opens, and its tables and columns match the
  query (counts only, no content read); Open-Meteo, ESPN and DuckDuckGo answer in the shapes the parsers expect.
- **Not verified on real accounts / hardware**: IMAP/SMTP against Gmail and others, Phone Link texts and Discord
  toasts end to end, Code mode start from voice, the overnight job across a real night, embeddings with a pulled
  model, qwen4's fix plans from real `wevtutil` output, and the voice flow in the running app.
### Control (as built)

Answers 5, 11, 7c and 12 (performance side). Plain code first; an AI is used only to understand the parts of a
spoken protocol that the built-in rules can't.

**SignalRGB (answer 5).** `src/lib/argus/control/signalrgb.ts` uses two ways in, both on this PC only
(`src-tauri/src/argus_control.rs`):

- SignalRGB's local API at `127.0.0.1:16038/api/v1/lighting` handles brightness, on/off, effects by id,
  next/previous/shuffle and the current effect. The owner turns it on in SignalRGB → Settings, and some calls may
  need Pro. Only those paths can be called, and the host is always 127.0.0.1.
- Its application URL goes through `%LOCALAPPDATA%\VortxEngine\SignalRgbLauncher.exe --url=effect/apply/<name>?…&-silentlaunch-`.
  This needs neither the API nor Pro. A color is the built-in **Solid Color** effect with `color=#rrggbb&breathe=false`.
  The PC side accepts only `effect/apply/…` links made of URL-safe characters.
- Without the API, "dim" darkens the last solid color, "lights off" is solid black, and "lights on" brings back the
  last color or effect.
- Effect names come from the installed effect files: SignalRGB's own effects under `Signal-x64\Effects`, plus
  `Documents\WhirlwindFX\Effects`.
- "Pulse with Argus's voice" (`rgbPulse.ts`, off by default) is optional. While Argus speaks, global brightness
  follows `speechLevel()` from a floor up to the brightness before it spoke, then goes back. It sends at most about
  8 changes a second and needs the API.

**Home Assistant (answer 5). Untested: the owner has no hub yet.**

- `src-tauri/src/argus_control_ha.rs` keeps the hub address and long-lived token together in the OS credential
  store (`integration:homeassistant`). The token is sent only to the address it was saved with, and the window
  never reads it back.
- Only lights, switches, fans, input booleans, scenes and media players are listed or used, each with a short list
  of services. Brightness, color and volume values are clamped to range. Locks, covers, alarms and scripts are left
  out.
- `homeAssistant.ts` matches a spoken name to a device ("the desk lamp" → `light.desk_lamp`) against a cached
  device list. TVs and speakers are handled as media players: play, pause, stop, next, volume set/up/down and mute.

**Protocols (answer 11).**

- `protocols.ts` holds the data model. There are 18 step kinds: open or close an app, open a website, light color,
  effect, brightness, off and on, performance mode, volume, music, do not disturb, companion quiet mode, companion
  mode, wallpaper, a smart home device, "Argus says" and wait.
- Every step is checked (`validateStep`). Open-website steps take http(s) only, app names are plain words, and
  smart home steps take only the allowed services. Nothing can buy, send messages, delete files or type passwords.
- There are 5 ready-made protocols: Gaming, Work, Night, Focus and Movie. "Stand down" goes back to everyday.
- Protocols are saved in the synced `argus.protocols` setting. A ready-made protocol the owner edits is saved under
  its own id, and "Reset" brings back the original.
- `protocolRun.ts` runs the steps in order. When a step fails, the failure is reported and the rest still run.
  "Says" lines come last.
- `protocolParse.ts` turns a spoken protocol into steps. It splits the request into clauses and maps each with
  built-in rules (zero tokens). Only clauses the rules don't understand go to Ollama with thinking off: qwen4:35b-a3b
  for quality (the default), then qwen3:1.7b, then voice control's home AI. Every AI step is checked the same way.
- Voice flow: Argus reads the protocol back ("The Movie night protocol will set the lights to 30 percent, then open
  netflix.com. Shall I save it?") and keeps listening. "Yes / save it" saves it and "no" drops it. The pending
  protocol expires after 2 minutes.

**Performance modes (answers 7c, 12).** `perfMode.ts` builds on N176:

- **Gaming** is N176 Game mode. It also unloads the Ollama models on the card. When the owner allows it (off by
  default), it also stops the Orpheus voice servers Omnex started.
- **AI** is N176 Code mode. It starts those voice servers again, models first.
- The auto-switch is on by default. `argus_game_scan` finds the Steam, Epic, Riot, EA and GOG install folders,
  plus the owner's extra folders, every 10 minutes. A running program inside one of them counts as a game; launchers,
  crash reporters, anti-cheat and League's lobby client don't.
- The scan runs every 15 s. Omnex switches to Gaming when a game starts. It switches back to AI after two readings
  with no game, and only if it was Omnex that switched to Gaming. An optional setting also runs the Gaming protocol.

**Voice phrases** (`src/lib/voice/argusControlCommands.ts`, loaded by `boot.ts` after start-up; "Argus" may come
first):

- **Lights:** "set the lights to red", "blue lights", "lights off/on", "rainbow mode", "set the lights to neon",
  "dim the lights", "dim the lights to 30 percent", "brighten the lights", "full brightness", "next effect",
  "shuffle the lights", "pulse the lights with your voice" / "stop pulsing the lights".
- **Protocols:** "engage gaming protocol", "run the movie night protocol", "movie protocol", "stand down",
  "disengage the gaming protocol", "list my protocols", "what does the gaming protocol do", "delete the movie night
  protocol" (asks first), "create a protocol called movie night that dims the lights and opens Netflix".
- **Performance:** "gaming performance", "free up the graphics card", "give the graphics card back to the AI",
  "ai performance", "which performance mode is on".
- **Smart home** (matches only devices Home Assistant has): "turn on the desk lamp", "turn the desk lamp off",
  "set the desk lamp to 40 percent", "make the desk lamp blue", "activate the movie scene", "pause / play / stop
  the living room TV", "set the living room TV volume to 20", "turn up / down the living room TV", "mute the
  living room TV", "find my smart home devices".

Companion phrases such as "focus mode", "game mode" and "you talk too much" stay the companion's. An effect phrase
("X mode") matches only whole effect names.

**UI:** the Companion page has a new **Control** card (`src/components/argus/ControlCard.tsx` and
`ProtocolsPanel.tsx`, lazy).

- The card face shows the SignalRGB switch, protocol buttons and the game auto-switch.
- "All settings" adds:
  - Lights: color buttons, an effect picker, a brightness slider, pulse plus its floor, and the API port.
  - Protocols: every protocol with Run, Edit and Delete or Reset, and an editor that can make steps from a sentence.
  - The AI used for new protocols.
  - Performance: the Gaming and AI buttons, auto-switch options, extra game folders, programs to ignore, and "Check
    for games now".
  - Home Assistant: address, token, Connect, Find devices and Forget.
- Settings live in `device.argus.control` (per PC).

**Calls made:**

- Do not disturb mutes Omnex's spoken replies (text only, up to 12 hours). Windows Focus Assist has no public switch
  and is left alone.
- Closing an app in a protocol uses the existing window close.
- Wallpaper steps take a full JPG, PNG or BMP path.
- The Rust files are flat modules (`argus_control.rs`, `argus_control_ha.rs`) so they don't collide with other
  builders' `argus/` folders.

**Not verified on real hardware:**

- The live SignalRGB calls were not run. SignalRGB's app wasn't running, and starting it would have changed the
  owner's lights.
- Still untested: the exact URL parameter format (`breathe=false`), whether the API is enabled or needs Pro on this
  install, Home Assistant as a whole, game detection against the real install folders, the Orpheus pause/restart,
  and the wallpaper step.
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
### Talk (as built)

Answers 1, 2, 3, 4, 8 and 18. New code lives in `src/lib/argus/talk/` (pure parts tested in
`tests/ui/argusTalk.test.mjs`, the card in `tests/ui/argusTalkScreen.test.mjs`), the companion window's part in
`src/companion/argusTalkWin.ts` + `HudPanels.tsx`, and Rust in `src-tauri/src/argus_talk/`. Settings are raw
`argus.*` keys (`settings.ts`); the voiceprint and "briefing given today" marks are `device.argus.*` (never synced).
Everything shows in the Companion page's **Argus: talk** card (only while Argus is the character).

- **Proactivity (1).** `argus.proactivity` = `matters` (default) / `very` / `asked`. One gate for every unprompted
  line: `gate()` in `gate.ts` (pure) and `argusSay(text, { source, priority, kind }, { panel })` in `say.ts` for the
  other parts to call. Priorities low / normal / high / critical. "Matters": high, critical and briefings; ordinary
  lines once per 20 min per part; no small talk. "Very": everything, 3 min apart per part. "Asked": critical only.
  Any two unprompted lines are 20 s apart (critical excepted). A full-screen game shows high lines as a panel without
  speaking; quiet (hush, quiet hours, Silent) shows panels only; while the owner is away (10 min idle) lines are held
  and `heldLines()` returns them for "welcome back" (Guardian's away part).
- **Briefings (2).** Morning (first activity after 5 am, once a day), evening wrap-up (after 8 pm, or "good night",
  which now gives the wrap-up and then the old good-night line), and on demand ("status report", "brief me",
  "morning briefing", "wrap up my day"); each has a switch, plus weather on/off and °F/°C. Sources: time, weather
  (open-meteo forecast + place search through Rust, no key; the saved city, or it asks once "say my city is …"),
  calendar (an empty placeholder: Mind registers `"calendar"` to replace it), PC status (Omnex's `pc_status`:
  healthy, or hot / memory / disk issues), what Omnex did (the AI-status recap) and downloads.
  `registerBriefingSource(name, fn, { order, kinds })` in `briefing.ts` lets Guardian and Mind add theirs; each source
  has a 2.5 s limit. Spoken sentence by sentence and shown as a panel; automatic ones go through the gate.
- **Personality (3).** `argus.personality` = `adaptive` (default) / `butler` / `professional`. Adaptive is
  professional while a code editor or office app is in front (or focus mode), relaxed in games, video and music, and
  the butler otherwise (`styleFor`). It sets the system prompt of Argus's spoken answers and its fixed lines
  (briefing openers, ending a conversation, city saved, voiceprint steps). Original character, no film names.
- **Conversation (4).** Keeps listening without the wake word after each answer until `argus.convoSecs` (8 s) of
  silence, through `live.convoMs` in `followMs`; "that's all", "thanks, that's it", "goodbye Argus" end it
  (`controller.endConversation()`; with Argus off these keep their old meaning). Barge-in is voice control's own
  "Talk over replies" switch; while it speaks the mic level is reduced by what the speech meter says is leaking back
  (`barge.ts`, mic opened with echo cancellation), so its own voice never stops it. **Only my voice:** sherpa-onnx's
  speaker-embedding C API (`argus_voiceprint`, the same v2.0.4 runtime as fast hearing) with a speaker model from
  the models folders (downloaded to `G:\OmnexWork\models\speaker-id\3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx`,
  29.6 MB, SHA-256 98daf9bc…88bb5). "Learn my voice" reads 5 lines (3 needed) and saves the mean vector; each
  utterance of 0.9 s or more is checked while it is being heard (cosine ≥ `argus.ownerMatch`, 0.5); others are
  ignored quietly; short ones and a missing model pass. **Whisper mode:** a whispered utterance (little pitch and
  quieter than the owner's usual level), "whisper mode on", or quiet hours make replies the first sentence at 45 %
  volume (inside quiet hours Argus whispers instead of going silent).
- **HUD panels (8).** `showPanel({ id, title, lines, ttlMs })` / `hidePanel(id)` in `panels.ts` from the main window;
  the companion window widens on both sides (ring stays centred) and draws up to three cyan glass panels on the side
  with room; dark glass and a dark text edge keep them readable on any wallpaper; a click closes one; they fade at
  the end. Used by briefings, `argusSay`, finished voice commands (timers, PC status, web/file search, quick answers;
  `panelForStep`) and lesson steps.
- **Monitors (18).** `argus.monitors` = `stay` (default) / `follow` / `home`. Follow: the monitor the head points at
  (the camera now sends `yaw` with its look event; the camera's monitor counts as straight ahead, about 0.16 of yaw per
  monitor) or else the one holding the window in front, after 1.5 s; it glides to the same spot there. Home: the
  monitor it is on when picked; when a panel shows while the owner works on another monitor it visits, then goes home
  2 s after the panels are gone.
- **Reply speed (spoken answers).** A plain spoken question (not a task, no @mention) while Argus is out goes to
  Ollama with `think: false` (`argus_ask`, streamed): quick questions to `qwen3:1.7b`, long or reasoning ones to
  `qwen4:35b-a3b` (either falls back to the other; LM Studio's qwen3.5-4b is never used). Each finished sentence is
  made ahead in the main voice while the one before plays (`speakLines` + `prepareSpeech`, the lessons' approach);
  the first may break at a comma. Talking over it stops it. No model, or an error before any sentence → the
  companion chat's full agent answers as before.
- **Voice phrases** (`talkCommands.ts`, registered first in `companionCommands.ts`, run by `talkOps.ts` as `atalk…`
  companion ops): status report / brief me, morning briefing, wrap up my day, that's all, whisper mode on/off,
  only listen to my voice / listen to anyone, learn my voice, be a butler / be professional / adapt to me, be more
  proactive / only speak when I ask / only speak up when it matters, follow my attention / stay where I put you /
  make this monitor your home, my city is …, clear the panels. "Good morning" / "good night" give the briefings.
- **Small changes elsewhere:** controller hooks (`onUtterance`, `shapeSpeech`, `barges`, `endConversation`;
  `speakableText` and `concat` moved out to stay under its size cap), `quiet.ts` `setHoursWhisper`, `speaker.ts`
  `setReplyVolume`, `hub.fast`, `live.convoMs`, the camera's `yaw`, `holoDrive.ts` (panel room, travel between
  monitors), one card in `HomeP2.tsx`, one line each in `mainBridge.ts`, `voiceOps.ts`, `ops1bMore.ts`, `lessons/card.ts`.

**Not verified on real hardware:** whether the CAM++ voiceprint tells the owner from others at 0.5 on the real mic,
the whisper detector's thresholds on the real mic, barge-in against the real Atlas voice and speakers, the head-yaw
to monitor mapping on the four monitors, panel placement on the real transparent window, open-meteo from the app,
and the real qwen3:1.7b / qwen4:35b-a3b timings through `argus_ask`.

### Camera monitor moves (as built)

Owner, 2026-12-27: "I want to be able to move my Argus companion to any one of my monitor screens using my camera."
All four ways, each with its own switch under **Companion → Argus: talk → Move with the camera**; all on by default
except follow (it stays the older `monitors` setting, default `stay`). Nothing changes unless Argus is out (companion
on, character `hologram`).

- **Settings** (`argus.*`, `settings.ts`): `camLook` (on), `camLookGesture` (`sign:pinch`; any of `LOOK_GESTURES`),
  `camFingers` (on), `camPoint` (on), `camScreen` ("Camera is on monitor": -1 = the main screen, the one holding
  0,0, as before; else 1-16 counted left to right). Look + gesture and follow both use `camScreen`. The card also
  shows **Follow my eyes** (on = `monitors: follow`, off = `stay`).
- **Gesture defaults** (`camMove.ts`, used by `gestureRun.ts`): only the default ("") slot changes, so a gesture
  retargeted in the Gestures hub keeps the owner's action, and with a switch off the old default comes back exactly.
  - Point left / right → `argusLeft` / `argusRight` (one monitor, no wrap), only in the desktop context and outside a
    tour. Music keeps next / previous song; lessons and slideshows keep their step / slide meaning. Swipes are
    unchanged (song controls).
  - 1-4 fingers → `argusMon1`..`argusMon4` (left to right by screen center). While Omnex asks, fingers still pick
    option N. 5 fingers does nothing new; a number beyond the monitors does nothing and says nothing.
  - The look gesture → `argusLook`: the monitor the head points at (`yawScreen` from the camera monitor); no face or
    no yaw for 2 s → the monitor with the window in front; else nothing. **Pinch** is the default: its own default
    is nothing outside a question, it reads as "pick it up and put it there", and it isn't one of the four air
    drawings. Caveat: with "Air pen down" set to Pinch, a pinch that starts an air drawing is not a sign (the
    existing `airBusy` check), so a quick pinch still works but a long one draws. The other choices (rock on, peace,
    three fingers, heart hands, OK, air-drawn check) also do nothing by default outside a question; OK and the check
    still answer yes while Omnex asks.
- **Run:** the main window (`actions.ts runAction`) emits `ARGUS_MOVE_EVENT` (`omnex://argus-move`, `{kind: to|step|look}`)
  while Argus is out; `argusTalkWin.ts` picks the monitor (`moveTarget`, `nthScreen`, `stepScreen`, `camIndex` in
  `monitors.ts`) and glides with `goTo` (same spot). It skips while dragged or gliding and when Argus is already
  there; after a move, follow mode waits 10 s and a home-mode visit is dropped.
- **Gestures hub:** seven new actions anyone can tick on any gesture: Move Argus to the monitor I look at, one
  monitor left / right, to monitor 1-4 (offered on point, pinch and finger counts; hub voice: "make pinch move Argus
  to the monitor I look at", "move Argus to monitor 3", "move Argus left"). The gesture list's plain words say it.
- **Voice** (`talkCommands.ts` → `talkOps.ts` `atalkmove`, only while Argus is out; CRT Bot keeps its own "come to
  this screen"): "go to monitor 3" / "move to the second screen" (says "There's no monitor 5…" when there isn't),
  "move to the left / right screen", "move one monitor to the right", "come to this screen" / "come to the screen
  I'm looking at" (look, else the window in front).
- **Tests:** `tests/ui/argusCamMove.test.mjs` (helpers, gesture rules on/off, asking, music, tour, hub override,
  settings, voice), `tests/ui/argusTalkScreen.test.mjs` (the card group); updated words in the gesture manager tests.

**Not verified on real hardware:** the head-yaw steps on the owner's four monitors with the camera on monitor 2,
how reliably 1-4 finger counts read at desk distance (false moves while gesturing), pinch vs. the air pen, and the
glide across monitors with different scaling.

### Welcome home routine (as built)

Owner, 2026-12-27: clap twice to wake Argus, then "wake up, daddy's home" makes him say "Welcome home, sir." and play
a song. The owner gave ten answers for what follows, and all are built. Clap wake stays Argus-only (`clapWakeOn`). The
phrase works any time: after a clap, after "Hey Argus" or inside a conversation. It never runs by itself when the
owner comes back.

**Step by step** (`src/lib/argus/talk/welcomePlan.ts` `runWelcome`, wired in `welcomeRun.ts`; `talkOps.ts` case
`atalkhome` returns the line quietly for the bubble and starts the routine without waiting for it):
1. Argus says the line in his main voice (`speakText`). The routine **waits until the line is finished** (the fixed
   1.8 s delay is gone).
2. The song starts at the set volume (`device.argus.welcomeVolume`, 0-100, default 60). At the same moment:
   - **Boot-up celebration:** a `celebrate` companion order (TELL_EVENT). `holoDrive.ts` wakes him if he is asleep and
     calls `HoloModel.celebrate()`. For about 3 s (`holo/celebrate.ts`) his layers draw in again from almost nothing,
     faster than the 1.8 s boot, and end in the normal ignite pulse. A burst beats every 0.4 s (a flash, a pop and an
     outward shockwave ripple). The color runs near white and the rings spin faster, then it settles.
   - **Cyan lights sweep** (`src/lib/argus/control/welcomeSweep.ts`, not waited for): reads SignalRGB's current scene
     through the local API, dims, applies Solid Color #2fe6ff through the effect link and sweeps the brightness from
     10 to 100 in five steps. It holds 1.8 s, then restores the scene it read (effect, brightness, on/off), even when
     a step failed. With Control's SignalRGB switch off, or no answer from the API, it is skipped quietly. It never
     changes the remembered "last color" that "lights on" uses.
3. **About 30 s of intro**, then a **3 s fade** in 30 steps, then the song stops. A shorter song goes straight on.
4. **Away briefing:** "Here's what happened while you were away." It adds the same items as "I'm back" (finished
   downloads, reminders that rang, the Guardian's away lines; `ops1bMore.ts` `whileAwayNow`) and up to two lines
   Argus held back while the owner was away (`say.ts` `heldLines`). It is at most 4 sentences. With nothing to tell
   it says "Nothing much happened while you were away." It shows in the bubble and, with HUD panels on, as a panel.

With no song set, or a song that fails to load, the line, the celebration and the lights still run, and the briefing
follows 1.5 s later. "Stop the song", or saying the phrase again, cancels the rest of the routine and skips the
briefing.

**Ducking:** while the song plays, a mixer (every 50 ms, plus the controller's `subscribe`) drops it to 25% of the set
volume. It ducks while Argus speaks (the speech meter), works on something, asks or confirms. It also ducks while the
owner talks to him ("Listening... speak now" after "Hey Argus" or a clap, or live words coming in). The quiet
follow-up window right after the line does not duck. The volume eases down in about 150 ms and back up in about
400 ms. Claps do not wake voice control while the song plays (`clapPause.song`), since the song's drums can sound
like claps.

**Wallpaper:** the owner's own wallpaper watcher, outside the repo, already sets Argus's wallpaper whenever Omnex
runs. The routine never touches the wallpaper, so the two never fight.

**Settings card** (`src/components/argus/WelcomeSong.tsx`, lazy inside Companion, Argus: talk): it shows the song's
file name and has "Choose song..." (Rust `argus_song_pick`, a native dialog filtered to MP3, WAV, OGG, M4A, FLAC, AAC
and Opus, the same list `argus_song` accepts). "Test" plays the song at the set volume and reads "Stop" while it
plays. Leaving the page stops a test but never the routine's song. "Clear" forgets the song. The volume slider also
changes a test that is playing.

**Start-up budget:** nothing new loads at start-up. The routine, the sweep and the card are lazy. The celebration
lives in the companion window's holo chunk.

**Tests:** `tests/ui/welcomeHome.test.mjs` covers step order and timings with a fake clock (slow line, short song, no
song, cancel), ducking per phase, gain and easing, volume parsing, the away briefing, the sweep (skipped without
SignalRGB, restored after a failure) and the celebration over time. `tests/ui/welcomeSongScreen.test.mjs` covers the
card's setting writes. `src-tauri/src/argus_talk/song.rs` covers audio-only reads.

**Not verified on real hardware:** whether the song leaks into the microphone during follow-up listening (the
window's echo cancellation should remove it); how SignalRGB's `apply` by id restores a Solid Color scene's own color;
how the celebration looks at the owner's ring size; how long the main voice takes to make the line (the song waits
for it).
