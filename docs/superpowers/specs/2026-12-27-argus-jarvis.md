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
