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
