# Omnex Companion: design

Date: 2026-12-25 · Branch: `overhaul` · Owner decisions: memory `omnex-decisions-companion` (52 answers) · Concepts: `docs/Omnex_Companion_Concepts.pdf` (look 1 "Live Stage"), characters `docs/Omnex_Companion_Chunky_Pixel.png` (row B).

## Intent

The owner saw a "Local LLM Jarvis" reel: a small desktop character hears a question and answers with a narrated, animated lesson in a floating window, all on a local model. The owner wants that in Omnex "and much much more", as a step toward an all-local Claude/ChatGPT-class system (memory `omnex-goal-local-claude`). Success: a companion that feels alive on the desktop, talks through the existing voice system, and teaches with narrated lessons built from the owner's offline knowledge.

**Goals:** 4 lively pixel companions; one new page "Companion" holding the companion and all its settings; narrated "show me" lessons; offline knowledge first; a bigger local brain; everything local.
**Non-goals (for now):** phone companion (Windows + Mac only), cloud AI (later maybe), seasonal outfits/unlockables/mood-over-time (owner said none).
**Anti-goals:** a copy of the reel's cat or any existing character; a companion that blocks clicks, steals focus, or shows over full-screen games; lessons that state made-up facts as sourced; anything that slows Omnex start-up (start-up JS budget is 1,500 KB and is at ~1,493 KB, so every new piece loads lazily).

## Approaches considered

1. **Layered pixel parts + hand-drawn key frames (picked by the owner).** Each character is split into pixel parts (body, eyes, mouth/CRT screen, gills, antennas, beam). Code moves parts (bob, squash and stretch, blink, voice-synced mouth, gestures); special poses (sleep, wave, surprise, dizzy, rare idles) are hand-drawn frames. Many combinations from few drawings; both 12 and 24 fps come free; reacts to anything.
2. All hand-drawn frame sheets: most handmade, but hundreds of frames, hard voice sync, slow to extend.
3. Gemini-made frames: shape and colors drift between frames; dropped.

## Build order (owner: "build everything, companion parts first so I can test it asap")

- **Part 1 — Companion on the desktop + Companion page (Home tab).** Ship to the test copy first.
- **Part 2 — Narrated "show me" lessons** (Lessons tab, floating lesson window, library, export).
- **Part 3 — Offline knowledge + bigger brain** (Knowledge tab, wiki full-text/meaning index setting, sources, Qwen4-35B-A3B slot, self-improve hook, Skills and Memory tabs).

## Part 1: the companion

### Characters (row B chunky pixel, ~16–24 px sprites, 1 px dark outline, minimal palette)
| Name | Look (reference: row B) | Own way of moving |
|---|---|---|
| **Vio** | violet orb, cyan eyes, blue ring | floats, pulses, ring spins; points/waves with a pixel light beam |
| **Axolotl** | pink axolotl, dark eyes | swims/wiggles, gills flutter, tail sway; has little arms to wave/point |
| **Holo Cube** | cyan glass cube, cyan face, voxel bits | hovers, spins, splits into voxels and snaps back; beam to point |
| **CRT Bot** | black robot, amber CRT face, orange antennas | walks, screen shows faces/waveform, antennas wiggle; arms wave/point |

Sprites are hand-authored as palette-indexed pixel grids in code (data files, one per character), never generated at run time. Rendering: canvas with image smoothing off, integer scaling, so pixels stay sharp from 48 to 256 px (slider, default ~96 px).

### Animation states (all four characters)
idle (breathing/bob, blinks, looks around), listening (leans in, ears/gills up, level-reactive), thinking (dots, spin, screen loading), talking (mouth or CRT waveform driven by the speaking audio level, plus gestures on key words), waving, pointing (arm or pixel beam to a screen point), sleeping (yawn → Zzz; wakes with a stretch), reactions (happy/cheer, worried, surprised, sorry, excited, dizzy), moving (per character), drag (dangle/wiggle), drop (bounce/splat), thrown (bounces off screen edges), poke (giggle/spin; many pokes → dizzy/annoyed), hover-pet (hearts + soft sound), rare surprise idles (a few per character, now and then).
Frame rate: **both** classic 12 fps (snappy) and smooth 24 fps; a setting picks one.

### Behaviour
- **Where it lives (setting, all four):** wander the screen; sit on window edges/taskbar (falls when the window moves); follow the mouse; stay put.
- **When visible (setting, all four):** always but hide in full-screen games/videos (default); only while voice is on; only after the wake word; always.
- **Sleep:** after idle N minutes (setting), during voice quiet hours, on "go to sleep"; wakes on its name/wake word or mouse near it.
- **Reacts to:** Omnex events (download/job done → cheer, error → worried, alert → surprised), what the owner is doing (typing, music → dance, game → hide), what it is saying (face matches the reply), time of day.
- **Voice:** uses the existing voice controller (`src/lib/voice/controller.ts` `subscribe` gives phase/level/heard/reply). Wake word "Hey Omnex" **and** the character's name ("Hey Vio"). Called by wake word, push-to-talk key, click, or typing (all on). Speech bubble of the owner's words is a setting; answers are spoken + shown in a bubble, long ones open a window. "Speak as it writes": each finished sentence goes to the voice engine while the AI keeps writing.
- **Voice pill:** shown only when the companion is hidden.
- **Sounds:** soft per-character chirps/beeps (poke, wake, sleep, cheer) with volume and off.
- **Screen vision (setting, 4):** off / ask each time / when I say "look" / always allowed; local only.
- **Powers:** control the PC (voice commands), browse/research, write/code (hands big jobs to Chat/Code), run Omnex. Asks first only for risky things. Point-at-screen: setting (point only / point and click).
- **Speaks up:** reminders/timers, Omnex events, helpful tips; quiet hours apply.
- **Personality (setting):** friendly buddy (default) / calm assistant / playful / custom text.
- **Memory:** Omnex's shared memory. **Brain:** "Auto by task" (small home model for quick commands, bigger model for lessons and hard questions) with a smarter/faster/smaller/larger picker. Local only.

### Window (Windows + Mac)
A separate transparent, frameless, always-on-top, non-focus-stealing Tauri window (`index.html?window=companion`, its code in its own lazy chunk) sized to the character plus bubble. Clicks pass through everywhere except the character's pixels (hit test → toggle cursor-event ignoring). Window edges come from the OS window list (Rust). Full-screen detection hides it. Position is saved.

### Companion page — "Live Stage" (look 1)
New menu page **Companion**. Header: name line, "Make a lesson", "Companion on" switch, "Test it". Tabs: Home · Lessons · Knowledge · Skills · Memory. Home: big live preview on a mini desktop (state chips idle/listening/thinking/talking + size slider), character picker (the 4), personality, where it lives, when it shows, how to call it, speech bubble, screen vision, voice and brain (voice, speak as it writes, speed, brain), plus animation settings (12/24 fps, roaming, sleep after, reactions, sounds). In Part 1 the other tabs show what arrives in Parts 2–3.

## Part 2: narrated "show me" lessons
- A lesson = ordered steps; each step has a visual and one caption that is spoken. Visual kinds: animated diagram (SVG/HTML), 3D model (local three.js-style viewer), slides with pictures, live simulation (sliders/buttons). Lessons run in the existing sandboxed artifact frame (`src-tauri/src/artifacts.rs` policy: no network, no access to Omnex).
- Shown in a floating window next to the companion, with a pop-out into Omnex and back.
- Controls: buttons (play, pause, back, next, restart, speed), voice ("go back", "slower", "repeat", "skip"), follow-up questions add a step on the spot, click a part to hear about it. Pacing setting (auto-play vs wait for next). Length chooser. Quiz only when asked.
- Next step's audio is prepared while the current step plays.
- Lesson library (search, instant replay without AI). Export as video (MP4 with narration), web page (one HTML file), send to Mac/phone. "Teach me this" from a dropped file, page or folder.
- 3D models: starter pack of open-licensed models (download), search free open-licensed sites, AI-built simple shapes, optional local 3D generator — all four available.
- Pre-made lessons: setting between "made live" (default) and "prepared overnight by Self-improve".

## Part 3: offline knowledge + bigger brain
- Sources, in order: downloaded wikis (`src-tauri/src/zim.rs`), the owner's files (Library), learned web pages (Learn), then the model's own knowledge. Sources win when they disagree. Every answer (not only lessons) checks sources first. Small source line on lessons ("From Wikipedia: Four-stroke engine", click opens it).
- No source found → setting: use AI and say so / offer a download / refuse / search the web.
- Optional downloads (never required): full Wikipedia, top articles, science/how-to wikis, ask per topic.
- Full-text + meaning index of wikis: a setting (today search matches titles only). Built while idle, on G: or the Library folder, pausable, skips games.
- Bigger brain: a Qwen4-35B-A3B slot (3-bit ~17 GB; 4-bit ~21 GB). Download and measure only after this design (owner said "later" for testing; "build everything" now covers adding it).
- Self-improve: companion skills join the existing one-button autopilot (learns from thumbs, replays, follow-ups; changes kept only if tests hold).

## Constraints
- Checks before done: `npm run build`, `node --test tests/ui`, in `src-tauri` `cargo test` and `cargo clippy --all-targets` (0 warnings). One cargo build at a time (OOM).
- Start-up JS budget 1,500 KB (at ~1,493): companion window, page and lessons are lazy chunks. File-size cap ~8,000 tokens per file (`tests/ui/file-size-caps.json`).
- New Tauri commands in `src-tauri/src/handlers.rs`. `askYes`, never `window.confirm`. Builds/temp on G:. Never touch keys, real Omnex data, `N:\Claude-Auto-Resume`. Branch `overhaul`, never push or merge to main.
- American English, plain words in the UI.

## Calls made by Claude (owner can change)
- Sprites as code data (palette grids), drawn by hand from the row B references.
- Companion window is its own webview listening to voice state over Tauri events from the main window (one voice controller, not two).
- Part 1 ships first to the test copy for the owner to try, before Parts 2–3.

## Left to the builder
Exact part split per character, frame counts, physics constants, hit-test method per OS, event names, file layout (follow existing `src/components/voicepage/` and `src/lib/voice/v3/` patterns).
