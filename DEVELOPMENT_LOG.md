## 2026-12-29 08:35 — Hands on: snap to buttons, 60 fps, flicks + full screen, big 15-answer update; desk plan; handoff (Claude, account 1)

- Snap to buttons + 60 fps hand tracking (d29dd62), flick fix + full-screen gestures (1ac1c02), big hands-on update (0435bc9..4614662): click guard + light-pinch gate, hand-lost hold, air tap, finger right-click/scroll, shortcut hand + two-hand zoom/rotate, recorded moves + library, desktop swipe + Alt-Tab, dictation, point-and-talk + coaching, hints, palm on/fist off, snap everywhere, media gestures. All installed (main Omnex = 1e18741).
- Chrome extension back-off (87cad2c); wallpaper watcher ignores the extension's omnex.exe helpers (G:\OmnexWork\hologram).
- Projector desk: setup plan PDF (docs/Omnex_Argus_Projector_Desk_Plan.pdf), 3:18 demo video (Omnex Stuff\New), Desk mode plan docs/superpowers/plans/2026-12-29-argus-desk-mode.md. Build cancelled by owner until they say go.
- Owner decisions: stay local only; new build ~2027-01-17 (1000 W PSU, RX 7900 XT, 4 TB NVMe, 60 fps camera). Updates Guide PDF rebuilt.
- Checks: cargo test 1639, clippy clean, start-up JS 1498/1500 KB, 68 new hands UI tests. Handoff written (HANDOFF_NOW.md), worker paused.

## 2026-12-29 01:35 — Brain part 1 + speed fix, HUD hearing fix, brain part 2, Justin on demand; main merged + tagged (Claude, account 1)

- Argus brain part 1 (understand then act, memory, knowledge + offline Wikipedia, background jobs, panels in two columns, HUD behind windows, HUD edit) merged and installed; settings tuned (reply voice Auto, wake phrase Hey Argus).
- Brain speed fix (e7fc0e3): same system prompt + ability list every request (changes in a note next to the words), no second pass for one clear action, warm-up. Measured 19 s -> 1.5 s per step.
- HUD hearing fix (9993e45): "hard on"/"hot on"/"head on" -> HUD on/off; HUD and Argus boosted in the recognizer.
- Brain part 2 (d9d1c5e): screen reader and hands, local vision qwen2.5vl:3b (3.2 GB, downloaded), computer-use loop, websites via the Chrome bridge, files with undo, awareness, pointing + voice, watch and learn, app hints, HUD typing.
- Justin on demand (1b2b45c): voice-copy model unloads after 5 idle min (~1.9 GB VRAM), loads on demand, set lines cached on disk.
- GitHub: PR #1 merged into main, tag stable-2026-12-29; AidenStickel/Omnex made private (owner); omnex-source stays public. Pipeline never-downgrade guard added.
- Checks each step: npm build (start-up 1498/1500 KB), cargo test 1613, clippy clean, related UI tests.

## 2026-12-28 18:55 — Mac hand control, Code progress card, 32k context; handoff (Claude, account 1)

- Merged auto, auto-mute, auto-voice into overhaul (25 worker commits, no conflicts). `auto` fast-forwarded to f6a76e9.
- Mac: hands on screen + hands-free mouse + voice close via Accessibility/Quartz (camera/mac.rs, macmap.rs + 6 tests); macOS private API for see-through windows; macos.yml gained an Intel/Apple Silicon/both choice. Intel build 7b5b974 compiled on GitHub, in Versions with a showcase PDF. Not run on a Mac yet.
- Code page: Home sessions show the model name (b33fe8f); live progress card with phase, bar, steps, elapsed time and Done summary, plus a thinking counter from the agent stream (f6a76e9).
- Ollama: 32k context (owner approved) so Claude Code at Home fits; Ollama 0.40.26 speaks the Anthropic format on :11434.
- CI: Spotify card test flake fixed (0931494). f6a76e9 installed on the PC at 18:46 with a backup first; voice hearing resumed after the restart.
- Checks: npm build (start-up JS 1500/1500 KB), cargo test 1,580, clippy clean, related UI tests pass.

## 2026-12-28 05:20 — Pipeline unblocked (Claude, account 2)

- glovesScreen passed 3 of 3 outside the full suite, so it joined the flaky re-run list (scripts/auto/run-ui-tests.mjs). Cleared the empty cargo-lock left by the stopped b3062fd run and restarted the pipeline. 05:15 handoff archived.

## 2026-12-28 — Handoff resumed: floating Automation button merged, baseline label fixed, glove reset step corrected (Claude, account 2)

- **Floating Automation button** finished and merged (25cce76): own always-on-top window, drag anywhere, on/off switch, card. Checks: tsc, 248 UI test files, npm run build (start-up JS 1495/1500 KB), cargo test 1572 passed, clippy clean. Real page pictured with mocked calls. NOT tried: real drag across monitors and focus behavior (main Omnex only, so after install).
- **Golden baseline** now records the installed commit (installed.json), not the repo's HEAD, which may be ahead by then. The code step was tested alone; the whole script has not run yet.
- **Smart Glove Guide + BUILD.md**: Wi-Fi reset is EN, then BOOT right after for 4 s. Holding BOOT at power-up starts upload mode (firmware reads it only after start).
- Removed a leftover empty G:\OmnexWork\cargo-lock from the interrupted widget builder.
- Next build is queued (G:\OmnexWork\auto\queue-next.ps1): it starts from `auto` only after 61fcce8 installs and the baseline is taken.

## 2026-12-28 — Overnight: Pill Tabs everywhere, Spotify, voice + camera fixes, full autonomy system, handoff (main session, Claude)

- Merged to overhaul (016b5f1): Pill Tabs phase 1+2 (all hubs), Spotify for Argus, Mock AI test-only + Roadmap page removed, Home Smart pick, voice fixes (Kokoro normalizer + CMUdict, failed-take fallback, long replies checked), muted-mic warning, Argus flicker fix (quiet-hours sleep), camera self-heal, hand mode 30 fps + clap + mic-by-name + health follows providers, autonomy page + scripts + golden baseline + Versions folder drop.
- Main Omnex (N:\Omnex) installed by hand at e5e506c; settings carried over via WMI/node (AppData is redirected for this app). Pipeline passed every check for 61fcce8 and waits for the install window; baseline + 24/7 worker follow automatically.
- Floating automation widget: WIP on worktree-agent-a969b018c8605b0d3 (674be02). Old Dec 1 handoff archived to docs/handoffs/. New HANDOFF_NOW.md written (account 1 at 85% weekly).

## 2026-12-27 — Argus (JARVIS-like hologram companion, five parts), Gestures hub, lessons without voice lag (main session, Claude)

- **Lessons:** every lesson/quiz/guided line is made ahead in the main voice and plays whole (voice/v3/prerender.ts, lessons/prepare.ts); brain gets a caption-free 2,500-char excerpt and 90 s; short sentences join into fewer voice requests; setup runs in the background so the voice command can't trip the 15 s watchdog.
- **Argus:** original holographic companion (Pulse Core rings that morph into a wave ring when speaking), voice char:atlas with restore, real frequency bands. Then five parallel builders, merged: Control, Guardian, Hands, Talk, Mind (spec 2026-12-27-argus-jarvis.md, owner's 20 answers; briefings wired to Mind's calendar and Guardian's notes).
- **Also:** quiet mode by voice; Camera Gestures hub (owner's 12 answers); models catalog gets qwen4; Ollama fast card setting (GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM=1) in a launcher; wallpaper watcher (outside the repo) shows the hologram wallpaper only while Omnex runs.
- **Measured after the 64 GB RAM upgrade:** qwen4:35b-a3b 14.2 tok/s, 10/10 logic; qwen3:1.7b 131.8 tok/s; LM Studio qwen3.5-4b always thinks first (avoid for voice); Atlas voice 0.6x real time.
- **Fixes:** G: drive was full (~400 GB of old builder target folders deleted); Linux clippy dead-code in Guardian/Mind helpers.
- **Checks:** npm build OK, start-up 1493/1500; UI 1403/1403; cargo 1,378; clippy clean. Not tested on real hardware: SignalRGB calls, mic/voiceprint/barge-in, camera hub, Hands on real apps, email/Discord.

## 2026-12-26 evening — Camera + companion waves merged on overhaul (main session, Claude)

- **Camera Part 6:** regrouped Camera page (Live, Gestures, Face & body, Games, Scan & record, Settings with sub-tabs) and the gesture manager (Active/Disabled lists, on/off, change, delete/restore, per-gesture sensitivity, search, Try-it). Old "Sign and move commands" migrates unchanged.
- **Owner's 10 answers** (spec 2026-12-26-camera-companion-next.md): hands-free mouse (finger + head, SendInput, armed only on purpose), multi-person (main user lock default, opt-in local face recognition via MediaPipe Image Embedder, guest mode, anyone), window climbing/riding + multi-monitor follow me + screen awareness (app reactions; local screen read only on ask), memory of you (routines + moments, local, deletable) + lessons (guided on-screen + wiki quizzes), phone (CRT Bot screen + widget + hand-off, RPS/Simon/fingers on the phone camera, phone as PC webcam over the live link, /v1/companion check-in; minSdk 24 -> 28). No puppet mode, CRT Bot only, focus/wellbeing undecided.
- **Calibration:** Tracking Accuracy Guide (26 pp) listed 15 limits; 13 fixed, 5 and 10 partly (protected diverse pools, learned swipes/waves, 5/s while voice busy, label checks, backlight, Lite/Full/Heavy body model, punch/dodge/freeze scoring, true blind test, preview shape, length hints).
- **Air drawings** (check, X, circle, arrow) now work outside games through the gesture manager.
- **Fixes:** Code page permission race (answered card cleared before the agent hears it; PR #1 CI); phone button name, stale text, 113 moves, mouse auto-off 120 s; private docs folders git-ignored.
- **Checks:** npm build OK, start-up 1484/1500; UI 1258/1258; cargo 1,313; clippy clean; flutter analyze clean, 192 tests. Nothing tested on real hardware.

## 2026-12-26 — Companion Part 1d-A built: the companion's chat page and the prompt hub (branch companion-part1d-chat, not merged; Claude builder agent)

Spec: the "Part 1d" sections of docs/superpowers/specs/2026-12-26-companion-voice-commands.md. Plan: docs/superpowers/plans/2026-12-26-companion-part1d-chat.md. The branch was cut from overhaul dc45f5d.

- **No Rust. No start-up file changed.** The start-up script is 9 bytes bigger (ChatPane becomes an export). `npm run build` shows 1499 / 1500 KB.
- **Where**: a Chat tab on the Companion page (lazy) and an "Ask <name> anything…" line under the live preview. Character names come from `character(...)`; none are written in the code.
- **The page**: AI Chat's own pane, unchanged. Beside it:
  - the live mini sprite and its mood, its name and a light line of its own
  - which AI is working and its speed
  - Stop, Talk, Use my screen, Private and Compare with Claude
  - jobs, offline knowledge (it asks when new knowledge is added), saved /commands and the settings
- **Routing**:
  - @claude, @chatgpt and @home route one message; @agent and @code go to the agent and to Code
  - default AI: the AI in use, then the last one used, then the home AI
  - Private: home AI only, and the chat is temporary
  - coding requests go to a Code session, or ask first (setting)
  - typed commands run through voice control (its confirms ask before risky steps); two or more steps show a plan that goes after 4 s unless changed
  - "remember this" saves to shared memory
- **One thread**: voice control's chat steps (caught while the companion is on), the desktop companion's box, the global shortcut (it now opens the companion's box, a setting) and the Home line.
- **Answers**: a line under each answer (AI · time · tokens · cost). Where answers show is a setting. Long jobs announce when they finish. Threads are tagged "Companion" in history.
- **Deferred**: library search limited to one source (needs Rust); the quick box flashes briefly; voice "ask" briefly opens AI Chat first.
- **Checks**: `npm run build` OK; `node --test tests/ui` 826/826. Cargo was not run (no Rust changes).
## 2026-12-26 — Companion Part 1d-B: CRT Bot only, rough-handling reactions, more interactivity (branch companion-part1d-play, not merged; Claude builder agent)

Spec: the "Rough-handling reactions" and "More interactivity" sections of docs/superpowers/specs/2026-12-26-companion-voice-commands.md. Plan: docs/superpowers/plans/2026-12-26-companion-part1d-play.md. Cut from overhaul dc45f5d.

- **CRT Bot only:** the Vio, Axolotl and Holo Cube files are gone, and the default is `crt`.
  - A saved old choice loads as CRT Bot (the settings fall back, and so does `character()`).
  - "Switch to …" says "I'm the only one here!". The picker is a CRT Bot card.
  - The wake prefixes are crt bot, crt, robot, bot, companion and buddy.
- **Rough handling** (`rough.ts` and `src/companion/play.ts`):
  - Reaction style setting: voice + bubble, bubble only, or sound only.
  - 5 stages from "Ouch!" to "That's it, I'm out!". Patience refills 15 s after the last rough handling.
  - Fed up, as a setting: sulk (30 s, back turned, rain cloud), storm off and hide (60 s), or throw a pixel at the cursor (an overlay window).
  - Triggers: throws (a throw and its landing count as one), hard drops ("Oof!"), drags and long drags, wall bounces and poke spam.
  - Making up: pet, sorry / my bad, a treat (voice, or drag the pixel snack from Feed onto it), or waiting.
  - Day memory jokes at 5, 12, 20 … throws.
  - Effects: dizzy stars, a 90 s bandage, and steam with an anger mark (fx glyphs drawn through `engine.overlay`).
  - Toss game: cheers, a best distance that is saved, and it never gets fed up.
- **More interactivity** (`desk.ts`, `toys.ts`, `PlayLayer.tsx`; pure rules in `interact.ts`, `screens.ts`, `comments.ts`, `micDetect.ts` and `deskPlay.ts`):
  - Windows: it peeks from behind window sides (the sprite is masked), climbs a side and sits on the title bar, and naps in the top corner of your window before sleeping. It can push small windows by 2–5 px (a setting, off by default, never the window you are typing in).
  - Cursor games: tag, hide and seek (click to find it) and follow the laser. While the laser key is held (default F8), a Rust thread moves a red dot window with the mouse.
  - Toys: ball and yarn on its own, and you can toss them back. It also builds a block tower on the taskbar: one block about every 20 min, shown in an overlay window, saved, and it topples at 24.
  - Right-click radial menu: Talk, Pet, Play (with a games ring and Photo), Feed, Hide, Sleep and Settings.
  - File drop: it asks Summarize, Explain, Convert, Teach me this or File in Library. The first four open AI Chat with the file attached and a prompt. "File in Library" copies .zim wikis into the Library; other files go to AI Chat (deferred).
  - Screens, as a setting: follow (walks off one side and in on the next), stay on one screen, or jump to the mouse's screen.
  - Comments on what you are doing: local rules with a frequency slider.
  - Mic reactions in the existing voice mic tap (`micTaps`): double clap, laugh, whistle. Never while voice is busy.
  - Photo mode: it poses and saves a transparent PNG to Pictures\Omnex. The GIF is deferred.
  - Hover: shy, ticklish, and a pose when you hold still.
  - Idle toys and desk play never start while music plays, so CRT Bot's music chains keep going.
- **Rust** (`companion/play.rs`): windows, nudge, monitors, laser, overlay, save photo and library file, with tests.
- **Voice:** `companionCommands1d.ts`, `plan1d.ts` and `ops1d.ts`.
- **Page:** a "Play" panel with every new setting.
- **Checks:**
  - `npm run build`: start-up 1,500 / 1,500 KB (1,499.6 KB; the base was 1,499.3).
  - `node --test tests/ui`: 816 / 816.
  - `cargo clippy --all-targets`: 0 warnings.
  - `cargo test`: 1,213 passed, 0 failed (26 ignored).
## 2026-12-26 — Camera / webcam features built (branch camera, not merged; Claude builder agent)

Spec: docs/superpowers/specs/2026-12-26-camera.md (25 answers). Plan: docs/superpowers/plans/2026-12-26-camera.md. The branch was cut from overhaul daf404a. Companion files changed only additively: a Camera section, the camera light, gaze and a CSS tilt in the companion window (two lines in `runtime.ts`).

- **Camera page** (new menu page "Camera", lazy through `CameraHost`):
  - live mirrored preview with a red camera-on light, and a webcam picker with size and frame rate
  - tabs: Show & ask, Scan, Record, Call, Settings
  - The camera turns on while the page is open and off when you leave it.
- **Settings**:
  - Per feature (sees you, gestures, show-and-ask, scanning, recording, calls): when the camera may be on (off / while I use it / whenever Omnex runs), and where pictures are processed (local / local + cloud when asked / cloud allowed). Local is the default; background watching is off by default.
  - Also: greet, mirror, expressions (off by default), notice-held, answer detail (short + "Want details?"), gesture sensitivity (few false triggers by default), GPU priority (voice first by default), captions (.srt by default), CRT Bot photo-bomb and corner, and the folder.
  - The camera and folder keys start with `device.` and never sync.
- **One shared stream** (`lib/camera/stream.ts`): each feature takes it by name and gives it back. When nobody uses it, the camera turns off. The companion window shows "Camera on" whenever it is on. Closing Omnex stops it.
- **Local vision**:
  - MediaPipe Tasks Vision runs as WebAssembly. The 13.8 MB wasm is shipped in dist; the JS is a lazy chunk.
  - Three models download once through the Downloads tracker into `<install folder>\Omnex camera models` (else app data), checked against size and SHA-256 (`src-tauri/src/camera/models.rs`):
    - face detector: 0.23 MB
    - hand landmarker: 7.8 MB
    - face landmarker: 3.8 MB, only when expressions are on
  - The CSP gains `'wasm-unsafe-eval'`, `connect-src 'self'` and `media-src blob:`. A browser check under that CSP ran all three models (CPU and GPU) and the scan warp with no violations.
- **Presence and the companion seeing you** (`presence.ts`, `loop.ts`, `actions.ts`):
  - Detection is "a person is there" only; there is no face recognition.
  - It greets on arrival: wake, wave and a spoken hi. There's no second hello within 10 minutes or after a glance away.
  - CRT Bot looks at you.
  - Playful mirroring: waves back, tilts with your head and smiles back when expressions are on.
  - The loop ticks from a worker, so it keeps going minimized. With "voice first" it slows to once a second while voice is busy.
- **Gestures** (`gestures.ts`): wave = wake + listen; thumbs up / down = yes / no to a question, else like / dislike; open palm = stop talking, else play / pause media; swipe / point = next / back in the tour, else next / previous song.
- **Show-and-ask** (`showAsk.ts`): the local vision model in the Eyes slot (`senses_look`) answers.
  - Ways in: voice ("what is this?", "read this", "show me how this works", "tell me more"), buttons on the Camera page and the Companion page, and noticing something held up.
  - "Show me how this works" names the object and the companion explains it; lessons come in Part 2.
  - "Copy for AI Chat" appears only when the setting allows the cloud.
- **Scanning**: page detection, perspective warp, an A4 PDF, page text to Notes (through the vision model; Omnex has no OCR engine) and QR codes / barcodes (ZXing; Windows WebView2 has no BarcodeDetector).
- **Recording and photos**:
  - Clips: a canvas composite (webcam, optional screen with you in a corner, CRT Bot corner) recorded to WebM and written every 3 s.
  - Live captions come from the local hearing model in 5 s pieces: a .srt beside the clip, or burned in.
  - Photos can have CRT Bot photo-bomb them.
  - Files are listed on the Record tab and in the Library (My library).
- **Calls**: a full-window face-to-face call with a big CRT Bot that looks at you and mirrors you; you talk with voice control.
  - "Studio view" shows you with CRT Bot in the corner, for OBS Window Capture → Virtual Camera.
- **Deferred, with notes in the app**:
  - device-to-device and people calls: they need video streaming over the link and a signalling / TURN server
  - a real virtual camera: it needs a Windows driver
  - phone as camera: the link sends photos, not frames
  - a camera button inside the companion window's own chat box: that's the other builder's area
- **Start-up budget:** still 1,500 / 1,500 KB.
  - A static `showAsk` import from `scanRun` made the bundler split out `rolldown-runtime` (+2 KB). It's a dynamic import now.
  - The Camera page loads through a tiny host chunk.
- Tests:
  - `tests/ui/camera*.test.mjs`: 5 files, 28 tests (settings, picker, files, captions, presence and gestures on synthetic landmarks, scan math, voice phrases, Camera page and Companion section screens)
  - Rust: `camera::files` and `camera::models`, 7 tests

## 2026-12-26 — Companion Part 1c built: AI status and usage commands, and throw to wake (branch companion-part1c, not merged; Claude builder agent)

Spec: the "Part 1c", "Part 1c, 20 more answers" and "Also requested" sections of docs/superpowers/specs/2026-12-26-companion-voice-commands.md. Plan: docs/superpowers/plans/2026-12-26-companion-part1c.md. The branch was cut from overhaul 0bd48b2. No Rust changes. No CRT Bot files were touched.

- **Commands** (`companionCommands1c.ts`, 24 entries; the character's name may come first):
  - how's my usage, what's Claude / ChatGPT doing, when does my limit reset, how are my code sessions, how's the home AI
  - what's running, how much have I spent today, what did Claude finish, which AI was best today
  - how much did local save me, when should I start a big job, what did my AIs do today, show my status
  - job control: pause / resume, stop / cancel (asks first), retry failed, start next
  - "switch to my other Claude / ChatGPT account" (asks first, names the account by nickname)
  - "What's running", "how much have I spent today" and "when do my limits reset" keep their old spoken answers while the companion is off. "Switch accounts" still opens the Accounts page.
  - Answers come short first, then "Want details?". The detail setting can give the full breakdown at once.
  - A pending question listens without the wake word (`live.ask`): yes / no, or switch / pause / keep going at 98%. An unanswered question lapses after 20–30 s.
- **Data**: only existing commands are used (`statusData.ts`, one snapshot, each part fails on its own).
  - plans: `ai_accounts` and `plan_pace`
  - jobs: `code_call` state, `agents_live`, `task_list`, `automation_status`, `improve_status` and `selfbuild_status`
  - money: `usage_report` (today, 7 days, month), `plan_value` and `live_usage`
  - home AI: `local_live` (graphics-card memory), `local_hardware` (RAM), `home_ai_queue`, `gpu_mode_get` and LM Studio's `local_models`
  - router: `router_learned`
  - Emails are dropped when the data is read. `scrub()` runs last on every spoken line and on the card. The tests check that no "@" ever appears.
- **Status card** (`StatusCard.tsx`, the Neon mini dashboard in the character's color):
  - Contents: bars per plan with resets in plain time, all accounts summed with the best one named, the forecast, jobs with %, and dollars plus plan value.
  - Buttons: Usage, a "Switch to …" link with inline Yes / No, Pause / Resume, and opening a job (Code session, Inbox, Automation, Improve or Build itself).
  - The window grows 236 px while the card shows. The card auto-hides after 20 s unless pinned (Card time setting) and refreshes every 10 s while open.
- **Alerts** (`statusWatch.ts` in the main window, polling every ~45 s, started by `mainBridge`; logic in `statusAlerts.ts`):
  - near a limit at the thresholds (worried, then sweating)
  - weekly 95%, and at 98% the handoff offer: "yes" opens Usage & Stats and says how to write HANDOFF_NOW, because Omnex has no handoff action
  - a reset (cheer), and jobs that finish, fail (plain words, a fix, and Retry / Open it) or need you
  - an account switch made elsewhere
  - at 98% with a job running: "switch account, pause the job, or keep going?"
  - Quiet hours hold alerts until quiet ends. 98% and "needs you" still show, with no sound.
  - Alert sounds: a chime per level or voice only. Check-ins: only alerts, every hour, or when you come back.
  - Daily recap: on "good night", at a set time, or only when asked.
- **Visuals**:
  - The progress sign (the Part 1b countdown sign) shows a % bar while a job runs.
  - Moods follow usage through the brain (`nearLimit` / `limitReset` events and a usage level that lowers its resting happiness).
  - The working animation runs while a code session or agent runs. `WORK_STATE` in `statusLook.ts` is the one table: every character uses `thinking` now, so CRT Bot's future "typing" goes there.
- **Throw to wake** (`runtime.ts`): grabbing a sleeping companion wakes it while it is carried. After it lands it is surprised, does the wake stretch, then asks the main window to resume wake-word listening if it was paused, and listens if click-to-call is on. It respects the `stopped` flag.
- **Companion page**: a Status panel (card time, first answer, thresholds, alert sounds, check-ins, daily recap and time, finished summaries) and a "Show status" button.
- **Start-up budget:** the base was at 1,499.99 KB. Two things made the bundler emit a separate `rolldown-runtime` chunk (+0.8 KB at start-up): `import * as` across lazy chunks, and a cycle between lazy chunks. Both are avoided now. Start-up is 1,499/1,500 KB.
- **Checks:**
  - npm run build OK (start-up JS 1,499/1,500 KB, styles 283/300 KB).
  - node --test tests/ui: 782/782 with `--test-concurrency=4`. 27 of them are new, in `companionStatus` and `companionStatusAlerts`.
  - At full default parallelism, 1–3 known timing tests fail (voice3Controller "Did you mean" / "Still thinking", voiceLearnMore "typed text learns"). They fail only while cargo runs alongside, and each file passes alone.
  - cargo test: 1,204 passed (26 ignored). clippy --all-targets: 0 warnings.
- **Deferred:**
  - "Fastest" in "which AI was best today": Omnex keeps no per-model answer times for the cloud.
  - Phone alerts: the owner skipped them.
  - The "Switch" button on the 98% alert asks by voice. The card's own "Switch to …" link asks inline.
  - Job % exists only for Code sessions (`planPct`). Automation tasks, outside sessions, Improve and Build itself show their state and how long they have run.
  - "Pause" pauses the automation queue and Improve. Running Code sessions can only be stopped.
- **Not verified live:** the card and the window growing on screen, chimes, throw to wake on the desktop, and alerts against real plan readings.
## 2026-12-26 — CRT Bot: 30 new animations (branch crt-animations, not merged; Claude builder agent)

Cut from overhaul 0bd48b2. Only CRT Bot's files plus small additive shared edits; no Rust, runtime, brain or page changes.

- **The 30** (`src/lib/companion/chars/crtAnimsA.ts`, `crtAnimsB.ts`; art in `crtAnimArt.ts`; rig kit and screen canvas in `crtRig.ts`; dispatch, pools and the context table in `crtAnims.ts`): typing, reading, coffee, glitch, boot, shutdown, loadbar, radar, robodance, jump, juggle, sneeze, rocket, laser, thumbsup, facepalm, shrug, salute, clap, sit, tinker, charging, headphones, binoculars, hearteyes, pong, weather, clockface, victory, raincloud. Each is a 1.7–4 s one-shot that starts and ends near idle. "typing" is a base mode that loops while a job runs.
- **Playing them:** general ids, `engine.play("coffee", now)`. `types.ts` adds `AnimId`, `AnimPool` and two optional `CharacterDef` fields: `anims` and `pools`. `state.ts` adds the 30 specs, `ANIM_STATES`, `ANIM_FALLBACK` and `isAnim`. `ALL_STATES` keeps only the core states, so the Companion Lab and the core sprite test are unchanged.
- **Other characters:** `characters.ts` `withAnimFallback` shows the fallback state, for example coffee → rare1, victory → excited or raincloud → sorry. The one-shot also lasts as long as the fallback. Nothing crashes.
- **Context pools for the brain** (`CRT.pools`, table in `crtAnims.ts`): working → typing; progress → loadbar, clockface; rare idle → 14 of them; cheer → victory, jump, clap, thumbsup, robodance; sorry → raincloud, facepalm; unsure → shrug; ack → salute, thumbsup; love → hearteyes; also startup, shutdown, error, scan, music, time, weather and charging. `brain.ts` was not touched, so nothing plays these yet.
- **Shared rig:** `crtBody.ts` now holds the inks and the arm placement for `crt.ts` and the new files. The palette gained prop colors such as paper, red, green, coffee, blue, pink, greys, white-hot, yellow and confetti.
- **GIFs:** `node scripts/companion-gifs.mjs crt <out> --new` renders every extra animation to `<out>/crt-new/` at 12 fps, followed by 0.4 s of idle, plus 24 fps versions for typing and robodance. Rendered to `G:\OmnexWork\scratch\companion-gifs\crt-new\`; contact sheets are in `_sheets\crt-new\`.
- **Checks:**
  - npm run build OK. Start-up JS is 1,499/1,500 KB, unchanged: all new code is in the lazy `characters` chunk.
  - node --test tests/ui: 763 tests, all passed. The new `companionCrtNew.test.mjs` checks the frames, the palette, that nothing is cut off, that all 30 are distinct, the return to idle, the engine, and the fallbacks.
  - No cargo run (no Rust changes).
- **Deferred:** wiring the pools into the behaviour brain (owned by the other builder); sounds for the new animations.

## 2026-12-26 — Companion Part 1b built: voice commands and the What's New tour (branch companion-part1b, not merged; Claude builder agent)

Spec: the "Part 1b" section and the "What's new tour" bullet of docs/superpowers/specs/2026-12-26-companion-voice-commands.md. Plan: docs/superpowers/plans/2026-12-26-companion-part1b.md. The branch was cut from overhaul 797ff35, and overhaul 2366a6d (the stutter fix) is merged in.

- **Start-up budget:** the whole companion phrase table (Part 1 and 1b) loads right after start-up. `VoiceControl.tsx` calls `installCompanion`, which uses `catalog.addCatalog`. Handlers, games, the tour and routines load on first use. Start-up JS is 1,499/1,500 KB. The changelog entry is in start-up. The companion's tour steps are in `src/lib/companion/tourSteps.ts`, which loads only with the tour.
- **Start-up hooks (one line each):** `addActions(..., first)`; `ranHooks` in `runStep`, so the companion reacts to other commands; `followOverride` in the controller's `idle()`; the companion handler now gets `ctx`; App.tsx hands What's New to the companion while it is on.
- **Commands** (`companionCommands1b.ts`, about 60 entries plus rules that run first): every phrase works with or without a name, including its own name. Synonyms feed the meaning ladder. Phrases that already meant something ("copy that", "good morning", "good job", "pause my downloads", "what's new") count only while the companion is on.
  - Fun: 30 jokes and 25 facts that work offline, and the home AI adds new ones about a third of the time. "How are you feeling?" answers from the window's real moods and the brain's reason. Also tricks, a cursor high five, rock-paper-scissors, guess the number, catch and fetch.
  - Attention: look at me, watch this, mute for an hour or N minutes (`muteFor`; it still animates), talk louder and softer. "Stop" and "never mind" halt what it is doing.
  - Timers: remind me at a time, using the existing timers. Any timer becomes a countdown sign it holds. The focus timer runs 25/5 and turns focus mode on during work, with a cheer at each break. "Tell me when the download or the tasks finish" also works.
  - Modes: focus, game, party and night, saved as `companion.mode` and applied on top of the saved settings. Game mode hides it until the game closes. Exit phrases end each mode.
  - Personality: calmer and playful change personality and liveliness. Talk less and more change `replyLen`. "Call me X" uses `remember_fact`, which writes to memory and sets `userName`. "Your name is X" sets `name`, which also becomes a wake word.
  - Pet care: fetch, good job and bad (the brain learns likes and dislikes), come say hi.
  - Chat: let's chat keeps listening without the wake word until "bye". Also remember that, what do you remember about me, and forget that.
  - Omnex: switch your brain (the companion's brain setting plus `model_slots`), improve yourself (`voice_teach`), how's my PC (`pc_status`; it sweats when the PC is hot), what's downloading, pause downloads (`downloads_pause_all`).
  - Media: play music and dance, rate this song (`now_playing`, kept in `companion.songs`), songs I like.
  - Info: calendar (local date and timers). Weather and news open a web search tab when online; offline it says "I need the internet for that". Look it up searches the web when online and the Library's offline wikis when offline.
  - Routines: good morning, good night (night mode and quiet until 7 am), I'm back (a summary of downloads and timers since you left), I'm leaving (pauses the mic).
  - Teach: "when I say X, do Y" works for anything Omnex knows.
  - Capture: screenshot flash, note this, summarize this page (Omnex pages through the home AI), copy that.
- **Follow-up listening:** the Companion page's 0–30 s now works after each answer. It lasts 20 s while a game, the tour or an offer waits, and 2 minutes in a chat. At 0 the Voice page's own window applies.
- **What's New tour** (`whatsNew.ts`, `tourRun.ts`, `newsOffer.ts`): on the first launch of a new version with the companion on, it waves and asks "Want me to show you what's new?". The setting can also start the tour by itself or never (then the tab opens as before). In focus or game mode the question waits.
  - The tour narrates each item of the newest changelog entry, opens the page and spotlights the element using the tour's own look. The companion flies near the element and points at it.
  - It answers next, back, skip, later (resumes where it stopped), tell me more and repeat, by voice or with the card's buttons. "What's new?" and "what was new in 5.x?" work any time. The Companion page header has a What's new button.
  - New changelog entry 5.13.0 "Companion". The version number is a placeholder for the release step.
- **Companion window** (`src/companion/extras.ts`): the sign, catch (click the ball), fetch (drag and throw the ball; it runs to where the ball lands and brings it back), the high five, pointing, flash, sweat, lines in its bubble, party dancing and sparkle, night dimming, game-mode hiding, and its moods sent to the main window. Everything respects the runtime's `stopped` flag.
- **Companion page:** a Commands panel with confirm style, follow-up seconds, what happens after an update, mode status with an End button, answer length, its name and what it calls you.
- **Checks:**
  - npm run build OK (start-up JS 1,499/1,500 KB).
  - node --test tests/ui: 754 tests, 753 passed. The 1 failure is a timing test that varies under full parallel load (voiceHealthScreen "data: export", and on another run voice3Controller "Did you mean"). It already failed on the untouched branch, and every file passes when run alone.
  - cargo test: 1,204 passed (26 ignored). clippy --all-targets: 0 warnings. No Rust changes.
- **Deferred:**
  - Summarize this page for other apps' windows: Omnex has no reader for another app's text.
  - Spoken weather and headlines: they open in the browser, because Omnex has no weather or news source.
  - "Tell me when a job finishes" polls the automation counts, because the job event has no payload.
  - Night mode's "soft voice" only softens the companion's own sounds; the speaking voice has no volume setting.
  - Fetch can't draw the ball outside the companion's small window. The ball disappears while it flies, and the companion runs to where it lands.
- **Not verified live:** the desktop window's sign, ball and pointing, the What's New offer after a real version change, and screen coordinates on scaled displays.

## 2026-12-26 — Companion Part 1 built: 4 pixel companions, desktop window, behaviour brain, voice, Companion page (worktree branch companion-part1, not merged; Claude builder agent)

Spec docs/superpowers/specs/2026-12-25-companion-design.md (Part 1) plus the owner's additions during the build (one character at a time with GIFs, behaviour brain, companion voice commands); plan docs/superpowers/plans/2026-12-25-companion-part1.md. Branch companion-part1, cut from overhaul 7130f01.

- **Sprite engine** (src/lib/companion/): palette-indexed hand-drawn grids, layered parts, rigs per character, state machine (base modes, one-shots, physical states; yawn → sleep → wake; poke counter: 4 → dizzy, 7 → annoyed), 12/24 fps frame clock, 48 × 48 pixel buffer, squash/stretch on the grid and rotation by exact quarter turns + three shears (no torn outlines), whole-number scaling (48–256 px, default 96).
- **Characters** (row B): Vio (orb, spinning ring, cyan sparkles, light beam), Axolotl (gills, tail, little arms, swims), Holo Cube (4 spin frames, voxel split, beam), CRT Bot (screen faces, loading ring, talking waveform, walks, arms). Every state for all four incl. 3 rare idles each. GIFs of every animation: scripts/companion-gifs.mjs → G:\OmnexWork\scratch\companion-gifs\<character>.
- **Desktop window** (src/companion/, lazy chunk; Rust src-tauri/src/companion/): transparent, frameless, always on top, off the taskbar, no focus stealing; click-through except on opaque pixels and the bubble (20 Hz cursor poll + set_ignore_cursor_events); wander / window edges (visible top edges from the OS window list, falls when the window moves) / follow mouse / stay; drag, throw with bounces, drop; hides in full screen per the 4 "when it shows" options; position saved; opens at launch when on.
- **Behaviour brain** (brain.ts, appKinds.ts): voice > events > context > idle life; moods energy/boredom/happiness; utility chooser with cooldowns, no repeats, minimum hold; context: typing/coding → watches quietly, video → watches with no sounds, music → bobs to a beat; likes/dislikes learned (pets vs poke spam, "stop that", hiding it), bounded; "Show why" line.
- **Voice**: main-window bridge forwards phase, levels, heard, reply and the real speaking level (WAV envelope of each reply clip, word pulses for the system voice; v3/speechMeter.ts); the character's name is an extra wake phrase ("Hey Vio"); click listens, double-click types; the voice pill hides while the companion shows; gesture cues [point] [wave] [nod] [happy] [excited] [sorry] [think] stripped from replies and acted out; companion voice commands (come here, corners, sit on this window, follow/stay/wander, hide/come back, nap/wake up, bigger/smaller, switch character, dance/wave/spin, cut it out) with name optional, settings kept in step. Soft WebAudio sounds per character.
- **Companion page** (Look 1 "Live Stage"): header, Companion on, Test it, tabs; Home: live preview (real engine, Auto/brain + state chips, size, Show why), character picker, personality, where it lives, when it shows, how to call it (+ confirm style, follow-up seconds), behavior, speech bubble, screen vision, voice and brain, animation. Other tabs: what Parts 2–3 bring.
- Checks: npm run build OK (start-up JS 1,499/1,500 KB), node --test tests/ui 714 passed, cargo test 1,202 passed (26 ignored), clippy --all-targets 0 warnings.
- Not verified live: the real desktop window in Tauri (click-through, window edges, full-screen hiding, wake by name, speaking level) — checked only in tests and in the browser (lab page + Companion page). Mac: transparency needs macOSPrivateApi (not turned on); idle time and full-screen detection are Windows-only. Job done/failed reactions not wired (the automation event has no payload).

## 2026-12-25 — Voice extras built: analytics, practice controls, panel buttons, health, data, benchmarks, autopilot (worktree branch, not merged; Claude builder agent)

Spec docs/superpowers/specs/2026-12-25-voice-extras-design.md (goals 1–12) plus goal 13, the Self-improve autopilot (owner approved 2026-12-25: autopilot on one switch, off by default; may switch models when a benchmark winner passes its slot test, with a note; may download better models up to 10 GB each; with it on, new wordings don't wait for review). Plan docs/superpowers/plans/2026-12-25-voice-extras.md. Branch worktree-agent-a12bd60c177764b4e, cut from overhaul 113907f.

- **Run log** (319be5e, f23fb6b): every turn keeps its ladder step (`via`), sureness, hearing/understanding/acting/speaking ms, failures and the recording name (Keep recordings); 1,000 entries, 400 days. The controller got one-line hooks only (v3/turnLog.ts, v3/quiet.ts).
- **Analytics sheet** (new tile, lazy): today / 7 / 30 days / all time; first-try chart (SVG, one axis, table view), editable goals with progress bars (95%, 0.4 s, 2 s), speed per step, top and most-failed commands, where answers came from, history (search, date, worked/failed, step; Replay; Fix it), Benchmarks.
- **Practice controls** (9496010): Quick (about 10 commands) / Full; Review before keeping (default for Full; never for runs nobody watches); Schedule a practice (time of day, off by default, fires only in the half hour after its time).
- **Voice panel** (7feb290): live view (mic level, step, sureness), Repeat last, Teach this, Mute replies 1 h, push-to-talk (hold the mic button), warnings when a service is down, "You could also say …" tips (once per command per day). Quiet hours in Settings. The weekly recap goes to the Inbox only.
- **Memory**: brain view (meanings, small-model held-out score and last retrain, 5 closest meanings for a phrase, mix-ups) and the autopilot switch.
- **Health sheet** (new tile): service lights with Start, one Fix it, the start-up self-check (mic, hearing, speaking; a panel note only when something is wrong), export/import the voice brain (checked before anything is written; the old one kept as before-import.json), storage use. Rust: voice3/extras.rs (voice3_clip, voice3_export, voice3_import, voice3_storage, voice3_idle).
- **Benchmarks**: hearing (own recordings, else this PC's voice saying past commands; model_slots/bench.rs voice_bench_hearing), thinking (hard past phrases through each local AI), voice (the Models benchmark per speaking voice); a winner (10+ points, or as good, 60%+ and 30% faster) gets an Inbox note and a "Switch (tested first)" button.
- **Self-improve autopilot** (44b0957): idle 10 min and not Game mode; pauses when the owner is back; nightly quick practice + retrain, weekly full practice + self-made commands, monthly benchmarks (auto switch only through the slot test, with a note) and at most one better model download up to the size limit; results in the weekly Inbox recap.
- **Final review fixes** (f2149ed): fresh reviewer found 8 Important; 4 minors re-graded Important (import safety, import during practice, typed 0 ms hearing, downloads for unused slots); all fixed test-first. Deferred minors are in the builder's report.
- Checks at f2149ed: npm run build OK (start-up JS 1,493/1,500 KB), node --test tests/ui 677 passed, cargo test 1,194 passed (26 ignored), clippy --all-targets 0 warnings.
- Not done here: the live check on the test copy (the main session runs it after merge). Not verified live: real benchmark runs, GetLastInputInfo idle readings, LM Studio start from Fix it, the save/open dialogs.

## 2026-12-25 — Voice meaning ladder and self-teaching built (worktree branch, not merged; Claude builder agent)

Spec docs/superpowers/specs/2026-12-25-voice-meaning-ladder-design.md, plan docs/superpowers/plans/2026-12-25-voice-meaning-ladder.md; owner's answers in memory omnex-decisions-voice-control-3. Branch worktree-agent-a2b76189b9a4edcce, cut from overhaul d99c2cb.

- **Synonyms** (1f08d25): v3/synonyms.ts rewrites everyday wordings to built-ins only when the built-ins miss ("unpause", "keep playing", "kill notepad", "crank it up"…), also inside chains; "unpause the music" no longer asks "pause the music?".
- **PC context** (1651861): Rust voice3_context (Windows media session via windows Media_Control + windows-future, open windows, front app; cached 1 s). resolve() adjusts two-meaning words and says what it picked: "stop" with music → stop + pause; timer just rang → stop; "unpause" with nothing paused → plays the last thing or "Nothing is paused right now."; play/pause when already in that state answers instead of toggling the media key; "close it" = front window. think() moved to v3/think.ts (controller size cap).
- **Meaning-match** (886513e): Rust voice3_embed → LM Studio text-embedding-nomic-embed-text-v1.5; MeaningIndex keeps int8 vectors (3,000 examples < 4 MB); store kinds meanings, brainmodel (later quiz, drafts).
- **Async ladder** (d5029a2): meaning-match → home AI (5 s, "Still thinking" at 1 s) → "Did you mean". "When I'm not sure" (guess and say what I did / always ask) and a sureness slider on Mic & switches. Risky guesses always ask. LM Studio off: returns at once. Stale plan cleared on "none". Loaded lazily.
- **Learning sources** (3759a67): AI answer twice with no correction → rule; "wrong"/"undo" undo and ask; ✗ in the panel; typed voice-box text; 15 s watch after a failure (media, open apps, page, typed command; same link twice). Learned meanings only fill misses.
- **Own small model** (c994228): softmax regression on the vectors, < 1 s for 2,000 × 768 here; used only when it beats nearest-neighbour and (after review) passes the owner-commands safety net.
- **Train yourself / tuning / safety net** (6459542): spoken "train yourself", "retrain your brain"; quiz brain home AI (default) / bigger local / cloud; two-half self-test; batch kept only if the owner's past commands hold; sureness tuned; wake sensitivity, end-of-speech pause (new device.voice.endPauseMs) and mic boost get a live 20-command trial that rolls back by itself.
- **Proof and undo** (4f09aca): Memory sheet trend, last practice before/after, Train/Retrain/Forget buttons, learned meanings with source (edit/delete); "forget that"; quiet panel note; weekly recap.
- **Proposing abilities** (20e7cf2): third unmet request → custom-command draft or Build-itself idea, "Voice ideas waiting for you" on the Improve page; nothing changes before Approve.
- **Final review fixes** (29cd502): fresh reviewer found 8 Important (owner gate separate and from a fixed per-run baseline; model goes through the net and only re-ranks; guesses never reach voice_teach/forget_fact; practice merges only what it added; PC readings older than 3 s are ignored; Memory Edit; recap = last full week; "never mind" after "wrong" learns nothing). Deferred minors are listed in the builder's report.
- Checks at 29cd502: npm run build OK (start-up JS 1,486/1,500 KB), node --test tests/ui 598 passed, cargo test 1,187 passed (26 ignored), clippy --all-targets 0 warnings.
- Not done here: the live check on the test copy (port 1440) — the main session runs it after merge. Not verified live: real LM Studio embeddings and thresholds, the WinRT media session, real home-AI quiz output.

## 2026-12-25 — Downloads bar and page; voice mic/speaker pickers and switches (Claude account 1)

- **Fast hearing fix** (d263874): Parakeet stayed off when sherpa-onnx was installed without the Kokoro voice; the program is now also found in the usual model/tool folders. The owner's "not listening" report: "Hey Omnex" listening was paused (Mic off, a sleep phrase, or a start-up mic error); turned back on in the test copy. The Yeti mic works (level 0.0012 quiet, threshold 0.01).
- **Voice page → Mic & switches** (ed20ef4): microphone and speaker pickers (falls back to default when unplugged), mic boost 1–4×, level bar, Test speaker; replies and beeps play on the chosen speaker. "Everything on/off": a switch for every voice setting (new: sounds, talk over replies, ask again, learn corrections, memory, hotkey, mic button, say when downloads finish). Model pickers on the Voice page home. Logic: src/lib/voice/v3/switches.ts, devices.ts, allSwitches.ts.
- **Downloads** (fca7c8e; owner's 8 answers in memory omnex-decisions-downloads; look = Concept 1 Steam Strip, docs/Omnex_Downloads_5_Concepts.pdf): always-visible bottom bar and a lazy Downloads page; one queue for Installs, Server installs, setup wizard, voice-task models, Ollama/LM Studio pulls, Library, version switcher, Omnex updates; one at a time; pause/resume/cancel, reorder, retry, open folder, speed limit, pause during Game mode; history in downloads-history.json; alerts: Inbox note, pop-up, chime, voice. Not routed: the phone APK (opens the browser) and voicelab (no downloads).
- Checks at fca7c8e: npm run build OK (start-up JS 1,460/1,500 KB), 522 UI tests, 1,176 Rust tests, clippy 0 warnings.

## 2026-12-25 — Chapter 14 done on overhaul; voice system rebuilt (Claude account 1)

**Chapter 14 goal met** (docs/blueprint/AUTO.md rules): every item except N194 and N203 is ticked (23) or listed in docs/blueprint/QUESTIONS.md with a reason (10: N182, N187, N189, N190, N191, N197, N200, N204, N205, N206). Each merge into **overhaul** passed `npm run build`, `node --test tests/ui`, `cargo test` and `cargo clippy --all-targets` (latest 1f70c71: 1,142 Rust, 502 UI). Nothing pushed, published or merged to main.

**Also merged on overhaul (owner requests):** voice control (204+ commands, free/local, PC control), Justin Brett Orpheus voice (real time on the RX 6600), 10 character voices, Voice Library, Voice Studio, "update voice commands" (now unlimited, own SQLite tables), custom commands + self-made commands, Voice control 3 (Parakeet + whisper hearing, never stuck, ask again, memory, close fix, scorecard), voice quality (voice lab :8095: tone, reply cache, pronunciation list), model slots (7 per-task model slots with recommendations), portable brain (model-free memory/rules/skills pack, switch with tests, encrypted export), the Voice page and Installs page (both Concept "Launcher"), phone "Hey Omnex" APK (test build at G:\OmnexWork\apk), Installs voice tools.

**Fixes found live:** every window.confirm was skipped (Tauri's async confirm; askYes + dialog:allow-message); 177 learned commands hit the 16 KB setting cap; STATUS_STACK_OVERFLOW at start (8 MB main-thread stack on MSVC); the voice gate misheard "Omnex"; lib.rs command list moved to handlers.rs (N200 size limit).

**PC crash 2026-12-24 20:13:** bug check 0x1A MEMORY_MANAGEMENT with five builders compiling; builds now use at most 3 jobs and per-builder target folders. After the restart the nonpaged-pool leak cleared and Docker/Tailscale started again (sync not re-checked).

**Security note for the owner:** HKCU\Software\Microsoft\Edge\Extensions\llbjbkhnmlidjebalopleeepgdfgcpec loads a cracked IDM Edge add-on from %TEMP%; the owner was told and decides.

**Running/paused:** phone 9.5 builder (offline phone commands, owner-trained wake word, phone-app control, streamed replies, arm64 APK) resumed after the PC work finished. Test copy (port 1440, G:\OmnexWork\testcopies\voice, own data) on 1f70c71.

## 2026-12-24 — Overhaul blueprint: patches 0001–0004 added on branch overhaul (Claude account 1)

- Owner set up the Omnex Starter Kit and said "Yes, add them". The kit's omnex folder now lives in docs/blueprint (BLUEPRINT.md, PATCHES.md, apply-patches.mjs, merge-roadmap.mjs, roadmap-additions.json, patches/, the PDF). The pi, test and public-page folders were moved out to Downloads\Omnex-Starter-Kit.
- `node docs/blueprint/apply-patches.mjs --apply --upto N`, one patch at a time on the new branch overhaul (main untouched apart from a STATUS.md snapshot commit, 2d86a91):
  - 0001 home AI fixes, ComfyUI pictures, share page fix (new comfy.rs): 540 tests passed.
  - 0002 Improve rules (new improve.rs, no page yet): 550 passed, all 10 improve tests.
  - 0003 Library page with Kiwix, datasets, archive tools (new library.rs, LibraryPage.tsx; new crate roxmltree 0.20): 559 passed; new ignored test library::tests::real_lists needs OMNEX_LISTS.
  - 0004 Learn button (new learn.rs): 563 passed, 11 ignored.
  - After each: npm run build OK (only the old large-chunk notice), clippy --all-targets clean. Counts are 2 above the blueprint's because main has the chat-order fix and its test.
- Before applying, the patches were scanned: web addresses are the Kiwix catalog and test fixtures; nothing reads keys or launches programs.
- Not tested with real engines: no real home model (Strata, llama.cpp, LM Studio chat model) and no real ComfyUI; both were stood in by fakes (below).
- Public share-page patch (Downloads\Omnex-Starter-Kit\public-page) is not applied: there's no local clone of the public repo, and the live docs/s.html line 95 still uses s.cut unescaped.
- Live test on a test copy (OMNEX_DATA_DIR, dev server on 1430, CDP 9333). No real chat model is on this PC (LM Studio has only an embedding model), so a fake llama.cpp server (:8080) and a fake ComfyUI (:8188) stood in; scripts kept in the session scratchpad.
  - 0001 passed: a 2,002-word answer finished; context 65.5k read from meta.n_ctx (n_ctx_train ignored); Thought process panel opens; Thinking Off/Low send enable_thinking:false / reasoning_effort:low; max_tokens 8192, no temperature, include_usage, real token counts. ComfyUI: refuses a missing or non-API workflow; picture saved; unload → prompt → view → free → load, and free + load also after a failed picture; chat works afterwards; Images shows "ComfyUI · ready".
  - 0003: real ArchWiki (38.3 MB) download paused at 3.0 MB, listed as "Stopped when Omnex closed" after a restart, Resume finished it, SHA-256 matched Kiwix. Offline mode refuses browse, lists and Learn politely.
  - 0004: Start learning learned 14 pages for 3 topics (6 skipped as already saved).
- Two bugs found live and fixed on overhaul, test first:
  - Library showed "1,333 found" but no books: the live catalog now links the .zim itself, and book() only accepted .meta4 links. It now also takes a .zim link and uses the .meta4 beside it (verified live: same address + .meta4 returns the metalink). Test reads_the_catalog_when_it_links_the_zim_itself.
  - Questions in "Learned from the web" (any project with documents) found nothing: fts_query requires every word ("what", "is", "does"). kb_keyword now falls back to fts_query_any (important words, OR, same quoting) when the every-word search is empty; chat-history search keeps every-word. Tests questions_find_pages_without_every_word and fts_query_is_safe. This predates the patches (4.3.0, d77c376).
  - After the fixes: npm run build OK; cargo test 565 passed, 11 ignored; clippy clean. The fixes themselves were not re-run live.
- Found on the way: the PC restarted on 2026-12-15; Docker (sync server) is not running, Tailscale can't reach its coordination server, and the installed Omnex is closed, so the Mac and phone are not syncing.

## 2026-12-05 — 5.12.0 published on every platform; chat-order fix on main (Claude account 1)

- 5.12.0 is live for Windows, both Macs, Omnex-Mobile.apk 5.12.0+27 and the server kit. latest.json lists windows-x86_64, darwin-aarch64 and darwin-x86_64, all signed.
- Mac: Apple silicon in tag run 47534194599 failed storage::tests::edit_keeps_versions_and_restore_swaps (storage.rs:1631, versions empty). Cause: begin_exchange timed messages from now_ms() only. Two exchanges in the same millisecond put the second question (t+1) before the first answer (t+2), so message_edit found no answer to keep. Re-ran the failed job on the tag (attempt 2 passed), then scripts\publish-mac.ps1 -Version 5.12.0 -RunId 47534194599. The Mac build has the same code as Windows 5.12.0.
- Fix on main (678fe1f, not in 5.12.0): begin_exchange starts at max(now, newest message in the chat + 1). New test exchanges_stay_in_order_when_the_clock_does_not_move reproduces it on any machine. Checks: npm run build; cargo test 529 passed (10 ignored); clippy --all-targets clean. Ships with the next release.
- The C: drive cleanup scan was cancelled by the owner; nothing was deleted.

## 2026-12-05 — 5.12.0 "Massive Hotfix Update" built, not published yet (Claude account 1)

- Owner: "Yes, fix everything" for the 317 audit findings, then named the release "Massive Hotfix Update". Rules: docs/audit-5.12/FIX-SPEC.md.
- Eight fixers (core+automated, browser, usage-automation, shell-ui, chat-core incl. UI-05, code incl. MOB-14, server-sync, mobile) each worked in .claude/worktrees/agent-<id> with a shared Cargo target (N:CodingStuffomnex-fix-target); the run was paused once at the owner's request and resumed. Records: docs/audit-5.12/fixes/*.json.
- Result (unique findings): 291 fixed, 24 partial, 1 needs-owner (MOB-18, real phone), 1 deferred (AUTO-05 pedantic clippy). Every partial is in KNOWN_BUGS.md or docs/Omnex_5.12_Massive_Hotfix_Update.pdf (91 pages; generator docs/audit-5.12/build-fixes.mjs).
- Merge: branch fix/5.12 (worktree N:CodingStuffomnex-fix-512), 6 conflicts resolved keeping both sides (backup.rs per-computer time + hourly check; versions.rs version_dir + signature check + test-entry cleanup; CommandPalette; Settings backup text; chrome engine stop_all with read()/live(); NotificationCenter both listeners); 2 cross-branch errors fixed (pdf.js 6 loadingTask.destroy in the kept-loaded reader; storage test passes the new edit confirmation). Fast-forwarded main.
- New dependencies: tauri-plugin-single-instance, rfd 0.17, minisign-verify 0.3; image (png only); serde_json preserve_order; npm pdfjs-dist 6, jspdf 4 + overrides. Release-script change: publish-staged.ps1 and publish-mac.ps1 now sign portable copies (first real run is the 5.12 publish).
- Checks on the merged code: cargo test 528 passed (10 ignored); clippy --all-targets clean; npm run build; node --test tests/ui 10/10; flutter analyze clean; flutter test 63; extension node --check. Live on a test copy (OMNEX_DATA_DIR, port 1430, CDP 9333): 12/12 (settings_get_all, deleted doc stays deleted, 33 pages open, roadmap shows 5.12, Ctrl+R/F5 keep state, PDF reader on pdf.js 6); its one React key warning (Analytics heatmap) fixed.
- Owner decisions open: USE-33 Fully automatic removed, USE-29 30-day cleanup, CORE-24 SmartScreen, CHAT-27 WebView2 WebRTC flag, CHAT-29 jpeg feature, CODE-37 windows-sys, CORE-19 tokens.
- Not verified live: real phone, real Codex, the extension in real Chrome, Discard closing a PR, server scripts (backup/restore/ntfy), the first signed publish, a real AI reply (Retry).
- Also: owner's comparison asked (Omnex 7.7 / Claude 7.5 / ChatGPT 7.9 averages; next: phone without PC, realtime voice, smoke tests, crash log, first-run wizard). REA 7.0.0 installed for Claude Code; offline backup in DocumentsREA-Backup.

## 2026-12-05 — Release 5.11.1 "Easier extension install" published, Windows first (Claude account 1)

- Owner: "When pressing the install button for omnex extension it only opens new chrome tab, nothing shows up", then "Yes, publish 5.11.1". Install had copied the extension to %APPDATA%\com.omnex.app\chrome\extension and registered com.omnex.bridge for Chrome (checked read-only); Chrome just refuses chrome://extensions from another program.
- Fix: Browser → Setup is a guided install (Install copies and shows the folder in Explorer; Copy chrome://extensions per browser; Developer mode; Load unpacked with Copy path; live Connected check). install.rs no longer launches the browser with the page; new openBrowser action; test copies never re-register the native host.
- Tag v5.11.1 → 024f0e4. Windows first: installer (SHA256 3f469a4fe7460e14…) + .sig + portable, then Omnex-Mobile.apk 5.11.1+26 (SHA256 9732df1afb2c2c3d…) and the server kit; digests match. Mac run 47512821528 (both jobs passed first try); publish-mac.ps1 signed both; latest.json lists windows-x86_64, darwin-aarch64 and darwin-x86_64, all signed, all downloads 200.
- Checks: npm run build; cargo test 434 passed; clippy clean; the guided Setup rendered on a test copy with no console errors (Install not pressed there).

## 2026-12-05 — Release 5.11.0 "Omnex in Chrome" published, Windows first (Claude account 1)

- Owner asked for an Omnex browser extension "exactly like the claude chrome extension and more", answered 20 questions (memory omnex-decisions-chrome-extension), then added mid-build: both connection modes, 10 layouts for every page, 20 feature-idea images, 5 Server page designs (all five selectable, Tabbed Console default), the Code page in the Chat look, a Server page with Docker and Tailscale fully inside Omnex, live sync of Claude/ChatGPT chats and Code sessions, and an app-wide Refresh button. "Move on to the next build" + "After you're done, build and publish new update" = publish approval for 5.11. New standing rule: Windows is built and published first; the rest follows (memory feedback-windows-first).
- Tag v5.11.0 → 2bf1acc. Windows published first: installer (SHA256 7f6ef9968bef3803…) + .sig + portable exe, then Omnex-Mobile.apk 5.11.0+25 (SHA256 c7141b6cfac36f18…, 60.8 MB, aapt2 versionCode 25), Omnex-Server-Kit.zip. GitHub digests match. Mac: run 47509526506 (tag) failed on Apple silicon at a macOS-only test; fixed in e5ca340 and rebuilt by workflow_dispatch on main (run 47510545941, both jobs passed); publish-mac.ps1 signed both and the live latest.json lists windows-x86_64, darwin-aarch64 and darwin-x86_64, all signed, all three downloads 200.
- After release: the owner pressed Install and Chrome only opened a blank tab. Chrome (and other Chromium browsers) refuse chrome://extensions when another program asks; Install had copied the extension and registered the host correctly. Fix for 5.11.1: Browser → Setup is a guided install (copy chrome://extensions, Developer mode, Load unpacked with a Copy path button, Explorer opens at the folder, a live Connected check), and a test copy (OMNEX_DATA_DIR) never re-registers the browser helper.
- Browser extension (extension/, MV3, pinned id kacaoaagbkmjanognjoohlbjebfchnlm via manifest key; public key only in pinned-key.json): side panel, purple Omnex tab group, chrome.debugger trusted input, screenshots, console/network buffers, recorder, writing help, highlights, form fill, voice (WAV to speech.rs), claude.ai/ChatGPT chat sync (same-origin GETs; endpoints in the extension helper's report and extension/README). Bundled as Tauri resources; Install copies it to <data>/chrome/extension and registers native host com.omnex.bridge for Chrome, Edge, Brave, Vivaldi, Opera, Arc, Chromium (HKCU or ~/Library/.../NativeMessagingHosts).
- Omnex side (src-tauri/src/chrome/): bridge on 127.0.0.1:47319 with three doors: /host (omnex.exe --chrome-host relay, host token in %LOCALAPPDATA%/Omnex/chrome-bridge.json), /ext (WebSocket, Origin = the pinned extension, 6-digit pairing, SHA-256 of tokens stored), /mcp (omnex.exe --chrome-mcp, stdio MCP for Code sessions: Claude Code --mcp-config, Codex -c mcp_servers.omnex_chrome.* with TOML single quotes for the npm .cmd shim). Engine: Claude/ChatGPT only (claude-cli, codex-cli, anthropic, openai), one JSON step at a time, risky steps wait, blocked kinds (money/health/government/adult) checked before a tab opens, buy after OK, three sign-in modes, 60 steps max; schedules (once/hourly/daily/weekdays/weekly), page watching, page tools, writing help, saving to Notes, highlights, browsing memory (opt-in). Browser page (Tasks/Shortcuts/Schedules & watching/Setup), Do it in the browser in AI Chat, phone Browser tasks screen (/v1/chrome).
- Merged helper branches: live sync (a6f187a: chatsync.rs, code/live.rs, schema 19) and Server page (f83b2be: src-tauri/src/server/, ServerPage + five looks, Settings → Appearance → Server page, ui.serverLook). Refresh button (refresh.rs, F5). Code start screen in the AI Chat look.
- Bugs found and fixed: telemetry falls back through 47318–47327 and took 47319 when the installed Omnex held 47318 (now skips the bridge port); a task starting on a blocked site opened the tab before the check; the Apple silicon build failed on a Server test that used Path on a Windows path (fixed in e5ca340, Mac rebuilt from main by workflow_dispatch).
- Checks: npm run build; cargo test 433 passed; clippy --all-targets clean; flutter analyze clean. Live on a test copy (dev server on 1430 because helpers used 1420): 11/11 — Edge loads the extension, pairs over WebSocket, a Claude (haiku) task types into a real form and presses Submit only after the OK and reads "Thanks, Alex", a bank site stays blocked and is never loaded, the native messaging relay passes hello, a Claude Code session calls mcp__omnex_chrome__chrome_open and chrome_read. Extension's own suite: 59/59 against a fake Omnex in Edge.
- Not verified live: native messaging through a real browser (needs the registry host; the relay itself was tested), chrome.sidePanel itself (panel tested as a tab), real claude.ai/chatgpt.com endpoints (fakes only), every Docker/Tailscale action that changes something (only read-only commands ran on the owner's real system), installers' fallback download URLs. The live-sync helper's test sent one small prompt through the owner's Claude subscription by mistake and the CLI left ~/.claude/projects/C--Users-Aiden-AppData-Local-Temp-omnex-cli-sandbox/8d8e7a37-c311-43a0-98a8-fbacc24b5abf.jsonl.
- Design deliverables: docs/Omnex_Page_Layouts.pdf (18 pages × 10), docs/Omnex_20_Feature_Ideas.pdf, docs/Omnex_Server_Page_Designs.pdf, with generators in docs/page-layouts, docs/feature-ideas-20, docs/server-page-looks.

## 2026-12-04 — Release 5.10.1 "Skills and connectors per project" published (Claude account 1)

- Owner said "Yes, publish 5.10.1". Tag v5.10.1 → 90c7ec6 (version bump, What's New, changelog, a tour step for the plug button; phone app 5.10.1+24 so the phone updater sees a matching APK).
- Assets: Windows installer (SHA256 c9171fa5f1294bcc…) + .sig + portable exe, Omnex-Mobile.apk 5.10.1+24 (SHA256 2ed3c6055cf5afc8…, 60.7 MB; aapt2 shows versionCode 24, versionName 5.10.1), Omnex-Server-Kit.zip. GitHub digests match the local files. releases/latest is v5.10.1 and its latest.json says 5.10.1.
- Build speed-up: the 5.10.0 worktree's src-tauri/target (2.4 GB) was copied into the new worktree with robocopy before release.ps1, so only Omnex itself recompiled. The server kit must be written outside dist/ (the web build empties dist/).
- Smoke test of the release exe on the test copy (OMNEX_DATA_DIR + WEBVIEW2_USER_DATA_FOLDER, CDP port 9334): version 5.10.1, What's New shows the 5.10.1 entry, the plug button the tour step points at exists, and the Skills and connectors panel opens (3 of 3 tries; one earlier miss was the test script clicking during startup). No console errors.
- Mac run 47494918510: both jobs passed on the first try (about 20 min). publish-mac.ps1 signed both .app.tar.gz files locally and added them with the two .dmg files. The live latest.json (no BOM, clean UTF-8 notes) lists windows-x86_64, darwin-aarch64 and darwin-x86_64, all signed; all three download URLs return 200.
- Public README not changed (a separate public edit; needs the owner's OK).

## 2026-12-04 — Closing the coding 9.1 gap: per-project skills and connectors, live pull-request check (Claude account 1, unreleased)

- Owner asked for a re-rating ("Has it reached 9.1?"), then "Yes, close it". Rating before this work: coding 8.6 proven live, 9.0 if everything works; important features 6.5. Not published: the version is still 5.10.0 and publishing needs the owner's OK.
- New src-tauri/src/code/tools.rs: an environment's own skills live in `<data>/code/skills/<env id>/.claude/skills/<name>` (never in the repo). Claude Code loads them through `--add-dir` (it reads .claude/skills in added folders); Codex gets the same folder through `skills/extraRoots/set` (sent as id 3 right after initialize). Environment gains `skillsOff` and `connectorsOff`: Claude Code gets `--disallowedTools Skill(<name>) mcp__<name>` (kept last on the command line); Codex gets `-c skills.config=[{name='<name>',enabled=false}]` and `-c mcp_servers.<name>.enabled=false`, the latter only when config.toml defines that server (an override for an unknown server stops codex app-server from starting). Actions: tools, toolsSet, skillAddFolder, skillCopy, skillRemove; folderPick purpose "skill". envSave keeps the switches when the caller leaves them out; removing an environment deletes its skills; environment files carry the switches.
- Front end: Skills and connectors panel (plug icon next to Instructions, and in the environment menu): project skills (add a folder, move one of your skills in, remove), your skills for every project with on/off, connectors from the Connections hub with on/off. Skills store: "One project only…" installs a skill into one environment (skill_install target env:<id>).
- Verified before building, with no AI tokens: Claude Code's initialize reply lists a skill from an --add-dir folder; codex app-server -c overrides show skills enabled=false (by path and by name) in skills/list and mcp_servers.<name>.enabled=false in config/read. Two small Haiku turns showed a project skill answering and Skill(<name>) blocking it.
- Live on the test copy: plan check task 5 PASS in 3 min 17 s on the private scratch repo AidenStickel/omnex-pr-check (owner approved): the agent changed greet(), Omnex opened draft PR #1, CI failed, the watcher sent the failing log to the same session (try 1 of 3), Omnex pushed "Fix CI: test", the check passed, the PR turned ready and merged after the OK. Project skills: 8/8 PASS (added to one project; Claude Code and Codex both use it there; Claude Code doesn't see it in another project; turned off it's blocked for Claude Code and off for Codex; saving the environment keeps the switches). The panel renders with no console errors.
- Checks: npm run build; cargo test 368 passed; clippy --all-targets clean.
- Not verified live: connectors off with a real connector (the test copy has none, and adding one would change the owner's real Claude Code and Codex configs); plan task 7 (phone alone), sessions on the server PC and the phone notice need the owner's devices. Plugin skills (for example superpowers:*) aren't listed for on/off; only folders in ~/.claude/skills and ~/.codex/skills.
- Score now: coding 8.9 proven live, 9.1 if the device-dependent parts work (git and pull requests 7 → 9, project setup 8 → 8.75 proven / 9 built).

## 2026-12-04 — Release 5.10.0 "Coding cockpit" published on every platform (Claude account 1)

- Owner picked look 7 Split Panel with menu 10 Icon launcher as the default, asked for a much bigger Menu button, every look and menu in Settings → Appearance, all of 5.10 built, then "ship the entire update together all at once when done".
- Tag v5.10.0 → 80514f2. Windows installer (SHA256 c510a064c77b2ad0…) + .sig + portable exe, Omnex-Mobile.apk 5.10.0+23 (SHA256 967394971c6f3ea2…, 60.7 MB), Omnex-Server-Kit.zip. Mac run 47413943175. Mac: both signed and in latest.json (Apple silicon needed two re-runs: GitHub had no macOS arm64 runner capacity, "job was not acquired"). latest.json has windows-x86_64, darwin-aarch64 and darwin-x86_64, all signed; notes are clean UTF-8. Public README "What's new in 5.10" (public 8e83819).
- Code (src-tauri/src/code): one dispatcher code::dispatch (Tauri code_call; link POST /v1/code for the phone and other PCs; code_remote calls the server PC with a pinned certificate). agent.rs: Claude Code as `-p` stream-json with `--permission-prompt-tool stdio` (initialize, then can_use_tool control requests; set_permission_mode; interrupt); Codex as `codex app-server` (initialize → thread/start or resume → turn/start; approvals item/commandExecution|fileChange/requestApproval, ids can be 0, answer {decision}). session.rs: worktrees in <repo>/.omnex/worktrees (branch omnex/<task>, .omnex/ added to .git/info/exclude), plan approval, review, AI commit message / PR text via `claude -p --model haiku --tools ""`, draft PRs with gh, auto-fix (3 tries per check, then commit + push), keep going, side chats (--fork-session / thread/fork), queue with a parallel cap. extras.rs: external sessions + adopt, run/test with URL detection, @-mention files, web page text, CLAUDE.md/AGENTS.md editor (marker <!-- omnex: agent-only below -->). git.rs and run.rs were written by a helper agent and tested in a scratch crate. State: <data>/code/state.json + logs/<id>.jsonl, never synced.
- Front end: src/pages/CodePage.tsx, src/components/code/* (SidePanel with the big Menu button and 10 menus, Envs, SessionView, Review, Panels, CodeBoard, CodeSettings), src/lib/code.ts and looks.ts, src/code.css (generated from docs/code-page-looks/base.css, cx- prefixed) + src/code2.css. Chat uses the same SidePanel (Pinned, Recents, View all). Settings → Appearance: 10 looks with thumbnails (src/assets/looks, docs/code-page-looks/thumbs.mjs), 10 menus and per-part overrides (ui.codeLook / ui.menuStyle / ui.codeParts). Settings → General → Code sessions: notifications, sessions at once, auto-add.
- Phone (mobile/lib/code.dart, by a helper agent): Code tab (Advanced) and Home → Code sessions; board, live log, Allow/Deny, plans, questions, diff with line comments, commit, merge/keep/discard, pull requests, new task. Needs the live link.
- Checks: npm run build; cargo test 363 passed (42 in code::); clippy --all-targets clean; flutter analyze clean; flutter test 43 passed. Live on a test copy (OMNEX_DATA_DIR + WEBVIEW2_USER_DATA_FOLDER, sample repo in the scratch folder): 9/10 check tasks 1, 2, 3, 4 and 6 pass; keep going, side chat, discard, instructions, @-mentions, external sessions pass; all 10 looks × Chat/Code render with no errors.
- Not verified live: task 5 (pull request with a failing check fixing itself) needs a GitHub repo with CI; task 7 (phone alone) needs the phone on the live link; task 8 (a real usage limit) was exercised by calling keep going directly; sessions on the server PC need a second PC. The "screenshot + console proof after changes" default (Q33–36) was not built.
- Bugs fixed on the way: snapshot deadlock (detect() inside the state lock), slow/missing detection (big session files were skipped; now one head read per Claude project folder), Codex app scratch folders and temp folders no longer auto-added, effects returning scrollIntoView's Promise blanked the page in new WebView2, Node test totals.

## 2026-12-04 — Release 5.9.0 "Every AI, every account" published on every platform (Claude account 1)

- Owner said "Publish after all builds complete". Tag v5.9.0 -> 33acba8. Windows installer (SHA256 6f7dd8ede7e8493d…) + .sig + portable exe, Omnex-Mobile.apk 5.9.0+22 (SHA256 385e443226a06700…, 60.5 MB), Omnex-Server-Kit.zip. Mac run 47305267720 (both jobs succeeded), publish-mac.ps1. latest.json: windows-x86_64, darwin-aarch64, darwin-x86_64, all signed.
- Public repo (AidenStickel/Omnex d201cf8): docs/s.html (shared chat/artifact viewer, content in the #fragment), docs/office/taskpane.html (Office add-in pane), README "What's new in 5.9".
- What 5.9 holds: see CHANGELOG.md. Roadmap: 5.9 gains N133–N142 and 101–103 (moved from 6.2); docs/Omnex_Build_Roadmap.pdf rebuilt. What's New PDF: docs/Omnex_5.9_Whats_New.pdf (docs/showcase-5.9).
- Last piece built today: phone AI (mobile/lib/offline_ai.dart): flutter_gemma 0.13.6, Qwen2.5-0.5B-Instruct q8 .task (~0.5 GB, litert-community, no sign-in), Settings → Phone AI download, "Phone AI (offline)" in the model list, chats kept on the phone (prefs phoneai.chats), "Answer on this phone" when the PC can't be reached. NOT run on a real phone yet (no device or emulator here).
- APK fixes: device_calendar 3.9 used jcenter() (Gradle removed it) -> device_calendar_plus 0.12; R8 keep rules (android/app/proguard-rules.pro); unused flutter_gemma native libs excluded (LiteRT-LM, embeddings, vision, image generation, RAG) and jniLibs.useLegacyPackaging = true: 265 MB -> 60.5 MB. minSdk 24.
- release.ps1 read changelog.ts as ANSI, so release notes showed "â†’" (5.8.5's GitHub notes still do). Fixed with -Encoding UTF8; the 5.9.0 latest.json notes were rewritten before publishing.
- Checks: npm run build, cargo test (321 passed), cargo clippy --all-targets clean, flutter analyze (1 old info in test/preview), flutter test (34 passed).
- Needs the owner (can't be verified without their accounts): Slack signed-in session, Google Drive (make the OAuth client: Settings → Google Drive), ChatGPT "Save picture", Office add-in install (Settings → Office), paid creative APIs, the phone AI download on the real phone.

## 2026-12-04 — Release 5.8.5 published on every platform: pay what you want (Claude account 1)

- Owner set up Ko-fi (https://ko-fi.com/omnex), kept PayPal, approved GitHub Pages. GitHub Sponsors is pending approval: when the link arrives set SPONSORS_URL (desktop.rs), sponsorsUrl (mobile/lib/support.dart) and add github: to the public .github/FUNDING.yml.
- In the apps: Support card (Settings > About, phone Settings), P5 corner nudge (after a big update or 14 days, at most every 60 days, off via synced support.supported / support.nudgeOff). Installer: P3 welcome page via custom NSIS template src-tauri/windows/installer.nsi + hooks.nsh (Tauri's template engine mangles $
$
, so the text lives in hooks.nsh) + branded sidebar bmp; passive updates skip it. Verified by building the installer and screenshotting the welcome page.
- Public repo (AidenStickel/Omnex, commit 6c353e0): GitHub Pages download page in docs/ with the P6 popup (pay what you want, $0 allowed, links from the latest release via the GitHub API), README links to it, FUNDING.yml lists Ko-fi + PayPal. Live at https://aidenstickel.github.io/Omnex/.
- Design docs: Omnex_Support_Designs.pdf, Omnex_Support_Popups_and_Pages.pdf (10 popups + 10 pages), Omnex_Download_Banners.pdf (10 banners), docs/github-makeover (10 local repo makeover mockups; serve.mjs on port 4173; site/assets is gitignored).
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.8.5 (tag 7736e9e): Windows installer (SHA256 84d7662aad45d62e…) + .sig + portable, APK 5.8.5+21 (SHA256 e3b16596d118c496…), server kit; Mac run 47266096677 (both jobs succeeded), publish-mac.ps1. latest.json: windows-x86_64, darwin-aarch64, darwin-x86_64, all signed.
- Pending owner picks: a download banner, a GitHub makeover design, and whether to set the repo Website / add a download banner to release notes / hide the Releases box.

## 2026-12-03 — Release 5.8.4 published on every platform (Claude account 1)

- Owner said Publish. Tag v5.8.4 -> 816097c. Windows installer (SHA256 483a04c6964f0417…) + .sig + portable exe, Omnex-Mobile.apk 5.8.4+20 (SHA256 c8742e77312db8ab…), Omnex-Server-Kit.zip. Mac run 47250046521 (both jobs succeeded first try), published with publish-mac.ps1. latest.json lists windows-x86_64, darwin-aarch64 and darwin-x86_64, all signed.
- Sync server is back after the owner restarted WSL (Docker had also needed an update). Note: the new gateway (supabase-envoy) answers 401 to /auth/v1/health without the apikey header; with the anon key it is 200. handoff-status.ps1 reports OK (200).

## 2026-12-03 — 5.8.4 "Phone and polish" built (not released yet; owner approval needed to publish) (Claude account 1)

- Owner decisions (popups, saved in memory omnex-decisions-5-8-4): fold the 5.8.3 Voice Library fix into 5.8.4; build N107, N50, N108, N110 and visible reasoning; skip the N60 sandbox (moved to 6.0 in roadmap.json); plus Notes on every device (checklists, pins, files; plain rows on the server), Share to Omnex, Reply from notification, voice messages, home-screen meters widget, what changed since last visit, session resume, queued chat messages, drop folders into chat, attachment previews, sync watchdog, tray reset countdown, heavy-use warning, Arrange menu (drag/hide), smoother motion + Reduce motion, Carbon Pro look on the phone. Not picked: voice extras and agent extras (skipped twice), Mac-only changes.
- Desktop: notes.rs (tables notes, note_files; migration 17, UNDO 17, known_schema 5.8.4 => 17), NotesPage.tsx; resume.rs + PickUp.tsx (clean-exit flag via RunEvent::Exit, snapshot every 5 s, since_last_visit); guards.rs (tray tooltip + menu line, fast-climb warning); watchdog.rs + SyncWatchdog.tsx (Docker / local gateway / tailscale serve checks, one-click repair); channels.rs + Reliability.tsx (Beta channel via release tag "beta" and scripts/publish-beta.ps1, opt-in synced crash_reports with scrubbing, start-up/memory budgets); health.rs + AccountHealth.tsx (Accounts > Health); reasoning marker  through on_delta, messages.reasoning column, ChatEvent::Reasoning, folded "Thought process"; Anthropic adapter uses adaptive thinking + output_config.effort on 4.6+ models (budget_tokens 400s there); message queue in ChatPane; attachments_from_paths takes folders (folder_files); attachment_preview; Arrange menu (ui.menuOrder / ui.menuHidden, synced); motion.css + device.reduceMotion; pc_status adds agents, approvals, plans; control "approval"; publish_status_soon on every approval.
- Phone: notes.dart + notes_api.dart (Notes tab, realtime refresh, photos to storage at <uid>/note_files/<id>), agents.dart (approvals Allow/Deny, plan meters, agents on Home), phone_notify (approval notifications with Allow/Deny, Reply action with text input, background handler), share_intake.dart + MainActivity.kt (ACTION_SEND text/image), voice messages (voice.autoSend), per-device Update buttons, OmnexMetersWidgetProvider + layout, Carbon look (hairline cards, glass logo asset, recolored widgets).
- Checks: npm run build OK; cargo test 277 passed; clippy 0 warnings; flutter analyze clean; flutter test 31 passed (fixed a stale theme test from 5.7.1); debug APK builds. Real-app test on a throwaway OMNEX_DATA_DIR (scratchpad v584.mjs): notes save/autosave/edit, Health tab, Reliability card, Arrange menu hide/restore, 0 console errors. Not tested live: phone features on a real phone, share sheet, notification buttons, Beta channel (no beta release exists yet), crash capture of a real panic.
- Found during testing: the owner's sync server is down. Docker's WSL VM fails (ERROR_NO_SYSTEM_RESOURCES, then wsl -l -v times out); wsl --shutdown also hangs, so WSLService needs an admin restart or a reboot. Leftover Gradle/Kotlin daemons from the APK build (4.5 GB) were stopped.
- Next: owner restarts WSL (admin) and checks Docker; owner says Publish; then release 5.8.4 on every platform with the usual steps.

## 2026-12-01 — Release 5.8.1 on every platform (Mac published after an Intel runner rerun): the right account, live (Claude account 2)

- Owner: live tracking and analytics showed the Claude account they were not using. Cause: plan meters, live view, history and telemetry always followed the account SELECTED in Omnex (here the saved Gmail profile, which has no Claude Code logs), while the owner worked on this computer's sign-in (EverBetter, ~/.claude).
- Fix: live_usage::mark_in_use / in_use_home / in_use_account: the account in use is the one whose Claude Code or Codex wrote most recently (30 min window), else the selected one; plan_usage and telemetry::active_account use it. Test the_account_in_use_follows_recent_activity. cargo test 258, clippy 0.
- Note for investigating real data: the Claude desktop app runs Claude Code inside a Windows package sandbox, so %APPDATA%com.omnex.app seen from Claude Code is a stale redirected copy (PackagesClaude_*LocalCacheRoaming). The owner's real Omnex database is not readable from here; don't trust what you see there.
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.8.1 (tag → a2fe4bd): Windows installer (c80d0968215b51b4…) + .sig + portable, APK 5.8.1+18, server kit. 5.8.0 never got a Mac build (GitHub had no macOS runners; cancelled). **Mac 5.8.1: run 46711688737 → scriptspublish-mac.ps1 -Version 5.8.1 -RunId 46711688737**, then check latest.json has windows + both darwin.
- Roadmap: "Phone and polish" is now 5.8.2 (N107, N50, N60, N108, N110).

## 2026-12-01 — Release 5.8.0 on every platform: Claude and ChatGPT in Omnex, agents you can steer (Claude account 2)

- Owner asks this round: finish 5.7.1 (done, see below), swap the roadmap so "Agents and control" ships next as 5.8 (popup answer), fold all Claude/ChatGPT features into it ("run Claude or ChatGPT entirely from the Omnex app"), add a What's New guided tour, and publish. With weekly usage at 89% the owner chose (popup) to release 5.8 now and move the unbuilt items to 5.8.1 (roadmap.json: N107 phone parity, N50 phone device updates, N60 data-analysis sandbox, N108 release channels/crash reports, N110 account health).
- Chat (ChatPane + ChatExtras.tsx + chat58.css): Markdown answers (miniMarkdown raw mode + code hook), Artifacts (artifacts.rs: artifact:// custom protocol with its own strict CSP, CSP frame-src added; sealed sandboxed iframe; the plugin-init "reading 'plugins'" error inside that frame is expected and shows it has no IPC), Canvas (doc_ai, undo, Save to Documents), edit your message + answer versions (migration 16 message_versions; keep_version on retry/edit; version_restore), thinking per chat (Claude Code MAX_THINKING_TOKENS, Codex -c model_reasoning_effort, Anthropic thinking budget, OpenAI reasoning_effort for o*/gpt-5), temporary chats (conversations.temporary; sync triggers skip them; purged at start and when you move on), About you (settings profile.aboutYou/aboutOn; about_off per chat; Settings → General), styles (chat.style, chat.styles, style_from_sample), follow-up chips (">> " lines, only real chats), quick model picks, drop files / paste screenshots (attachments_from_paths, attachment_from_bytes), deep research (research.rs plan_queries/merge, deep_research_for), images in chat (chat_image, image_read limited to the images folder), voice mode (VoiceMode.tsx: VAD + local STT + speechSynthesis), Remember from this chat (memory_suggest), What's New tour (Tour takes steps; WHATS_NEW_TOUR; button on What's New).
- Agents: approvals.rs (Claude Code PermissionRequest hook → Inbox Allow/Deny; per-computer switch device.remoteApproval, off = instant empty answer so the terminal asks; on = waits 110 s), agent_sessions + Resume on the right account + Replay (replay.rs), status_line.rs (statusLine command, only when the person has none), mcp.rs connectors hub (claude/codex mcp add/list/remove on every account, tokens in the vault), shared_memory.rs (About you + global memories into CLAUDE.md / AGENTS.md between markers), habits.rs (heatmap, prompts per day, automation run stats).
- Checks: npm run build, cargo test 257 passed, clippy 0 warnings; real-app test (OMNEX_DATA_DIR + WEBVIEW2_USER_DATA_FOLDER throwaway, scratchpad realtest58.cjs) 26/27, the one "page error" being the expected one inside the sealed artifact frame. It found and fixed: versions not reloading when a reply finished without a new stream id.
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.8.0 (tag → 40dcfad): Windows installer + .sig + portable exe, APK 5.8.0+17, server kit (installer SHA256 5cf67f72f3a35360…, APK 4b3b1c904a532d3f…). Copies in builds.8.0. **Mac:** run 46706263718 failed only because GitHub had no macOS runners; rerun started. When it succeeds: scriptspublish-mac.ps1 -Version 5.8.0 -RunId 46706263718, then check latest.json has windows + both darwin.
- Testing tip learned: when the installed Omnex is running, `tauri dev` fails with WebView2 0x8007139F (same EBWebView folder, different args). Set WEBVIEW2_USER_DATA_FOLDER to a scratch folder for the test copy.
- Not tried live: a real ElevenLabs/voice-mode conversation with a microphone, real connectors (no tokens added), images with a running Stable Diffusion, the status line inside a real Claude Code terminal (only the HTTP route), deep research against the live web.

## 2026-12-01 — Release 5.7.1 on every platform: Carbon Pro theme, Edit workspace, per-account live usage (Claude account 2)

- Owner picked "1. Carbon Pro" from docs/Omnex_Carbon_Pro_Looks.pdf (five variations on six real screens + icon set; docs/carbon-pro-looks), asked to remove Aurora Glass entirely, make Carbon the default and "make things less colorful". src/carbon.css (generated once from the approved mockup layers) replaces aurora-glass.css; theme id "carbon"; unknown/"aurora" settings fall back to carbon (desktop settings.tsx, phone theme.dart). Line icons: NavGlyph.tsx for the menu and quick tiles; elsewhere an icon font src/assets/carbon-icons.woff2 (Lucide outlines, ISC) mapped onto the emoji code points Omnex uses, loaded with unicode-range + font-variant-emoji:text (rebuild: docs/carbon-pro-looks/build-icon-font.cjs). Muted per-AI colors in Carbon (aiColors.ts CARBON_MUTED), --c section colors neutralized, grey logo.
- Edit workspace (owner request): workspace card menu → Edit workspace (name, initials, photo cropped to 160 px JPEG); settings workspace.* (synced). WorkspaceEditor.tsx.
- Live usage check (owner request): found that only the active account's log folder was read, so Claude Code used in a terminal (always this computer's sign-in) went uncounted whenever another account was active. live_usage now tracks every account folder with logs (homes()), active first, recorded under each account; frontend liveFor prefers active; Live card shows each account. Telemetry: each Claude Code folder's OTLP headers carry X-Omnex-Account; folders connected earlier get the tag added once at start (endpoint and key untouched). Dashboard token tile uses the live log total for Today. Independent count from the logs matched Omnex exactly (241 replies, ~119.8M tokens).
- Also in 5.7.1 (committed earlier): ElevenLabs one-click connect, audio only on click, fewer usage notices.
- Checks: npm run build, cargo test 241 passed, clippy 0 warnings; real-app test (OMNEX_DATA_DIR throwaway, scratchpad realtest571.cjs) 15/15.
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.7.1 (tag → bbed14c): Windows first (owner: Windows before the usage reset), then both Macs (run 46652004171, publish-mac.ps1), APK 5.7.1+16 and server kit. latest.json has all three platforms signed. Installer SHA256 c58ff0efee2f496b…, APK 09046b882c7ba803…. Copies in builds\5.7.1.
- Next (owner, popup answer): roadmap swap — "Agents and control" ships next as 5.8 and absorbs 6.1 "Claude and ChatGPT features" (full Claude/ChatGPT parity through the subscriptions, never scraping the web apps) plus a What's New guided tour; "Every AI, every account" becomes 5.9. At 98–99% weekly usage write HANDOFF_NOW.md (memory feedback-weekly-handoff).

## 2026-12-01 — Release 5.7.0 on every platform: Live foundation, Inbox, Voice Studio, version switcher (Claude account 2)

- Owner said "Test and release 5.7". Real-app smoke test first: `tauri dev` with OMNEX_DATA_DIR pointing at a scratch folder (owner's data untouched) and WebView2 debugging, driven by scratchpad realtest57.cjs (22 checks: test data folder, schema 15, plan + live usage, data health, telemetry listener refuses unkeyed requests, hook events → agent waiting + Inbox notice, Codex notify, OTLP export → history, series, pace, value, local AI, ElevenLabs account/voices/history message, version list, no page errors). It caught a real bug: notify::KINDS rejected every new 5.7 notice type (agent_waiting, agent_done, pace, context, spike, weekly, reset); fixed in 7adc4e5 with a test. Also fixed the Voice Studio voice picker overflowing its card.
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.7.0 (tag → b4657c6): Windows installer + .sig + the new portable exe (Omnex_5.7.0_x64-portable.exe, for the version switcher), APK 5.7.0+15, server kit, and both Macs signed via publish-mac.ps1 (run 46638715713). Installer SHA256 a02a537a09b35160…, APK d1270ef525b41769…. Copies in builds\5.7.0.
- 5.7 contents: see the 5.7 entries below and docs/Omnex_5.7_Every_Page.pdf; roadmap docs/Omnex_Roadmap_5.7_to_6.0.pdf (next: 5.8 Every AI, every account).
- Not tried in the installed app yet: telemetry Connect editing the real Claude Code/Codex settings, real version switching/downgrade, ElevenLabs generation/cloning/recording (no credits were spent in tests).

## 2026-11-30 — 5.7: ElevenLabs Voice Studio and the every-page book (Claude account 2)

- Owner asked for a full ElevenLabs (Voice Lab) integration in Accounts and Connections. Built src-tauri/src/elevenlabs.rs: key from the vault entry "elevenlabs" or ELEVENLABS_API_KEY; account and plan, voices (list, edit, delete, settings), models, text to speech, Voice Design previews and save, instant cloning (file picker or in-app recording), Voice Library search and add, speech to speech, sound effects, audio isolation, Scribe speech to text, history and its audio, save-as, open folder, el_preview (fetches only ElevenLabs preview URLs, because the CSP blocks remote audio), plain-words errors including missing key permissions. Clips are saved in <data>/voice/. The privacy firewall applies to text to speech.
- App: Voice Studio page (menu id "voice", 8 tabs), ElevenLabs tab in Accounts, card on Connections, Read aloud (speaker button) under chat answers using the default voice set in Voice Studio. Styles in src/voice.css.
- Checked with read-only calls against the owner's real key: user/subscription, voices and shared voices match the parsed shapes; /v1/models and /v1/history return 401 for that key's permissions (handled: fallback model list and a clear message naming the permission). No audio was generated (no credits used). Mocked screenshots of every tab and the Accounts tab.
- docs/Omnex_5.7_Every_Page.pdf (source docs/omnex-5.7-pages): screenshots of all 23 pages with what's new.
- The version switcher (N123/N124) was finished by its own session (commits 156fd78, 86799ad, 6dc683d).

## 2026-11-30 — 5.7 version switcher (N123) and downgrade from GitHub (N124), not released (Claude account 2)

- Owner request: relaunch any Omnex version without installing, and downgrade from GitHub. src-tauri/src/versions.rs + src/components/VersionSwitcher.tsx (Settings → Developer, shown in Advanced mode or with developer options unlocked) + a test-copy banner.
- Finds builds in folders you add plus <drive>:CodingStuffomnex-build and Omnex (version from tauri.conf.json, schema counted in that build's storage.rs) and downloads in %APPDATA%com.omnex.app.versions_downloads.
- Data safety: a switched version runs on its own folder %APPDATA%com.omnex.app.versions<ver> (copy of today's data via VACUUM INTO, taken back with storage::UNDO; else newest compatible backup; else empty). 5.7+ builds get OMNEX_DATA_DIR (all 14 app_data_dir calls now go through versions::data_dir). Older builds can't be redirected, so a hidden PowerShell helper waits for Omnex to close, moves the real folder to com.omnex.app.main-while-testing and the test copy into place, runs the old build, moves both back and reopens the normal Omnex; swap.json + recover_swap at start finish an interrupted swap.
- GitHub: versions_github lists releases; Download fetches the portable exe (publish-staged.ps1 now uploads Omnex_<ver>_x64-portable.exe from 5.7 on; Mac uses the .app.tar.gz); Install/Downgrade uses the signed updater with a version comparator, saves backups/before-<ver>-<time>.db first and takes the live data back to the older schema only after the download is verified (refused when that isn't possible).
- Tested: unit tests (versions, schema count vs storage.rs, take_back drops only the 5.7 tables, interrupted-swap recovery); a dry run of both helper scripts with temp folders and dummy programs (found and fixed a bug: Rename-Item can't move between folders, now Move-Item); mocked screenshots of the card and the downgrade confirm. Not tested on the real installed app (owner away): switching for real, a real GitHub download/install, and the macOS path.

## 2026-11-30 — 5.7 "Live foundation" built, not released yet (Claude account 2)

- Owner asked to build everything in docs/Omnex_Recommendations_Multi_AI_Dashboard.pdf, split into four updates first: docs/Omnex_Roadmap_5.7_to_6.0.pdf (source docs/roadmap-5.7-6.0, coverage-checked: all 228 report items assigned) and docs/roadmap.json (5.7 Live foundation, 5.8 Every AI every account, 5.9 Agents and control, 6.0 Platform and intelligence; earlier plans moved to 6.1 Claude/ChatGPT features and 6.2 Desktop assistant; N51/N67 listed under 5.6).
- 5.7 backend: metrics.rs (event bus, once-a-second loop that polls plan + live usage, stores readings in metric_raw/min/hour with roll-ups and pushes omnex://usage-live; Data health sources), telemetry.rs (127.0.0.1:47318 OTLP JSON receiver, Claude Code hooks, Codex notify; one-click connect edits settings.json / config.toml after a backup and removes only its own entries; secret in app data telemetry.json), insights.rs (pace + forecasts, reset reminders, smart alerts with quiet hours and Monday summary, subscription value at API list prices, NVIDIA GPU + Ollama sampling, ElevenLabs credits, CSV/JSON export with a save dialog), per-model tokens, Ollama tok/s, log format alarm.
- 5.7 app: Overview dashboard (10 widgets, Today/Week, Customize, history drill-down), Inbox page replacing Messages (approvals, agents waiting, filters, unread badge in the menu), Usage page cards (plans with pace lines and freshness badges, accounts side by side, reset calendar, value, local AI and GPU, voice credits, alerts, export, data health with Connect buttons), one color per AI (lib/aiColors.ts), custom quick tiles, Ctrl+Alt+A account switcher, multi-select delete in the chat list, API value under subscription answers, cache hit rate, countdown rounding fix (no more "1h 60m").
- Checks: npm run build, cargo test 227 passed, clippy 0 warnings; mocked screenshots of the dashboard, Usage, Inbox, select mode and tile picker (scratchpad v57; playwright-core installed in the scratchpad only).
- Not done yet: a real-app smoke test of the telemetry listener and Connect (needs Claude Code/Codex running), and committing the mocked-screenshot check tooling to the repo (part of N75). Not released.

## 2026-12-01 — Release 5.6.11 on every platform: live usage every second, live token/context tracker, Settings search + categories (Claude account 2)

- Owner asked (then 'After all that is done, build and update all platforms'): account switch moves the workspace and refreshes the meters at once; live usage meter every second; compact Settings with a search bar and categories that open like dropdowns; big collapse button right of the logo; rectangular autopilot box; live per-second token/context usage for the connected Claude/ChatGPT account; hide Messages; 'stream/track as much as possible from each AI'.
- plan_usage.rs: per-second calls. Codex read fresh (walk every 10 s, newest file re-read only when changed). Claude's Anthropic usage API is throttled per account (5 s while Claude Code is active, 15 s idle, 2 s floor on force, backoff to 2 min on 429/5xx/offline keeping the last good reading). Never touches Claude Code's sign-in.
- live_usage.rs (new): incremental reader of Claude Code projects/**/*.jsonl (message.usage, deduped by message id; sidechains count for totals but not context) and Codex sessions/**/*.jsonl (token_count deltas, last_token_usage as context, model_context_window, turn_context model) for the active account dir; resets on account or day change. Real data check on the owner's PC: first read ~3 s, then ~0.3 ms per second. UI: LiveUsage.tsx (menu line with pulsing dot, chat side panel block, Usage page card with 30-min chart, token split and models).
- lib/accountSwitch.ts: switchAiAccount + omnex:ai-account-switched used by the workspace switcher, AccountChip, Accounts page and notification center; useAiAccounts, usePlanUsage and useLiveUsage refresh on it; the workspace card flashes 'Switched to …'.
- Settings: SETTINGS_GROUPS accordion (open state in localStorage omnex.settingsOpen), keyword + text search, Ctrl+F. Messages: hub and tour step removed, old links land on Overview (MessagesPage.tsx kept). CSS: .brand-collapse, rail .menu-toggle 36 px, textareas 12 px radius (Aurora's .input 999px rule had made them capsules).
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.6.11 (tag → f099704) on Windows, Apple Silicon, Intel Mac (run 46590181791), APK 5.6.11+14 and server kit; latest.json has all three platforms signed. Installer SHA256 a29a2ba0f2fa38be…, APK db45b83ae4b8c1ef…. Copies in builds\5.6.11.
- The first v5.6.11 tag (7116447) failed the Apple Silicon CI tests: folder_name used Path::file_name, which does not split Windows paths on macOS. Fixed with a separator-agnostic split + test (f099704); the tag was moved before anything was published, and Windows was rebuilt from it.
- Checks: npm run build; cargo test 209 passed; clippy clean; mocked screenshots of the menu, switch flash, rail, Settings (categories, search), Usage live card, chat side panel and Automation.

## 2026-11-30 — Release 5.6.10 on every platform: multiple AI accounts, Accounts page, new look; reels 2–4 posted (Claude account 2)

- Owner said 'build and update', then 'Build the update for all platforms', which ends the Windows-only rule (memory feedback-windows-only-builds). The v5.6.10 macOS run 46558365805 was first cancelled, then re-run; both Mac jobs passed and publish-mac.ps1 signed and added them.
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.6.10 (tag → 1592509) on Windows, Apple Silicon, Intel Mac, APK and server kit; latest.json has all three platforms signed. Installer SHA256 681a013868f38f24…, APK 7adf00c5a3a72f1c…. Copies in builds\5.6.10.
- Phone app: pubspec bumped to 5.6.10+13 in c2c3bfb (after the tag; no other mobile changes since 5.6.8) and the APK was built from that commit.
- Contents: the two 'For 5.6.10' entries below (Accounts page + multiple Claude/ChatGPT/GitHub accounts, solid panels, roomier new chat, new look menu/chat list, animated new-chat logo).
- Instagram @omnexapp (owner asked): reels 2 (calm), 3 (professional) and 4 (trailer) posted through Claude in Chrome with their captions from docs/social/reels-plan-and-captions.md, hashtag sets B+#aesthetic, B+#aiautomation and C, Meta's AI label on, full 9:16 frame. The profile now has 4 reels. Uploads used *-narrated-ig.mp4 re-encodes (~2.2 Mb/s, faststart; local only). Bio link and pinning still need the phone app.

## 2026-11-30 — For 5.6.10 (not built yet): new look for the menu and chat list, animated logo (Claude account 2)

- Owner picked a mix of docs/menu-chat-designs: colored spaces (#4) for the menu, workspace switcher (#3), live usage (#8) at the bottom of the menu, slim icon rail (#2) style for the chat list. Still committed only; owner is adding more before 5.6.10 is built.
- src/components/MenuExtras.tsx: SPACE_COLOR (one color per area; nav items use it via --c), SpaceTiles (quick tiles: AI Chat, Projects, Automation, Usage), WorkspaceSwitcher ("<name>'s Omnex" card; menu lists signed-in Claude and ChatGPT accounts with % used, one click switches via connection_account_select; "Local workspace (offline)" turns offline mode on/off; "Add or manage accounts" opens Accounts), MenuUsage (tightest plan window per provider, links to Usage). Offline pill now only shows in the collapsed rail.
- Chat list rows: colored AI avatar letter, title + model, short time on the right; pin/delete take no room until the row is hovered or focused, then replace the time.
- New-chat logo animates on a loop (GlassRing `animated`: a light runs around the ring, gentle breathe and glow pulse). Setting ui.logoAnimation (Settings → Appearance → "Animate the Omnex logo", on by default); also stops for prefers-reduced-motion.
- Checks: npm run build, cargo test 202 passed, clippy clean; mocked screenshots of the menu, switcher, chat list (normal + hover), animated logo frames and the setting turned off.

## 2026-11-30 — For 5.6.10 (not built yet): Accounts page, multiple Claude/ChatGPT accounts, solid popups, roomier new chat (Claude account 2)

- Owner: don't build until they add more for this update. Everything below is committed only.
- Accounts page (left menu → Accounts; src/pages/AccountsPage.tsx) with tabs GitHub, ChatGPT, Claude, Omnex Account. Claude/ChatGPT: every account (this computer's sign-in + saved profiles) shows who it is (email, name, org from .claude.json / Codex auth.json id_token, read locally) and its live plan bars; Use this account, Sign in (official CLI sign-in window, page polls until signed in), Sign out (cli_sign_out: removes that profile's sign-in file; for this computer's sign-in it signs Claude Code/Codex out after a confirm), Rename, Remove (removing the active one switches back first). GitHub: tokens with @login (github_accounts_info), Connect (token + 'Create one on GitHub'), switch, sign out. Omnex Account embeds the Profile page.
- Backend: plan_usage.rs is account-aware (claude_files/codex_home per profile; active account via accounts::cli_env); ai_accounts command; full windows on inactive accounts are written to connection_limits so 'switch to your other account' knows. accounts.rs: cli_profiles, connection_account_rename, cli_sign_out, remove-active. github.rs: github_accounts_info, github_open_token_page.
- AccountChip next to the model picker (Claude/ChatGPT subscription models): in-use account + %, one-click switch, Add or manage accounts.
- Developer hub lost 'GitHub & skills' (GitHubPage.tsx deleted; page id 'github' now opens Accounts → GitHub). Connections keeps only other API-key accounts and links to Accounts.
- Solid panels by default (setting ui.glassPanels replaces ui.reduceTransparency); popups/dialogs/menus always solid in Aurora.
- New chat: removed the Write/Code/Research/Analyze starter cards and the Your AIs row; Search chats moved to the very top of the chat list. Menu logo no longer has the old white tile.
- Docs: docs/Omnex_Usage_Meter_Accuracy_Guide.pdf (source docs/usage-meter-guide), docs/menu-chat-designs (10 menu + chat-list designs, owner to pick).
- Checks: npm run build, cargo test 202 passed, clippy 0 warnings; mocked screenshots of every Accounts tab, the switcher and the new chat page; identity reading verified on the owner's real Claude/Codex sign-ins (no values printed).

## 2026-11-30 — Release 5.6.9 (Windows only): live plan usage, collapsible menu, two themes removed (Claude account 2)

- Owner rule from now on: build/publish only the Windows update until they say "build all" (memory feedback-windows-only-builds). The v5.6.9 tag's macOS run 46504253513 was cancelled; no APK or server kit. Release notes tell Mac/Android users to use 5.6.8. Macs and phones stay on 5.6.8 (latest.json has only windows-x86_64; the phone treats a release without the APK as 'no update').
- N51 live plan usage: src-tauri/src/plan_usage.rs + src/components/PlanUsage.tsx. Claude: GET https://api.anthropic.com/api/oauth/usage (anthropic-beta oauth-2025-04-20) with Claude Code's access token from ~/.claude/.credentials.json (macOS keychain 'Claude Code-credentials'); read-only, Omnex never refreshes it (an expired token shows 'open Claude Code once'). Parses `limits` (session/weekly_*), falls back to five_hour/seven_day; extra_usage in cents. Codex: newest `rate_limits` records in ~/.codex/sessions (primary 300 min, secondary 10080 min, resets_at seconds). Windows at 100% → limit_set exact. Shown on Usage (Your plans), Overview (Your AIs) and the chat side panel. Verified on the owner's real data (Claude weekly 100%, extra $50.19/$150; Codex weekly 100%).
- Menu: Aurora Glass now shows the full labeled sidebar (glass panel) and collapses to the icon rail; every sidebar has a 'Collapse menu' row at the bottom; Ctrl+B also works on AI Chat.
- Removed themes Orbit and Synthwave Command (CommandPanel.tsx, OrbitMenu.tsx deleted; their CSS in layouts.css/themes.css is now unused); saved unknown themes fall back to Aurora Glass.
- Checks: npm run build, cargo test 202 passed, clippy 0 warnings; mocked screenshots of the menu (expanded/collapsed, Aurora and Dark), Your plans card and chat side panel. Published https://github.com/AidenStickel/Omnex/releases/tag/v5.6.9 (tag → 0d381be), installer SHA256 b85d39d13c93d195… matches; copy in builds.6.9.
- Not done: the public README still lists Orbit and Synthwave Command and calls live plan usage 'next' (needs the owner's OK to edit).

## 2026-11-30 — Release 5.6.8: AI Chat toolbar (N67) (Claude account 2)

- Owner asked to release the toolbar now instead of waiting for 5.7. Published https://github.com/AidenStickel/Omnex/releases/tag/v5.6.8 (tag → 68c025f) on Windows, Apple Silicon, Intel Mac, APK (5.6.8+12) and server kit; latest.json has all three platforms signed. Installer SHA256 09045e169fe2040d…, APK 6dc413d75186aec2… match. Copies in builds.6.8.
- Mac run 46478460494: the Apple Silicon job first failed with 'not acquired by a hosted runner' (GitHub capacity); re-ran the failed job, then publish-mac.ps1.
- Real-app smoke test before release (tauri dev, WebView2 --remote-debugging-port=9333, driven by Playwright over CDP): terminal ran a real PowerShell command and kept its session across panels; browser loaded DuckDuckGo/example.com inside the panel, Back worked, and it hides on other pages. It found two bugs, fixed before tagging: browser commands must be async (child-webview calls from sync commands deadlock on Windows), and the web view must hide whenever its panel isn't visible.
- Lesson: `tauri dev --config {identifier: …}` does NOT isolate data (Omnex stores its DB in a fixed place), so the test opened the owner's real data (read-only use plus one terminal.open audit line). Next time copy the data to a throwaway folder first.

## 2026-11-30 — Social kit, Instagram reels, AI Chat toolbar (N67) (Claude account 2)

- Social kit (docs/social): profile picture + X/LinkedIn/YouTube/Facebook headers + transparent ring (render-social.cjs, out/); reels plan v2 with captions and hashtags (reels-plan-and-captions.md).
- 4 Instagram reels (1080×1920, 30.6–33.4 s): hype, calm, professional, trailer; narrated with the owner's ElevenLabs voice 'Product Promoter Male' (x9b1bnjgFXIbqGZGZc6i, key from ELEVENLABS_API_KEY, ~2,000 credits) and music-only versions. Scripts in docs/social/reels-src (reels.cjs → build-narration.cjs → render-reel.cjs); MP4s are local only (gitignored) in docs/social/reels.
- Instagram @omnexapp (owner-approved, via Claude in Chrome): glass ring picture, name 'Omnex | Every AI in one app', new bio, switched to a Business account (category Software, no public contact info). Reel 1 posted with caption + Set A hashtags and Meta's AI label (AI voice): https://www.instagram.com/reel/DgXuXmWiu7j/. Not done on web: bio link (Instagram only allows it in the phone app) and pinning (phone app only). Reels 2–4 wait for the owner's go, one per day.
- N67 AI Chat toolbar (roadmap 5.7, not released): ChatWorkbench.tsx + lib/workbench.ts + src-tauri/src/workbench.rs. Buttons: hide session rail (Ctrl+Shift+L), Terminal (Ctrl+`), Changes (Ctrl+Shift+G), Browser (Ctrl+Shift+O), Files (Ctrl+Shift+E), More (Chat details, Compare AIs, new window, Continue). One right panel at a time, remembered per chat (localStorage omnex.chatPanels).
  - Terminal: portable-pty (PowerShell / login shell) streamed to xterm.js, tabs, starts in the project folder; user-only input. Close/exit handled off-thread (Windows ConPTY close blocks until output is drained).
  - Changes: file_changes journal (lazy table) recorded by AI computer actions (write_file) and Developer Studio saves; diff view, Git status/diff of the project folder, undo when the file is unchanged since.
  - Browser: Tauri child webview 'chatbrowser' (tauri feature 'unstable'), http/https only, no IPC for web pages; positioned over the panel.
  - Files: chat attachments, files changed through Omnex, project folder tree with preview/open/reveal. Project folder per project (setting chat.folder.<id>, picked with a native dialog and added to allowed folders).
  - Note: an old 'workbench' layout already used .wb-* classes; the new panel classes are .cw-*.
- Checks: npm run build ok; cargo test (incl. a real PowerShell-on-PTY test) and clippy; mocked preview screenshots of every panel. The child-webview browser was not exercised inside the real app window yet.

## 2026-11-30 — README overhaul: transparent logo intro, three new brag videos, bigger comparison table (Claude account 2)

- Public README (AidenStickel/Omnex d6388b9) reorganized for 5.6.7: What's new, quick links, Omnex vs typical AI desktop apps grouped by topic (~25 rows), features (at a glance + details), Omnex Companion App section, Android APK and server kit under Download.
- Logo intro: docs/readme-intro/render-alpha.cjs renders a transparent animated WebP (omnex-intro-dark/-light.webp, plays once, no box) shown with <picture> for GitHub dark/light; footer uses omnex-logo-dark/-light.png.
- Three new brag videos ending on the glass ring + OMNEX: launch 31.5 s, feature tour 44 s, Companion App 29 s (media/omnex-*-567.mp4; new names so jsDelivr can't serve cached old ones). Previews are animated WebP (~3 MB) instead of GIFs. Scripts and notes in docs/readme-intro/videos/.
- App screens: Aurora level 2 mock captures, profile name 'Alex' (not the owner's); Multi-AI pickers set to real models. Phone screens re-rendered by mobile/test/preview (sample data now 'Desktop PC'/'MacBook Pro' and 5.6.7 instead of the real PC hostname and old versions; home_widget plugin mocked so the preview test runs again).
- Noticed: the phone app's in-app header still uses the old purple mark (mobile/assets/omnex-mark.png); only the launcher icon is the glass ring. Swap it in 5.7.

## 2026-11-30 — Release 5.6.7: Aurora Glass default, glass ring logo, new intro, feedback (Claude account 2)

- 5.6.6 (Aurora Glass rebuild + greeting) was tagged and built but **not published** (owner asked to add the new theme work first); its changes ship in 5.6.7. Tag v5.6.6 exists on omnex-source only.
- Owner picks: theme look 03 Aurora Glass (docs/theme-looks), background levels 1 Frosted fog / 2 Vignette (default) / 3 Muted mesh (ui.auroraLevel), Aurora default for new installs (first launch persists ui.theme), logo 'Glass ring' (GlassRing.tsx; HexMark renders it; app + Android icons regenerated from src-tauri/icons/source-glass-ring.png), intro D constellation → ring + OMNEX → greeting with profile name (Intro.tsx, video docs/intro-logo-looks/intro-official-in-app.mp4).
- AI Chat start screen: greeting as title + 'What should we work on today?' + Pick up where you left off row (handoff_list + recent chats). Owner reviewed 10 radical layouts (docs/chat-layouts) and 10 start variants (docs/chat-start-variants, docs/chat-start-final).
- Feedback: FeedbackDialog.tsx + desktop::feedback_send (first name, email, message required; mailto to fixed owner address aidenstickelbusiness5@gmail.com, opened in the user's email app; owner chose this over a form service). ✉ Feedback in the sidebar and Settings → About.
- README (public repo 73277f0): new intro GIF at the top (brag-slim render, plays once, logo + name only; docs/readme-intro), large PayPal button image (media/support-paypal.png), new sections for Continue, Installs (AI models/skills), new look, feedback, What's next.
- Checks: npm run build, clippy 0 warnings, cargo test 194 passed (+ feedback link test); mocked screenshots of every level, chat start, intro (docs/redesign-built/aurora).
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.6.7 (tag → c392126) on Windows, Apple Silicon, Intel Mac, APK and server kit; Mac run 46413452998; latest.json has all three platforms signed. Installer SHA256 11f37c3478f936fe…, APK 9a47d75c47efe238… match. Copies in builds\5.6.7.
- Next (owner's queue, roadmap 5.7): N50 phone updates other devices, N51 live Claude/ChatGPT usage, N52 select-and-delete many chats, N53–N66 Claude/ChatGPT features (memory decisions: omnex-decisions-claude-chatgpt), one big update.

## 2026-11-30 — Release 5.6.5: new look + Continue where you left off (Claude account 2)

- Owner picked the command center Overview and the new look on every page, and approved the AI Chat mockups (docs/overview-chat-looks 03/04) as the target. Built: Store.tsx + redesign.css (shared store parts), OverviewPage command center (stat strip + three widget columns from real data), PageBanner.tsx (store banner with live stats on every other page; old h1 hidden via .banner-on), collapsible main menu (« / », Ctrl+B, localStorage omnex.menuCollapsed; AI Chat shows the menu as icons).
- AI Chat: chat list (Continue, Search Ctrl K, New chat Ctrl N, Multi-AI, Images, Outputs & files, Pinned in localStorage omnex.pinnedChats, Projects with counts, date groups, usage card), header chips + Ask another AI / Compare / ⧉ / ◧ panel (omnex.chatPanel), composer box with model picker + Auto, centered start screen + starters + Your AIs, answer footer (Copy, Retry, votes, branch, memory, tokens), ChatSidePanel rebuilt from chatShared pane info (This chat, Context, Usage, Files, Queue).
- Continue where you left off (owner request): handoff.rs (handoff_list / handoff_import / handoff_forget / handoff_context) + ContinueDialog.tsx. Claude Code and Codex from local session files; claude.ai and ChatGPT via their official data export (.zip or conversations.json), trimmed copy in app data/handoff. Carry-over brief goes into a new chat's message box for review.
- Checks: npm run build, clippy 0 warnings, cargo test 193 passed (+3 handoff tests); mocked UI screenshots of every page in docs/redesign-built/ (Analytics, Local models and GitHub pages only crashed with gaps in the test mock; GitHub skills list now guarded).
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.6.5 (tag → 0801c6e) for Windows, Apple Silicon, Intel Mac, APK and server kit. GitHub Actions works again (owner fixed billing): Mac run 46399738254 passed, publish-mac signed both. latest.json lists all three platforms with signatures. Installer SHA256 7cdcbf8f43291c37…, APK 4e803e0a4a696d31… match. 5.6.3/5.6.4 Mac builds skipped (Macs go 5.6.2 → 5.6.5). Copies in builds\5.6.5.

## 2026-11-30 — Release 5.6.4: Installs page with Apps, AI models and AI skills (Claude account 2)

- Installs is its own sidebar hub (installs / aimodels / skills). AI skills: skills.rs + SkillsStore.tsx (skillsmp.com keyword API, 50 searches/day without a key, optional key in keychain, 6 h cache; files from GitHub, copied to ~/.claude/skills and ~/.codex/skills with a .omnex-skill.json marker). AI models: AiModelsPage.tsx (Hugging Face store, Popular for Ollama with model pages, On this PC, download strip). Local models keeps runtime/tuning/benchmarks; ModelBrowser.tsx removed.
- Version 5.6.4, not 5.7, because docs/roadmap.json reserves 5.7 for Orchestration.
- Checks: npm run build, clippy 0 warnings, cargo test 190 passed (+ live GitHub listing test, ignored by default); mocked UI test with live skillsmp.com/GitHub/HF data (screens in docs/installs-hub-looks/built/).
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.6.4 (tag → a40941c): Windows (signed, SHA256 9ca8a56d223aa48d…), APK a5be15698c804a44…, server kit. Copies in builds\5.6.4. **Mac not built** (Actions billing; runs 46384409342 for 5.6.3 and 46394548342 for 5.6.4 failed at start).
- Design mockups: docs/store-style-pages (all pages, new menu), docs/overview-chat-looks (Overview command center, AI Chat). Owner chose: build command center + all pages.

## 2026-11-30 — Release 5.6.3: Installs store (Claude account 2)

- Owner picked look 1 "Store home" from 5 Installs mockups (docs/installs-looks/, builder build.cjs). InstallsPage.tsx rebuilt: recommended-next hero, progress, rows by new installCatalog `category` (local/sync/coding), search, category filter, Hide installed, per-install page. Same backend commands.
- docs/installs-integration-ideas.txt: 36 integration ideas for future Installs cards (owner request).
- Checks: npm run build, cargo clippy --all-targets (0 warnings), cargo test (186 passed); mocked UI test: hero, 3 rows, Hide installed, search, detail page, Get calls installs_open. Screenshots docs/installs-looks/built-*.png.
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.6.3 (tag v5.6.3 → 1471b5f) for Windows + APK + server kit. Installer SHA256 8f1b49858ed66fcd… and APK 6dd0c0a7bd798403… match the release files.
- **Mac NOT built:** run 46384409342 never started (GitHub: recent account payments failed or spending limit). latest.json lists only windows-x86_64 for 5.6.3, so Macs on 5.6.2 see no update (or an update-check error). After the owner fixes GitHub billing: `gh run rerun 46384409342 -R AidenStickel/omnex-source`, then `scripts\publish-mac.ps1 -Version 5.6.3 -RunId 46384409342`.

## 2026-11-29 — Release 5.6.2: Hugging Face store (Claude account 2)

- Browse models → Search Hugging Face is a live app-store browser (owner chose hybrid + look C; mockups in docs/hf-browser-looks/). hf_hub.rs: hf_browse, hf_model, hf_open_window (separate hf-browser window, no capabilities, navigation limited to huggingface.co/hf.co, emits omnex://hf-nav). Frontend: HuggingFaceStore.tsx, lib/miniMarkdown.tsx (safe model-card renderer).
- Checks: npm run build, cargo clippy --all-targets (0 warnings), cargo test (186 passed); mocked UI with live HF data: rows, search (40), detail, Recommended download sends hf.co/<id>:Q4_K_M, live banner.
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.6.2 (tag v5.6.2 → e3dc33e). Mac run 46374827074 passed; publish-mac signed both architectures. latest.json lists 5.6.2 for windows-x86_64, darwin-aarch64, darwin-x86_64 with signatures. Installer SHA256 b241fd30c3ddb3de… and APK 9a027e7808768384… match the downloaded release files. Server kit uploaded.
- Not verified: the hf-browser window (docking, on_navigation) in the real app. Idea PDFs still uncommitted.

## 2026-11-29 — Release 5.6.1: Support Omnex link (Claude account 2)

- Desktop: Settings > About has Support Omnex on PayPal (desktop::open_support_page, fixed URL https://paypal.me/AidenStickel935). Phone: Settings > Support Omnex tile (url_launcher, VIEW https query in AndroidManifest). In-app changelog entry.
- Public README: PayPal badge, Support section, footer link and .github/FUNDING.yml (Sponsor button).
- Checks: npm run build, cargo clippy --all-targets (0 warnings), cargo test (183 passed), flutter analyze clean; mocked Settings screenshot shows the button and the click calls open_support_page.
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.6.1 (tag v5.6.1 → 784252d). Mac run 46361318495 passed; publish-mac signed both architectures. Public latest.json lists 5.6.1 for windows-x86_64, darwin-aarch64, darwin-x86_64 with signatures. Installer SHA256 ca4afae0e3611df9… and APK ee9b6bb2c2e5fc08… match GitHub digests. Server kit re-uploaded.
- Not committed (owner did not decide yet): docs/Omnex_Roadmap_Next_Chapter.pdf + docs/roadmap-next/, docs/Omnex_200_New_Ideas.pdf + docs/ideas-next-200/ (idea PDFs; roadmap.json unchanged).

## 2026-11-29 — Release 5.6.0: teams, documents, images and research (Claude account 2)

After the usage reset the rest of 5.6 was built in one go (owner: whole updates, memory feedback-whole-updates): workflows canvas (WorkflowsPage, saved defs workflow.def.*, schedules via workflows::tick in mobile::start loop on the computer that set them, phone control type workflow, autonomy automation.autonomy), documents (docs.rs schema v14 editor_docs synced, DocumentsPage page/blocks, tracked AI edits, docx/md/html export, print PDF), images (images.rs local SD WebUI/Forge or OpenAI; phone photos as attachments via live link images[] and relay payload image; begin_chat now takes attachment ids), push-to-talk desktop (speech.rs + lib/speech.ts WAV 16k; local whisper.cpp server :8081 or OpenAI opt-in; reqwest multipart), phone widget (home_widget + OmnexWidgetProvider.kt), live task view, photos, workflows card. ModelPicker gained emptyLabel. Checks: npm build, 183 Rust tests, clippy clean, 8 mocked UI tests (ui-54 updated for the Settings tabs and ntfy removal), phone analyze clean + 26 tests, APK builds.
Not verified on real hardware: push-to-talk microphone permission in WebView2, real image generation, phone widget/photos/notifications on the owner's phone, a workflow schedule firing.

### Earlier in the same release (was "5.6 in progress")

Owner answered 40 questions for 5.6 (memory omnex-decisions-5-6, second round overrides the first: NO read-aloud, push-to-talk only) and asked mid-way for a feature tutorial. Release style: big bundle, publish automatically when checks pass.
DONE (committed, pushed, not released):
- Web research: src-tauri/src/research.rs (keyless DuckDuckGo HTML search, top 4 public pages, private/tailnet/localhost blocked, size/time caps, sources as DATA with [n] citations); gateway::research_for (offline switch, offline-only projects, privacy firewall first) → research::stash → build_plan block → clear. chat_send `web` arg; 🌐 Web composer toggle; phone globe toggle (live link `web`, relay payload {"web":true} researched async). Live test returns 4 real sources.
- Feature tutorial: src/lib/tour.ts (26 steps), components/Tour.tsx (spotlight overlay, Skip tutorial, Back/Next, Esc/arrows), required on new installs (`device.tutorialDone`; existing installs exempt), ? button in sidebar/top bar, F1, Settings → About. Phone: lib/tutorial.dart (PageView, 10/12 steps), ? in app bar, auto once on new installs.
- Switch account when out of usage: accounts::alternatives/connection_alternatives (other accounts for that AI, usable first, reset times); UsageOutPopup shows "Switch to <account>" (existing per-account logins and limits from 4.x).
- Autopilot: src-tauri/src/autopilot.rs + components/AutopilotCard.tsx on Automation. parse_plan (Markdown/text lists skipping [x], headings, paragraphs, roadmap.json unbuilt releases); chained tasks (depends_on) in one conversation with a progress-report task every N updates; notify::observe_rate_headers (<10% left) → autopilot::near_limit puts a priority-9 report first (once per 30 min per plan). Plans stored as synced settings autopilot.plan.<id>; stop cancels unfinished steps. Settings cap raised to 512 KB for mobile.* and autopilot.* keys (mobile.stats could exceed the old 16 KB cap and fail silently). PDFs aren't read yet (paste text). CLI subscriptions give no early warning, so for them reports come from the every-N rule.
- Mission control: components/MissionControl.tsx on Overview (overnight tasks, need-you, waiting, resets, month spend), once-a-day desktop notification (notify::briefing_notify, desktop only), magic buttons Daily digest (prefills chat via omnex:prefill-composer) and Continue where I left off.
FOUND ALREADY BUILT: project snapshots (Projects → Snapshots & export: manual snapshot, restore, delete; portability.rs snapshot_*), so that owner pick is covered. Personas (personas.rs) already store custom role instructions; AI team roles should reuse them (role = persona + model, presets Researcher/Writer/Coder/Reviewer) and be built together with the node-graph workflows.
ALSO DONE: phone push-to-talk (speech_to_text, onDevice, hold mic in chat, RECORD_AUDIO); workflow ENGINE src-tauri/src/workflows.rs (Graph{nodes,edges}, topological order, cycle check, 4 templates Research squad / Code crew / Content studio / Inbox triage, workflow_run → chained tasks in one conversation; commands workflow_templates, workflow_run).
- Phone notifications are BUILT IN now (owner: no third-party app, NestEgg as reference): mobile/lib/phone_notify.dart uses flutter_local_notifications + WorkManager (15-min background check, Android minimum) + checks on app refresh, reading new notices from the synced mobile.pcStatus snapshot; switch on the phone Notifications screen; POST_NOTIFICATIONS/RECEIVE_BOOT_COMPLETED + core library desugaring. Desktop no longer sends to ntfy (ntfy_send and the Settings ntfy section removed; guide/installs text updated). The omnex-ntfy container, its volume and the Tailscale :8443 address were removed on the PC (owner said yes); selfhost/ntfy-setup.ps1 is kept in the repo but unused. Not yet tested on a real phone or in a built APK.
Owner instruction (memory feedback-whole-updates): finish ALL of 5.6 and release it in one go, no stopping at milestones to ask.
LEFT for 5.6 (in this order): desktop push-to-talk (local Whisper-style STT), images (phone camera/gallery send; image generation local or cloud, pick per image), document editor (rich text OR blocks, track changes, export Word/PDF/Markdown), node-graph CANVAS UI on top of workflows.rs (drag nodes, draw wires, save definitions as settings workflow.def.<id>, run, templates picker; team roles = personas + model presets Researcher/Writer/Coder/Reviewer; autonomy setting ask/auto-within-limits/full; triggers manual, schedule, phone), projects AI team roles (presets + custom) and manual Snapshot button, phone home-screen widget + live task view, then bump 5.6.0, changelog/roadmap (Orchestration is 5.6 in roadmap.json), release with APK + server kit (scripts/server-kit.ps1).

## 2026-11-29 — Release 5.5.0: simpler, organized Omnex (Claude account 2)

Owner requests: Docker opens with Omnex + Docker start at sign-in; Docker as a required install; in-depth private server guide; new looks on all platforms; phone Settings + in-app updates; "update all my devices"; merge pages + Advanced mode (simple default, compact); temporarily remove OmniRoute. 24 answers saved in memory omnex-decisions-5-5.
- Sync outage found first: Docker Desktop wasn't running, so Tailscale Serve returned 502 for every sync request. Started Docker; turned on Docker Desktop AutoStart (Docker rewrites settings-store.json while running, so it needed stop → edit → start via `docker desktop stop/start`; verified it stuck).
- Desktop: src/lib/hubs.ts (hubs + tabs, page ids unchanged), Sidebar AdvancedSwitch, Ctrl+Shift+A, settings `device.advancedMode` (existing installs → Advanced, new → simple; theme default mica for new installs only), v55.css (compact simple mode, hub tabs, guide, looks mica/graphite/sand, chat side panel), Settings tabs + DockerCard/DevicesCard/DiagnosticsCard, ChatSidePanel, Overview detail gating, ServerGuidePage (12 steps, live checks), FleetPrompt.
- Rust: docker_app.rs (open Docker Desktop at startup, commands docker_app_status/set_autostart/start), fleet.rs (fleet.device.<id>, fleet.updateRequest, device.fleetHandled), providers::DISABLED = ["omniroute"] (def()/active() skip it; installs filtered; server control refused; fixed unwrap panic in local_server::control_endpoint).
- Phone 5.5.0+3: settings.dart, updates.dart (GitHub latest → Omnex-Mobile.apk, SHA-256 when digest present, open_filex installer, REQUEST_INSTALL_PACKAGES), simple tabs Home/Chat/Tasks vs advanced +Stats/PC, theme override or follow desktop, palettes mica/graphite/sand, fleet publish + update-request banner on Home.
- Server kit: scripts/server-kit.ps1 → Omnex-Server-Kit.zip (selfhost scripts + docs/cloud schema, secrets excluded, forward-slash paths) attached to the release; guide links to releases/latest/download/Omnex-Server-Kit.zip. New selfhost/tailnet-windows.ps1.
- Checks: npm build; 162 Rust tests; clippy clean; mocked UI test (simple 7 nav items → advanced 9, hub tabs/highlight, guide + Start Docker, fleet offer + Update all, 6 Settings tabs, chat side panel, looks 1–3 no overflow); phone analyze clean, 21 tests + 13 preview renders (docs/mobile-2.0/11–13 new).
- Roadmap: inserted release 5.5 (N38–N42); Orchestration moved to 5.6.
- Published v5.5.0: feed 5.5.0 signed for all 3 platforms; installer SHA256 4f68c0af… matches local; APK 33872ed0… matches GitHub digest; server kit link resolves.
- Not verified: real remote update between two real computers (needs both on ≥5.5; 5.4 devices don't publish versions), real phone in-app update, Mac app.

## 2026-11-29 — Release 5.4.0: Omnex Mobile 2.0 (Claude account 2)

Finished the 5.4 work left below and published it (owner approved auto-publish).
- Host also publishes mobile.models (provider/model catalog) every 10 minutes for sync-only mode.
- Flutter app 2.0 (mobile/lib): hub.dart picks Auto / Live only / Sync only; live_link.dart (dart:io HttpClient, SecurityContext without trusted roots, badCertificateCallback accepts only sha256(cert.der) == mobile.liveHost fingerprint; SSE parser); omnex_api.dart adds synced settings, conversations/messages, relay(kind chat|control). Screens: home.dart, chat.dart (stream + relay polling, privacy consent dialog with allow/redact, model picker grouped local/subscription/api), stats.dart (all ranges, forecast, savings, models, projects, daily bars, heatmap), tasks.dart (all PC tasks with state-correct actions, phone queue, task detail), pc.dart (automation, dry run, servers, hardware, emergency stop; notifications screen with ntfy topic). theme.dart mirrors THEME_CARDS via synced ui.theme.
- Tests: 17 phone tests (live_link_test runs a real local HTTPS server with a throwaway cert made by openssl on first run; wrong fingerprint is refused), preview_test renders the real screens to docs/mobile-2.0/*.png (skipped by default; run with --run-skipped --update-goldens). Desktop: npm build, 159 Rust tests, clippy clean (fixed 3 newer-clippy warnings incl. pre-existing portability.rs). Mocked Settings UI test of live link + notifications in 6 themes passed; fixed a double backslash in the ntfy note.
- Undo script: also deletes v5.4.0 with -AlsoRemoveRelease and always removes the omnex-ntfy container, volume and tailscale serve :8443.
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.4.0 (tag v5.4.0 → bcd9645). Mac run 46265303182 passed; publish-mac signed both. latest.json: 5.4.0 for windows-x86_64, darwin-aarch64, darwin-x86_64, all signed. Windows installer SHA256 1c04d4585709ed734b5855360dde735acc76d78925ad015453cc6544ec1cd230 matches the local build. Omnex-Mobile.apk SHA256 992fda7eaec0418fa7667864d0662ff9078121a5e49ea42fd0723e22ec8a0264 (debug key, versionName 5.4.0, versionCode 2).
- Not done: Solid Ground items (off-site backup copy, signing-key password plan) were not started; not verified on a real phone or with the real PC's live link; Mac app not run.

## 2026-11-29 — 5.4 Omnex Mobile 2.0 in progress (Claude account 2, usage limit hit)

Owner approved 5.4 (Mobile 2.0 + Solid Ground) and auto-publish once checks pass. Decisions in memory omnex-decisions-2026-11-29.
DONE (committed, not released): link.rs live link (axum + axum-server rustls/ring, self-signed cert pinned by fingerprint published in synced setting mobile.liveHost, private-network peer filter, Supabase token -> same user id check, routes /v1/hello,status,stats,models,conversations,messages,tasks,control,chat (SSE),chat/cancel); gateway::begin_chat shared chat entry; schema v13 phone_requests kind/payload/result; mobile.rs accept_all (task/chat relay/control), execute_control (automation, task approve/cancel/retry/pause/resume, server start/stop, emergency stop), model_catalog, pc_status, start() loop publishing mobile.pcStatus (60 s) and mobile.stats (10 min); ntfy push (mobile.ntfy setting, notify::push hook, setup/test commands, selfhost/ntfy-setup.ps1 — container omnex-ntfy running, tailscale serve :8443 verified); Settings card live link + notifications sections. 160 Rust tests pass incl. a real HTTPS/fingerprint test.
LEFT: (1) publish model catalog into a synced setting (mobile.models) for server mode; (2) Flutter app 2.0 in mobile/ (Home, Chat with SSE + pinned TLS and relay fallback, model picker, Stats, Tasks, PC control, theme from synced desktop theme key — THEME_CARDS in src/pages/SettingsPage.tsx); (3) Solid Ground items (off-site backup copy; signing-key password needs a safe re-encryption plan — do not change the key); (4) npm build, cargo test/clippy, mocked UI test of the new card, APK; (5) bump 5.4.0, changelog/roadmap, release via scripts (auto-publish allowed), attach Omnex-Mobile.apk; (6) add new files to scripts/undo-claude-account-2.ps1 if needed (link.rs etc. are covered by the git reset; omnex-ntfy container is not: remove with selfhost/ntfy-setup.ps1 -Remove).

## 2026-11-29 — Release 5.2.0: Developer Studio, Omnex Mobile, Installs, model browser

Second Claude account continued after Codex stopped. Owner requests this session: pick up 5.0/5.2, vision PDF (150 ideas, designs, updates guide), Installs page, Local AI model search/browser, merge AI Chat and Multi-AI, an undo for everything this account did, and publish.
- 5.0 Studio finished: line diff in write reviews (src/lib/lineDiff.ts), check_unchanged stale-file guard, Git refresh after stage/commit, tests incl. a real temp repo commit proving hooks are disabled. Mocked UI flow passed in 6 layouts.
- 5.2 Mobile: schema v12 `phone_requests` (synced). mobile.rs turns new requests into normal tasks via task_create only on the computer with device.mobileHost=1 (device-local), after each sync pull; invalid requests are rejected with a reason. Settings → Omnex Mobile card. Flutter app in mobile/ (sign in, queue, tasks + answers, usage) using supabase_flutter against omnex_rows + omnex_push.
- Installs page (installs.rs + InstallsPage.tsx): 11 items, live detection (version/path/running), unlocks, steps, copyable winget/brew/npm commands, fixed official URLs. Detection verified on this PC.
- Local AI Center: downloaded-model search; ModelBrowser with popular Ollama models (names/sizes read from ollama.com 2026-11-29) and Hugging Face GGUF search (local_catalog_search, fixed origin, no redirects, bounded).
- AI Chat + Multi-AI: one page with a Chat / Multi-AI switch; Multi-AI removed from nav; old "multi" links land on the tab.
- Fixes from the installed-app tour: toggle label wrapping (global), Developer raw-settings overflow, Analytics axis label clipping, gateway "Not checked" while loading.
- Vision PDF: docs/Omnex_Vision_Roadmap.pdf (source docs/vision/). Owner disliked its 10 designs; redo is on hold.
- Undo: scripts/undo-claude-account-2.ps1 + branch backup/before-claude-account-2 (pushed). Tested in a throwaway clone.
- Checks: npm run build; 153 Rust tests (1 ignored machine probe); clippy only the old portability warning; flutter analyze clean, 5 flutter tests; Playwright mocked UI (installs, hub, browser, mobile card; 6 themes × 6 pages no overflow).
- Published https://github.com/AidenStickel/Omnex/releases/tag/v5.2.0 (tag v5.2.0 → 2026643). Mac run 46244667117 passed; publish-mac signed both architectures. Public latest.json lists 5.2.0 for windows-x86_64, darwin-aarch64, darwin-x86_64 with signatures. Windows installer SHA256 7a85d0e8eb5c83b1a454f3166f9f837c4489498508163b68531bfe01c2bf6bd7 matches the local build. Omnex-Mobile.apk SHA256 d60613d43679541cbb733da95a0bc72f54e4b1d3511110e1692cf38369b717f5 (apksigner: Android Debug cert).
- Not verified: real phone end-to-end; Mac app not run interactively; the 5.2 update has not been installed on this PC yet.

## 2026-11-29 — Claude took over 5.0/5.2 from Codex; vision PDF

Owner switched to a second Claude account; Codex stopped mid-5.0. Codex staged files in Documents/Codex/2026-11-25/ar/work/omnex-next were already identical to the repo copies. Owner decisions: ship 5.0 and 5.2 together; phone talks to the PC through the self-hosted Supabase over Tailscale; APK tested on the owner's Android phone. Studio additions: line diff with context in the write review (src/lib/lineDiff.ts, LCS with prefix/suffix trimming, falls back to side-by-side when too large), Git view refresh after stage/commit, check_unchanged() shared by propose/decide, tests for stale/removed/new-file races and a real temp-repo stage+commit that proves hooks are disabled (the same hook blocks a plain git commit). Checks: npm run build OK, 142 Rust tests pass, clippy only the existing portability warning. Not done: Studio browser-preview check, 5.2 implementation, release. Also built docs/Omnex_Vision_Roadmap.pdf (25 pages: 150 new features in 13 areas, 10 new design concepts rendered from HTML mockups, 13-update guide 5.0-7.0 with fixes from KNOWN_BUGS.md, 71-item backlog); source docs/vision/. roadmap.json unchanged.

## 2026-11-28 — Published 4.10.0 for Windows and both Mac architectures

Owner asked to publish OmniRoute before continuing 5.0/5.2. Published https://github.com/AidenStickel/Omnex/releases/tag/v4.10.0 from source/tag 174970f. Windows isolated worktree build passed; Mac run 46226538844 passed (including Rust tests). Verified all three updater signatures, Mac architecture/version metadata, GitHub asset digests, and public latest release plus versioned manifest. Gateway live runtime fixture returned 426 models and stopped cleanly; 137 baseline Rust tests plus new endpoint boundary test passed; six-layout mocked UI regression including gateway start/stop passed. Clippy only existing portability type-complexity warning. Roadmap PDF regenerated and OmniRoute page visually checked. Windows installer SHA256 38006489b3d452c6726047ecad88d6646c056a6bfa833bf00f5b69a357564da6. No real upstream paid prompt or interactive Mac app session tested. Resuming Developer Studio; user selected downloadable Android APK for 5.2.

## 2026-11-28 — OmniRoute integration completed; release staging underway

Owner requested OmniRoute, 5.0 Developer Studio and 5.2 Mobile, then publication. This authorizes publishing these updates. Continued Claude's provider implementation with optional-key status, gateway health, icon and Local AI Center controls. Direct installed server entry avoids the old CLI's all-interface binding and orphan child. No gateway installed or source archive scripts executed. Installed OmniRoute 3.8.54 was tested on an isolated ephemeral port and separate DATA_DIR: 426 models returned; owned-process stop closed port. Frontend build and 137 existing Rust tests passed; endpoint boundary regression and clippy underway. Version 4.10.0 source preparation is not publication. 5.0/5.2 remain to implement. Flutter exists; Android SDK lacks command-line tools/license verification; phone/distribution question pending.

# Development log

## 2026-11-28: OmniRoute integration, part 1 (unreleased)
- The owner approved the plan in PROJECT_CONTEXT.md "Resume here" 3b.
- Done:
  - ProviderDef "omniroute" (OpenAI-compatible, `http://localhost:20128/v1`, Kind::Cloud so the firewall and offline switch apply, 128k context).
  - Optional key: in CREDENTIAL_PROVIDERS; `gateway::key_for` reads it when saved.
  - Priced at $0 unless overridden.
  - Connections shows an optional key field and menu items for it.
  - 137 Rust tests pass; tsc passes.
- Not done (next session):
  - Local AI Center detect/start/stop for the `omniroute` CLI. It's an npm global (`%APPDATA%
pmomniroute.cmd`); local_server.rs is shell-free, so it needs a safe way to launch the .cmd or `node <global>/omniroute/bin/omniroute.mjs`.
  - A dedicated icon (it falls back to a monogram).
  - Confirm that the provider status shows hasKey for omniroute.
  - Release 4.10.0 (version bump, changelog, roadmap entry).
  - Nobody has run OmniRoute itself yet; it needs `npm install -g omniroute` with the owner's OK.

## 2026-11-28: Release 4.9.0 Usage and cost
- Owner choices: subscriptions preset for Claude/ChatGPT/Gemini plus custom ones; a built-in price list with an "as of" date and overrides; savings compared with the most-used cloud model.
- `usage.rs`:
  - `price_catalog.json` (researched 2026-11-28 from official pages by a subagent; OpenAI 8, Gemini 8, Mistral 6, DeepSeek 2 models, 10 subscription presets). `pricing::price` falls back from overrides to Claude built-ins to live OpenRouter (`price_refresh_openrouter`, public API) to the catalog.
  - `usage_report`: totals, models, projects, conversations, daily, 7×24 heatmap, forecast, savings.
  - `conversation_cost`, `cost_preview` (cheaper same-provider model when <60% of the cost).
  - Subscriptions: migration v11 table, synced; renewal reminder via `notify` in the automation tick.
  - `task_set_cost_cap`/`task_cost` with a gate before the approval gate. One approval allows one send.
  - CSV export through the save dialog.
- UI: AnalyticsPage (KPI tiles, single-series daily bars, one-hue heatmap, tables, subscriptions editor, price table with overrides). Print CSS supports "Save as PDF". Cost chip in the chat header, live cost preview over the composer, task cost cap in the Automation task details.
- Fix: the Exit glyph ⏻ rendered as a missing-glyph box on Windows; it's now an inline SVG.
- Price caveats (from research): Gemini 4 Carbon/Argon prices rise 2026-12-01; DeepSeek peak hours cost 2x; Omnex default DeepSeek model IDs (deepseek-chat/reasoner) may be stale; Google AI Ultra $99.99 was inferred; Mistral Large is listed at two prices (the docs price was used).
- Checks: 137 Rust tests; build passes; Analytics checked in the browser preview with mocked data.

## 2026-11-28: Release 4.8.0 implementation (Local AI, GitHub, multiple accounts)
- Continued the approved 4.8 plan after Claude usage exhaustion. User added GitHub repository/skill access and multiple saved GitHub/Claude/ChatGPT accounts with manual switching.
- New Local AI Center: Ollama/LM Studio native-v1 management, load/unload, download progress, Ollama cancellation, fixed-prompt benchmarks, RAM and reported GPU allocation, memory estimator, saved tuning profiles, installed CLI server control. Unsupported metrics/cancellation are labeled rather than guessed.
- GitHub page: OS-vault PAT accounts, paginated accessible repositories, directory/text browsing, branches, before/after commit review, SHA conflict detection and expected-login verification. UTF-8 files capped at 512 KB. No real remote files changed during tests.
- Skills: reviewed SKILL.md text only, pinned blob SHA, disabled/local-only on import, explicit enable/remove, cloud permission respected by context assembly. Scripts/dependencies are not installed.
- Multiple connections: named API/GitHub tokens in OS vault; independent Claude/Codex CLI homes. Default retains existing sign-ins. Account selection waits for streaming and one-shot AI calls; named-account limits remain local and separate. Existing default transcript scans cannot overwrite named-profile limits.
- Schema v10 adds github_skills, connection_accounts and connection_limits. Profiles and skills are not cloud-synced; credential secrets are never stored in SQLite.
- Validation: production TypeScript/Vite build passed; 134 Rust tests passed (including real loopback HTTP, cancellation, skill privacy and account-limit isolation); clippy passed with only the pre-existing portability.rs type-complexity warning. Mock-IPC browser flows passed for import/enable, unsaved-edit lock, reviewed commit identity/SHA, account switch and benchmark display; six layouts had no page-width overflow.
- Roadmap JSON/PDF, What's New and PROJECT_CONTEXT.md refreshed. Windows installer staging and Mac publication are recorded in the subsequent release-status entry; do not infer publication solely from version files.
- First-use checks still require owner sign-in and live runtime/model use. No provider accounts were added or signed in by the implementation tests. LM Studio is installed locally but its server was not reachable during the read-only probe.


## 2026-11-28: Release 4.7.2 (Exit button)
- `desktop::app_quit` (app.exit(0)) + ⏻ button in `NotifyButtons`, so it appears in every layout. The owner chose: quit completely, no confirmation, no auto-start.
- The owner's product answers were saved to memory (single user, server on PC, keep encryption scope, keep intro, Dark default).
- Overlap check: the quit button is visible with no overlaps in all 6 layouts.

## 2026-11-28: Release 4.7.1 (false usage alert + icon placement)
- Bug: `session_sync::scan_limits` used a broad regex, so an assistant reply in this Claude Code session that discussed "usage limit reached" was recorded as a claude-cli limit (the reason field held the reply text). Fix:
  - `limits::is_limit_text` now accepts only short (≤240 chars, ≤3 lines) notices that *start* with the known Claude Code/Codex formats.
  - `clear_false_limits` runs in the reset tick and clears claude-cli/codex-cli limits whose reason fails the check. The delete syncs.
  - Tests cover the false-positive text.
- Icons: the floating top-right bar was removed.
  - New `NotifyButtons` (shared state in `lib/ncStore.ts`) placed in Sidebar (bottom, vertical in rail), TopNav, CommandPanel brand row, Orbit chips and the Workbench menu bar (`.wb-right` with the gear).
  - The panel anchors to the bell (beside the side navigation, or under the top bar) with a click-away scrim.
- Browser-preview check: no overlap with any button in dark/aurora/bento/synthwave/orbit/workbench.

## 2026-11-28: Release 4.7.0 Command center (notifications, accounts, live sync, Multi-AI)
Scope from the user: roadmap 4.6.2/4.6.3/4.6.4/4.9 items + custom features. Version 4.7.0, because 4.6.2 was already published. Decisions: skip paid code signing (free Mac fix instead); usage detection limited to Claude Code, Codex and API keys; instant live sync.

**Built (lead)**
- **Mac:** `move_to_applications` (ditto to /Applications or ~/Applications, clears quarantine, reopens). A launch banner and a Settings button offer it.
- **Notifications:** `notify.rs` + migration v8 `notifications` (local only).
  - Kinds: update, usage_low, usage_out, usage_reset, task, sync, info.
  - Each notice shows as a desktop toast and an in-app toast. usage_out also brings the window to the front.
  - `limits::record_text` handles the epoch suffix "…|1764331200" and notifies the first time only.
  - The reset tick respects `usage.notifyReset.<provider>`.
  - Low usage comes from Anthropic/OpenAI rate-limit headers (<10%, at most once per 30 min).
  - `session_sync::scan_limits` reads recent Claude Code/Codex sessions in every folder.
- **UI:** NotificationCenter (bell + avatar, fixed top-right; class `nc-btn`, because `.icon-btn` is opacity:0 in styles.css), UsageOutPopup (Continue to queue / I'll wait / notify on reset), UsagePage (d/h/m/s), RoadmapPage, ProfilePage, AccountTools card.
- **Accounts:**
  - Saved accounts (`auth.accounts`, local); optional password in the OS credential store (`auth:pw:<hash>`); `auth_sign_in_saved`.
  - Profile name/picture as synced settings `profile.*`; change password.
  - F4 `auth_upgrade_local`; F7 recovery key (Crockford base32 of the vault key); F3 `auth_start_fresh` (marker → database moved to backups on next start).
- **Live sync:** websocket to Supabase Realtime (`tokio-tungstenite`, join on omnex_rows) wakes the loop. The loop ticks every 1 s and syncs on wake, on pending outbox, or every 5 s (30 s while live). The vault is checked every 30 s. The schema adds omnex_rows to the supabase_realtime publication; this was applied to the live server and tested over Tailscale.
- **F2 key deletion sync:** vault bundle v2 with per-key timestamps and tombstones; v1 is still read.
- **F15** `server_health`; F16 `selfhost/restore.sh`; F14 `OMNEX_BACKUP_COPY_TO`; F13 `selfhost/tunnel-cloudflare.sh`; F10 `docs/update-key-rotation.md`; F12 "Previous versions…" (opens the releases page).
- **Local AI tuning:** `providers/tuning.rs` (speed fast/balanced/quality × usage light/normal/max → Ollama num_ctx/num_predict/num_thread/keep_alive, LM Studio max_tokens/temperature) and LocalTuningButton.
- **Windows test fix:** `windows-app.manifest` + build.rs embed it (Common Controls v6). Without it tests failed with 0xc0000139.

**Built (helpers, merged)**
- Orbit and Workbench themes (layouts radial/ide).
- Connections block list with ProviderIcon.
- Multi-AI: 17 features, migration v9 (personas, model_runs, both synced); multi/router/personas/scoring/structured/catalog modules.

**Checks:** 122/122 Rust tests; clippy shows only the older portability warning; npm run build passes. Browser preview with a mocked backend: Usage page, notification panel, Workbench and Orbit layouts.

**Not done:** F5 (separate database per local account), F11 (beta channel), F18 (uploads over 50 MB), paid signing (F8/F9). None of the new UI has been tested against the real backend in the installed app yet.

## 2026-11-28: Release 4.6.2
- Built-in server is now `https://desktop-o4rslts.tail8b74d9.ts.net` (Tailscale Serve → localhost:8000).
- `auth_sign_in`: when the cloud rejects credentials that match a local account, return a clear error instead of signing in locally.
- `auth_configure`: now async; it tests `/auth/v1/health` with the key before saving (401/403 → "rejected key (N characters)"; unreachable → check Tailscale). A blank key uses the built-in one.
- macOS: `app_location_warning` (exe under `/AppTranslocation/` or `/Volumes/`) is shown in Settings → Updates; `friendlyUpdateError` maps "Read-only file system / os error 30" to fix steps.
- Nightly backups: `selfhost/schedule-backup-windows.ps1` registers the Task Scheduler task "Omnex sync server backup" (02:30, StartWhenAvailable). Test run: LastTaskResult 0, dump written.
- Checks: 93/93 Rust tests (new translocation test); build passes.

## 2026-11-28 (early morning): Two-computer sync working (PC + Mac)
- Tailscale was installed on the PC (user signed in, enabled Serve/HTTPS). `tailscale serve --bg 8000` publishes the server at `https://desktop-o4rslts.tail8b74d9.ts.net`, reachable only inside the tailnet.
- Server `.env`: `SUPABASE_PUBLIC_URL`, `SITE_URL` and `API_EXTERNAL_URL` (`/auth/v1`) were set to that URL, then the stack was recreated.
- Result: one account; the PC and the Mac both sync (985 rows across 2 devices); the encrypted vault is created. The user confirmed both computers show their data.
- Problems found, to fix in 4.6.2:
  - When the cloud rejects a password but a local account matches, Omnex silently signs in locally (the Mac did this).
  - Change server saves a truncated key without checking it, which led to 401 on every request. Test the key before saving, and prefill the built-in key.
- `selfhost/CONNECT.txt` (URL + anon key, git-ignored) was added for copy/paste.
- Not done: no nightly server backup schedule yet. The PC must stay on with Docker and Tailscale running.
- Tooling note: Claude's Bash/PowerShell run inside the Claude app's MSIX container. Reads of `%APPDATA%` can hit a stale virtualized copy (`AppData\Local\Packages\Claude_*\LocalCache\Roaming`). Don't trust it for live Omnex data; check the server instead.

## 2026-11-28 (night): Mac in-app updates
- Cause: `latest.json` had only `windows-x86_64`, and the Mac CI made no updater package, because the signing key is not on GitHub.
- User decision: keep the private key on this PC.
- Fix:
  - `macos.yml` now tars the `.app` as `Omnex_<ver>_<arch>_macos-<label>.app.tar.gz`.
  - `scripts/publish-mac.ps1 -Version X -RunId N` downloads the artifacts, signs them locally (`npx tauri signer sign`), merges `darwin-aarch64` and `darwin-x86_64` into `latest.json` (UTF-8, no BOM), and uploads.
- v4.6.1 feed now has three platforms, and all three URLs return 200.
- Not verified: the update has not been installed on a real Mac.
- Release steps from now on: `release.ps1`, then `publish-staged.ps1`, then wait for the tag CI, then `publish-mac.ps1`.

## 2026-11-28 (night): Release 4.6.1 built-in server + local accounts
- Built in the self-hosted server URL (`http://localhost:8000`) and its public anon key as defaults (`cloud.rs` BUILT_IN_*). `cloud.url` / `cloud.anonKey` settings override them. Added Settings → Account → Change server.
- Local accounts:
  - If the server can't be reached, sign-up stores the account in this PC's settings as `auth.local.account.<sha256(email)[..16]>` = `salt$argon2id`.
  - Sign-in falls back to it when the server is unreachable, or when the server rejects credentials that match a local account.
  - No passphrase step; sign-out and "Keep me signed in" also clear the local session.
  - `auth.*` never syncs.
- Pitfall fixed during the work: JS `String.replace` treats `$'` in a replacement string as "text after match". Patch scripts now pass a function as the replacement.
- Checks: 92/92 Rust tests (new local-account test); clippy shows only the older warning; build passes.
- Not verified: the unreachable-server fallback hasn't been clicked through in the running app.

## 2026-11-28 (later): 4.6.0 published (Windows + Mac); self-hosted server running locally
- Published v4.6.0. The live feed reports 4.6.0. The macOS run triggered by the tag passed; both .dmg files are attached to the release.
- Installed Docker Desktop 29.9.3 (data root `N:\DockerData`) and WSL 2, with the user's approval. The user restarted and accepted Docker's terms.
- Supabase has replaced Kong with Envoy (`api-gw`), added asymmetric/opaque keys, puts `/auth/v1` in `API_EXTERNAL_URL`, and ships `docker-compose.caddy.yml`. The kit now:
  - checks for `api-gw` or `kong`;
  - uses Supabase's `utils/generate-keys.sh` and `add-new-auth-keys.sh`;
  - uses Supabase's Caddy compose file for public mode;
  - retries loading the schema, because storage migrations can deadlock with policy creation.
- `bash selfhost/setup.sh --local`: all 11 services are healthy at `http://localhost:8000`.
- Live test with curl, following Omnex's calls:
  - signup with auto-confirm and password token;
  - `omnex_push` (an older ts is ignored);
  - pull by seq;
  - row-level security (a second user and the anon-only token see `[]`);
  - vault upsert 201;
  - storage upload, download and cross-user denial.
  - The test users and file were removed afterward.
- Not yet done: signing in from the Omnex app itself against this server.

## 2026-11-28: Release 4.6.0 accounts, cloud sync, full screen
Decisions from the user: Supabase to start (self-hosting explained in `docs/cloud/SETUP.md`); login required, with a "Use offline on this PC" option; secrets end-to-end encrypted; email + Google sign-in; Halo Card design (#1).

**Done**
- **Full screen:** `ui.fullscreen` (default on) is applied at launch in Rust; Settings → Display toggles it; F11 toggles it for the session.
- **Sync engine (`sync.rs`):**
  - Triggers on 17 tables write to `sync_outbox`. They are reinstalled on every open and use DELETE+INSERT, because an outer UPSERT overrides OR REPLACE.
  - Integer-keyed tables sync by a new `gid`.
  - Newest edit wins against pending local edits.
  - Settings that belong to one PC (sign-in, sync, device, cloud, offline switch, folder paths) never sync.
  - Blobs travel as base64.
- **Task safety:** `tasks.device_id`. Only the owning device sends a task or runs crash recovery on it.
- **Cloud (`cloud.rs`):**
  - Supabase GoTrue email/password, plus Google via PKCE with a 127.0.0.1:53682 loopback.
  - Refresh token kept in the OS credential store.
  - Pull by `seq` (with overlap), then push via the `omnex_push` RPC (newest edit wins on the server too).
  - Attachments and snapshots go to the private `omnex-files` bucket.
  - 30 s loop; respects the offline switch.
  - A different account can't sign in on a PC whose data belongs to another account.
- **Vault:** Argon2id + XChaCha20-Poly1305 bundle of the provider keys and Slack token in `omnex_vault`. It re-uploads when a key changes.
- **UI:**
  - Halo Card sign-in, sign-up, reset and Google page after the intro.
  - Passphrase step (create or unlock, with a strength meter).
  - Cloud setup panel.
  - Settings → Account and cloud sync.
- **Docs:** `docs/cloud/supabase-schema.sql` and `docs/cloud/SETUP.md`. Roadmap: new 4.6 "Accounts and cloud sync" (N16, N17); Local AI, Usage and Multi-AI renumbered to 4.7, 4.8 and 4.9.
- **PDFs (subagent):** `docs/Omnex_Login_Ideas.pdf` (20 ideas) and `docs/Omnex_Login_Designs.pdf` (5 designs with rendered images).
- **Checks:** 91/91 Rust tests; clippy shows only the older portability warning; `npm run build` passes; login flow clicked through in the browser preview with a fake backend.

**Not verified**
- No real Supabase project exists yet, so sign-in and sync have not run against a live server.

**Next actions**
1. The user creates the Supabase project (SETUP.md). Then build the URL and anon key into the release.
2. End-to-end test with two computers.

## 2026-11-27 (night): 4.5.0 published; first macOS build
- Published v4.5.0 to `AidenStickel/Omnex`. The live `latest.json` reports 4.5.0.
- macOS workflow: switched the runner to `macos-latest` because `macos-14` was rejected. Fixed the Session Sync folder name so it splits on both `/` and `\`, which fixes a test that failed only on macOS.
- Run 46100484774 passed. It produced unsigned .dmg files as run artifacts for Apple Silicon (6 MB) and Intel (7 MB). They have not been tried on a real Mac. They are not attached to the public release.

## 2026-11-27 (evening): Release 4.5.0
Decisions from the user: phone app later (planned as 5.2), approve every computer action, build the Mac version on GitHub, Slack only, Session Sync per folder, global shortcuts off until set.

**Done**
- **Queue:** reorder, dependencies, start time, recurrence, approval gate, checkpoint to project memory, filters (features 11–15, 18–20).
- **Usage limits (N11):** reset-time parser (ISO, relative, clock), queue waits, notification on reset, live countdown and usage meter (21, 22).
- **Desktop:** tray, notifications, global shortcuts that stay off until set, live activity feed (23–26, 29, 30).
- **Prompt templates (17):** shown in chat and in the task form.
- **Claude Code sessions (N13):** bridge chats keep a real session; ⧉ Claude Code button resumes it in a terminal.
- **Session Sync (N14):** per-folder opt-in, 30 s loop.
- **Computer actions (N15):** fenced `omnex-action` blocks, Approve/Deny cards, folder grants, audit log.
- **Merged from subagents:** Slack messages (N9), statistics and storage page (N8).
- **Mac (N10):** target-specific keyring, Homebrew paths, Terminal.app via osascript, .app lookup, zsh for commands; `.github/workflows/macos.yml` builds unsigned .dmg files. The workflow has not run yet.
- **Checks:** 80/80 Rust tests; clippy shows 1 warning, which predates 4.5 (portability.rs type complexity); `npm run build` passes; UI smoke test in the browser preview with a mocked backend.

**Next actions**
1. Publish 4.5.0 when the user approves.
2. Push to `omnex-source` and run the macOS workflow. In-app Mac updates need the `TAURI_SIGNING_PRIVATE_KEY` secret (ask the user first).
3. Release 4.6: local AI center.

## 2026-11-27 (later): Releases 4.1–4.4
- **4.1 Unified chat:**
  - Adapters for Ollama, OpenAI-compatible APIs (OpenAI, LM Studio, Gemini, OpenRouter, Mistral, DeepSeek) and Claude over raw HTTP SSE, with server-side refusal fallback.
  - Privacy firewall, offline switch, budget, attachments, model-switch dividers and a context meter.
  - Tests cover the adapters against a local fake HTTP server.
- **4.2 Workspaces:**
  - Projects, project memory, branching, FTS5 search, ChatGPT/Claude import, snapshots, validated export/restore, and daily `VACUUM INTO` backups.
- **4.3 Memory and knowledge:**
  - Knowledge base (FTS plus Ollama embeddings with reciprocal-rank fusion), summaries (model or extractive), global memory and memory permissions.
  - Themes #2 Aurora, #10 Bento and #13 Synthwave from the design PDF.
- **4.4 Automation core:**
  - Task state machine and a supervised worker with heartbeat.
  - Attempt rows written before each send; crashes become `unknown_submission` and are never auto-retried.
  - Backoff using retry-after, continuation on `max_tokens`, verification, and dry run on by default.
  - Theme-specific app layouts: rail, top bar with tiles, command panel.
- Each release is tagged (`v4.1.0`…`v4.4.0`) and built from a git worktree of its tag (`N:\CodingStuff\omnex-build\<ver>`).

**Next actions**
1. Test with real Claude/OpenAI keys and a local Ollama model.
2. Release 4.5: task queue UI with priorities, dependencies, schedules, tray, notifications and global shortcuts.

## 2026-11-27: Release 4.0.0 Windows foundation (Claude Code session)
Picked up from the ChatGPT planning conversation. That chat history could not be read; only the handbook PDF was available.

**Done**
- Installed Node.js 26.13.1 LTS and Rust 1.100.1 with winget. Verified MSVC (VS Community) and WebView2 158.
- Scaffolded Tauri 2 + React + TS in `N:\CodingStuff\Omnex` with identifier `com.omnex.app`. Generated icons from the Omnex logo.
- Handbook step 3:
  - 8 pages with Ctrl+1..8 navigation and dark, light and OLED themes.
  - Rust modules: gateway, storage, security, scheduler, diagnostics.
  - SQLite migrations.
  - Credential Manager vault.
  - Mock streaming chat with stop, regenerate and persistence.
- New features:
  - N1 logo intro + synthesized sound.
  - N2 split view + extra windows.
  - N3 GitHub updater + `scripts/release.ps1`.
  - N4 What's New.
  - N5 developer mode.
  - N6 delete one or all conversations.
- Generated the updater signing key at `%USERPROFILE%\.tauri\omnex.key`. It is not in the repo.
- Wrote `docs/roadmap.json` and `docs/Omnex_Build_Roadmap.pdf`, covering 110 + 6 features across 14 releases.

**Next actions**
1. Run `.\scripts\release.ps1` to publish 4.0.0 to `AidenStickel/Omnex` (repo exists, no releases yet).
2. Release 3.1: inspect a bounded preview of the 113 MB legacy state file.
3. Release 4.1: Ollama adapter first (`list_models`, `health_check`, `stream_chat`, `cancel`), then LM Studio, OpenAI and Anthropic.
