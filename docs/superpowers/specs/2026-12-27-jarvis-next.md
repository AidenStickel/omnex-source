# Argus JARVIS functionality: owner's 15 answers + hands-on-screen answers (2026-12-27)

**Purpose:** Record what the owner wants added to Argus to work like JARVIS in the Iron Man films.

**EX:** Build first: hands on screen (glowing cyan hand skeletons that grab, move, resize, minimize, close and click windows). Also wanted:
- full home control
- gesture-driven panels
- voice-run workshop projects
- "build me an app" with an OK before running
- live awareness (calendar, email, PC/network, news)
- research reports
- dramatic voice-built protocols
- gentle screen watching
- a summonable full HUD
- music on request
- more JARVIS wit
- identify + suggest for held-up objects
- a private day log

Translation is not wanted.

| # | Topic | Decision |
|---|---|---|
| 1 | Home control | All four: smart plugs + lights, climate, security cameras + doorbell, TV + speakers. |
| 2 | Holo UI | Gesture-driven panels: grab, move, zoom and dismiss Argus's panels and 3D views by hand. Plus **hands on screen** (below). |
| 3 | Workshop | Voice-run projects: folder, plan, notes, files and status by voice, tied to Code and Library. |
| 4 | Build for me | Builds and tests locally, shows the result, and asks before installing or running. |
| 5 | Awareness | All four: calendar + deadlines, email/message triage (never sends without OK), PC + network status, news + weather alerts. |
| 6 | Research | A report + spoken summary (web only when allowed). |
| 7 | Protocols | Voice-built and dramatic: create any protocol by voice; Argus announces it with lights, sound and a HUD card. |
| 8 | Screen watch | Gently: notices errors, crashes and finished tasks, and speaks only when it matters. |
| 9 | Full HUD | "Argus, HUD on" summons a transparent overlay across the monitors; "HUD off" hides it. |
| 10 | Music | Only on request. |
| 11 | Banter | More JARVIS wit: film-style lines, still calm. |
| 12 | Translate | Not needed. |
| 13 | Show + act | Identify a held-up object and suggest an action. |
| 14 | Day log | A private local log, asked about anytime and deletable. |
| 15 | First | **Hands on screen + grab windows.** |

## Hands on screen
| # | Topic | Decision |
|---|---|---|
| H1 | Look | A glowing cyan hand skeleton (joints + fingers), see-through, following the real hands across the monitors. |
| H2 | Hands | Both. |
| H3 | Actions | All: pinch + drag to move a window or tab across all 4 monitors; two-hand resize; flick to minimize and fist-crush to close (asks if unsaved); a quick pinch to click. |
| H4 | When | Say "hands on" or hold both open hands up; "hands off" or dropping the hands for a few seconds turns it off. |

## As built: Hands on screen

**Purpose:** Record how hands on screen works, so later changes keep its rules.

**EX:** Both hands show as glowing cyan skeletons on all four monitors and can tap, move, resize, minimize and close windows. "Hands on" or both open hands held up for 1 s starts it. "Hands off" or 4 s without hands stops it. Camera gestures and the finger mouse pause while it runs.

| Part | Where | How it works |
|---|---|---|
| Mapping | `src/lib/camera/handscreen/geo.ts` | The action point is the middle of the thumb and index tips. It goes through the finger mouse's corner calibration (`mouse.calFinger`, else the default box), speed, One-Euro smoothing, dead zone and acceleration (`mouse/pointer.ts`). The result is a physical pixel on the virtual desktop (x = -1920 to 5760 on the owner's desk). The skeleton keeps the hand's real shape at a fixed palm length (70, 95 or 125 px). |
| Engine | `handscreen/engine.ts` (pure) | One state per hand: idle, pinch, grab, tab, resize, fist, none. The pinch closes under 0.24 hand sizes and opens over 0.40. It must stay open 90 ms before a grab drops. A hand lost under 400 ms keeps its grab. |
| Tap | engine | A pinch released within 280 ms that moved under 28 px clicks at the pinch point (real mouse, `handscreen_input`). Only over a window it may touch. No tap while the other hand holds a window. |
| Pinch + drag | engine + `handscreen_place` | A pinch held 280 ms or moved 28 px grabs the window under it. The window follows the hand with `SetWindowPos` (asynchronous, no activation). A maximized window is restored under the hand first (`handscreen_grab`). A pinch within 44 px of a browser window's top drags with the real mouse, so a tab tears off as usual. |
| Two-hand resize | engine `resized` | Both hands pinching the same window resize it. The edges follow the hands. The middle follows the hands' middle. The size stays between 320 x 200 and the desk. The window stays on the desk. One hand letting go returns to moving. |
| Flick | engine `isFlick` | A grabbed window thrown down at least 150 px within 160 ms, faster than 2,600 px/s, is minimized. It is put back where it was before the grab first, so it restores there. |
| Fist-crush | engine + `ask.ts` | A closed fist (`handPose` "fist") held still (palm moves under 0.06) for 400 ms over a window asks to close it. A fist that forms through a pinch never clicks. A 1.5 s cooldown follows. Unsaved work (the title test in `voice3/windows.rs`) asks first: thumbs up saves and closes, a second fist closes like X (the app shows its own "Save?"), an open hand or 8 s cancels. Closing uses `voice3_close`. |
| On / off | `handscreen/activate.ts` | `BothPalms`: two open palms held 1 s, roughly still, once per hold. `AutoOff`: no hands for 4 s (2 to 30 in the panel). A watchdog stops it when camera frames stop. Force-off and camera games stop it too. "Hands on" clears a camera force-off. |
| Pausing | `activate.ts` `pauseOthers` / `restoreOthers` | A gesture gate lets nothing through (swipes, signs, the points and pinch that move Argus, air drawings). The vision loop skips the gesture tracker, the gesture doctor and the mouse tick. The finger mouse stops and returns if it was on. |
| Runtime | `handscreen/run.ts` (lazy) | Loaded on "hands on", the gesture or the panel button. Hover lookups run about 10 times a second per hand, never while a hand holds a window. One window move is in flight at a time, and the newest wins. Overlay frames go out at up to 33 per second and are skipped when unchanged. |
| Rust | `src-tauri/src/camera/handscreen.rs` | `WindowFromPoint` + `GetAncestor(GA_ROOT)`. Omnex's click-through overlays are looked under with a z-order `EnumWindows` scan (visible, not minimized, not cloaked, not click-through). It never touches Omnex's own process, shell classes (desktop, taskbars, Start, Task View, menus), borderless full-screen windows or anything with EverBetter in its name. Every action checks the window again. Elevated windows report "runs as administrator". The real mouse moves only while armed, and disarming releases a held button. |
| Overlay | `public/hand-screen-overlay.html` + `.js` | One transparent, click-through, always-on-top window the size of the virtual desktop, closed when off. A canvas draws the bones with a soft glow, joints, a see-through palm, the pinch point, the fist's progress ring, a dashed outline on the hovered window and a solid glow on a grabbed one. Joints glide between camera frames with `requestAnimationFrame`. Only the last drawn area is cleared, and drawing stops when nothing moves. |
| Voice | `src/lib/voice/cameraCommands.ts` | "Hands on", "show my hands", "turn on hands on screen"; "hide my hands", "turn off hands on screen". A plain "hands off" means this only while it is on. Otherwise Argus Hands' "hands off" answers. |
| Settings + UI | Camera → Gestures → Hands on screen (`HandScreenPanel.tsx`) | `camera.handScreen.gesture`, `autoOffSecs`, `size`, `tap`, `flick`, `crush`, `resize`. On/off buttons and how-to list. |

**Performance (estimate, not measured on the owner's PC):** The camera loop runs at the tracking speed (auto, up to 30 checks a second), as in mouse mode. The added work per frame is under 1 ms of JavaScript: mapping, the engine and one JSON frame of about 1 KB. Rust calls are one window move and about 20 hover lookups a second. The overlay draws about 50 short paths per frame at up to 60 fps, under 1 ms. Compositing a full-desktop transparent window costs some GPU time while hands are drawn.

**Needs the real camera and desk to verify:** the corner calibration covering all four monitors, the pinch thresholds on the owner's hands, the flick speed, the fist hold, tab tear-off in Chrome or Edge, resizing apps with their own minimum sizes, the overlay spanning all monitors at the owner's scaling, and the GPU cost of the overlay.
## As built: awareness, screen watching, show and act, day log (answers 5, 8, 13, 14)

**Purpose:** Record how live awareness, gentle screen watching, show and act and the private day log were built.

**EX:** One Rust watcher thread (5 s tick) reads cheap local signals and keeps the day log; the main window's rules
decide what becomes a card or a spoken line. Every item follows the proactivity setting and quiet hours, never
repeats, and only reports. Settings live on the Companion page card "Argus: awareness".

**Watcher** (`src-tauri/src/argus/aware.rs`, parsers in `aware_sense.rs`): a background thread started with the app,
the same supervised-loop idea as the automation tick (a panic in one tick resets its state, the loop keeps going).
- Every tick: the window in front for the day log (unless paused).
- While Argus is out and screen watching is on (`argus_aware_active`): the title in front (sent on change); the
  visible text of a terminal every 15 s (UI Automation text pattern of the focused element, else the control
  names; sent only when it changed; code editors are left out: their text is source code, and builds run in them are
  caught by the build tool's exit code); build tools found every 10 s (`cargo`, `msbuild`, `dotnet build/test`,
  `ninja`, `make`, `cmake --build`, `go build/test`, `gradle`, `mvn`, `node` running npm build/test, vite, tsc, webpack,
  jest or vitest), each held by a handle so its exit code can be read after it ends; rust-analyzer's and editors'
  `--message-format=json` checks and tools started by another build tool are skipped; crashes and hangs from the
  Application log (events 1000 and 1002) every minute.
- PC awareness on: a TCP connect to 1.1.1.1:443, 8.8.8.8:53 or 9.9.9.9:443 every 30 s (nothing sent; two failures in a
  row = down; skipped in Omnex's offline mode); `Get-PhysicalDisk` health 2 minutes after start, then every 30 minutes.
- New-device alerts on: `arp -a` every 5 minutes (dynamic entries on private networks; the first look only learns;
  known devices in `<data>/argus/aware_devices.json`; "Forget the devices I know" on the card).
- Signals go to the window as `omnex://argus-aware` (`front`, `text`, `build`, `crash`, `net`, `device`, `disk`).

**Rules** (`src/lib/argus/aware/rules.ts`, `screen.ts`; runtime `run.ts`, lazy, started and stopped with Argus Talk):
- `decide()`: the voice goes through Talk's one gate (`talk/gate.ts`); the card shows when the gate only held the
  voice back (spacing, "only when asked", small news, quiet hours); nothing pops up over a full-screen game unless it's
  high priority; while away the line is held for "welcome back". Quiet hours keep the voice off even for critical lines.
- Nothing repeats: each item has a key kept in `Seen` (localStorage `omnex.argus.awareSeen`, 30 days, at most 600).
- Calendar (every minute, the feed read every 10 minutes through Mind's `calendarRange`): reminders at 30 minutes and
  the Mind card's reminder time (10 by default); deadlines ("due", "deadline", "submit", "expires"…) a day, two hours
  and half an hour before; all-day events only as deadlines; each event and lead once. "Sir, your dentist appointment
  is in 25 minutes." Mind's own minute reminder stays quiet while this runs (`mind.awareCal`).
- Email and messages (every 10 minutes): unread mail scored by plain rules (urgent words +5, important words +2, a
  reply +1, no-reply and newsletter senders −4, sales −3, "unsubscribe" −2; 2 or more = important, 5 or more = urgent),
  plus new Discord and Phone Link messages. "Sir, two important emails; one from Sam about Friday plans and a Discord
  message from Alex." The card lists them and opens the Argus mind card. Nothing is ever sent from here.
- PC and network (from the watcher): "the internet just dropped" / "is back, after 4 minutes", "a new device joined
  your network at 192.168.1.40", "your drive WD Blue reports it may fail soon. Back up what matters." Temperatures and
  low disk stay the Guardian's (they already show as cards). Argus never fixes any of it (owner: "only tell me").
- Weather (every 30 minutes, online only): Open-Meteo's next six hours for Talk's saved place, else the Mind card's
  city: thunderstorms (95/96/99), heavy or freezing rain, heavy snow, violent showers, gusts of 45 mph (72 km/h).
  Once a day per kind: "Sir, thunderstorms expected in Portland around 5 PM."
- News (every 30 minutes, online only): headlines from Mind's news feed that name a followed topic as a whole word
  (Topics I follow, empty by default = no news alerts); at most 3 an hour.

**Screen watching** (`screen.ts`): titles ("(Not Responding)", error dialogs, "… complete"; never browser titles), new
terminal lines only (the first read of a window is the baseline), compiler and test patterns (rustc/cargo, TypeScript,
npm, MSBuild, test runners, Python tracebacks, panics, webpack; a failure beats a finish), build tools' exit codes (a
success counts after 30 s), and Windows crash records. "That build just failed, sir. Want me to look?", "The tests
finished, sir.", "Notepad isn't responding, sir.", "Stalker2 just crashed, sir. Want me to look into it?". Lines at least
2 minutes apart (crashes excepted), the same signal never twice in 30 minutes, a build's exit and its terminal text
told once. "Take a look" / "what's wrong?" / the card's Look button (only for 10 minutes after): the local vision model
reads the screen through screen help (`companion_screen_look`), or Mind's PC diagnosis for a crash. No picture before.

**Show and act** (`showAct.ts`, `actions.ts`): with Argus out and the setting on, "What's this?" (and the camera's
held-up offer, `noticeHeld`) asks the Eyes-slot vision model for `KIND:` and `NAME:` lines plus a description; plain
code maps it: a game case matched to Argus Hands' game list → "That's ELDEN RING, sir. Want me to start it?" (Play);
not installed → a search; a book → "Shall I add it to your reading list?" (a Notes note called Reading list, each book
once); a part or product → "Want me to search for it?" (DuckDuckGo in the browser). The card's button (`act:do`) or
"start it" / "add it" / "search for it" runs it; nothing runs otherwise. Card buttons may now be `act:<id>`
(`cardModel.ts` cleanRich), handled in the main window (`cardsRt.ts` → `aware/actions.ts runAct`).

**Day log** (`src-tauri/src/argus/daylog.rs`, `src/lib/argus/aware/dayLog.ts`): its own SQLite file
`<data>/argus/daylog.db` (WAL), never synced. Spans of (app, project, game): the program's friendly name, the project
from a code editor's title (VS Code / Cursor / Windsurf, Visual Studio, JetBrains IDEs, Sublime), the game from the
store libraries (else a launcher's games folder). No window titles, keys or pictures are stored. Samples of the same
thing up to 20 s apart join; a switch starts where the last ended; spans never cross midnight; idle over 5 minutes is
left out except in a game (controllers don't count as input). Pause: `device.argus.daylog` = "0" (read once a minute).
Commands: `argus_daylog_summary` (per day or range: total, programs without game time, projects, games, per-day
totals), `argus_daylog_last` (game → project → program, fuzzy names), `argus_daylog_days`, `argus_daylog_delete_day`,
`argus_daylog_clear`, `argus_daylog_status`. Questions are read and answered with plain code (weeks start on Monday):
"What did I work on Tuesday?" → "On Tuesday you were on the PC for 5 hours 10 minutes. You worked on Omnex (2 hours 30
minutes)… We talked 6 times." (from Mind's memory days), "When did I last play Stalker?" → "You last played S.T.A.L.K.E.R. 2
on Tuesday at 9:40 PM, for 1 hour 5 minutes that day.", "How long did I game this week?". "Pause my day log", "resume my
day log", "delete today from my day log", "delete my whole day log" (asks first). The card lists each day with Show
and Delete, Delete everything (asks first) and the pause switch.

**CPU:** the watcher sleeps 5 s between ticks; per tick one foreground-window read and at most one small SQLite
update (writes every 30 s or on a switch). Screen watching adds a light process refresh every 10 s (names, parents,
command lines read once per process), one exit-code read per running build tool, a UI Automation text read every 15 s
only with a terminal in front, and `wevtutil` once a minute. Internet: one TCP connect every 30 s; drives:
one PowerShell call every 30 minutes; devices: `arp -a` every 5 minutes. The window's rules run once a minute.

**Unverified on the real PC:** UI Automation text from Windows Terminal and the VS Code terminal (the text pattern of
the focused element), exit codes of real builds (handle rights), the crash query's XML on this Windows build,
`Get-PhysicalDisk` output, the neighbor table with Docker/Hyper-V adapters, and the vision model's KIND/NAME format.

## As built: full HUD (answer 9)
- **Phrases:** "Argus, HUD on", "show me the HUD", "bring up the HUD", "full HUD", "suit up", "heads up display on" show it. "HUD off", "hide the HUD", "close the HUD", "dismiss the HUD", "HUD away" hide it. "Toggle the HUD" flips it. The phrases sit first in the phrase table (`src/lib/voice/argusHudCommands.ts`, action `argus_hud`), so the older "hide the HUD" (clear the panels) can't take them. HUD off also clears the panels beside Argus. The phrases work whichever companion is out.
- **Window:** one transparent, always-on-top, click-through window covers the box around every monitor (the owner's four 1920 x 1080 screens, x -1920 to 5760). Rust `argus_hud_show(on)` / `argus_hud_screens` live in `src-tauri/src/argus_talk/hud.rs`. The page is `index.html?window=hud` (`src/components/argus/hud/HudWindow.tsx`, its own lazy chunk). It turns clicks on only while the mouse is over one of its buttons (a `companion_cursor` hit test eight times a second, then `companion_passthrough`).
- **Esc:** the window never takes the keyboard. While it shows, a Rust thread watches the Esc key (`GetAsyncKeyState`, every 40 ms), hides the window and sends `omnex://argus-hud-closed`. A press of Esc in any program hides it.
- **Layout** (`src/lib/argus/hud/model.ts` `hudLayout`):
  - Main monitor: the time and date on top, Argus's rings in the middle with what he's doing ("Listening", "Working on it", "Waiting on you", "Standing by"), and now playing below.
  - Left of main: system status (Guardian bars for CPU, GPU, VRAM, RAM and drives, plus the network line and the status line).
  - Right of main: tasks and what waits on you, then the next calendar event.
  - The next monitor right: the latest popup cards, then the weather.
  - With fewer monitors the groups share a screen (system in the left column, the rest in the right column).
- **When panels show:** the time, the rings, system and tasks always show. Now playing shows only while something plays (Omnex's welcome song, or the PC's media session through `lyrics_now_playing`). The calendar shows only with an event in the next day (Mind's `mind.events`). Cards show only when there are any (the HUD window listens to the same `omnex://argus-panel` event as the companion). Weather shows only with the city set, weather allowed (`briefWeather`) and not offline, fetched at most every 20 minutes.
- **Data:** `src/lib/argus/hud/hudRt.ts` in the main window sends a snapshot every 2 s while the HUD shows (`omnex://argus-hud-data`) and stops when it hides or Esc is pressed. `cardsRt.ts` `activityNow` is exported for the tasks.
- **Look and motion:** near-black glass, thin cyan #2fe6ff lines, corner brackets on every monitor and box (`hudWindow.css`). The motion setting `argus.hudMotion` offers Subtle (default: slow ring turns), Full (faster rings, a scan sweep, a breathing core) and Still. Reduced motion in Settings always means still.
- **Settings:** Companion, Argus: talk, "Full HUD" has an on/off switch (`argus.hud`, on), a HUD motion choice and a "Show or hide the HUD" button.
- **Tests:** `tests/ui/jarvisHud.test.mjs` covers panels, layout with 4, 3, 2 and 1 monitors, show/hide rules and Esc, motion, words and phrases. `tests/ui/jarvisHudScreen.test.mjs` draws the HUD over four monitors, checks the close and Open buttons, and checks the Talk card rows. Rust unit tests in `hud.rs` cover the monitor box, the page coordinates and the main monitor.
- **Not verified on the real screens:** the window spanning all four monitors (including mixed scaling), click-through with the cursor hit test, Esc from other programs, and how the transparent overlay performs on top of games.

## As built: voice-built, dramatic protocols (answer 7)
- **Create:** "Argus, create a protocol called House Party: dim the lights to purple, open Spotify, set volume to 60" works with a colon, with commas, with "that", or with no punctuation at all. `createRule` in `argusControlCommands.ts` runs before the phrase table, and `protocolParse.ts` `splitNameBody` ends the name at the first step word.
- **How steps are checked:**
  1. The built-in rules run first. "Dim the lights to purple" becomes two steps: the color, then 30 % brightness.
  2. Omnex's own safe voice commands come next, through the new `voice` step kind (`protoOps.ts` `knownStep`). Examples are "open the downloads page" or a website. A command is refused when its risk isn't "safe", when it sends text to the AI, when it types or presses, or when it is another protocol.
  3. The home AI comes last.
  4. A sentence said without "and" or commas is split at its step words (`splitAtVerbs`) when that helps. Spoken numbers become digits.
- **Unknown steps:** the read-back names any part it couldn't place: "I didn't understand 'juggle oranges'. Shall I save it without that part? Or say it again." Nothing is saved without a yes.
- **Other phrases:**
  - "change House Party to ..." replaces the steps.
  - "add open Steam to the House Party protocol" adds steps.
  - "rename the House Party protocol to Party Time" renames it. A ready-made protocol is copied, then hidden.
  - "delete the House Party protocol" asks first (the action's risk is "confirm"). A ready-made protocol is hidden.
  - "list my protocols", and "run House Party protocol" or just "House Party protocol".
- **Dramatic run** (`protocolShow.ts` `runShow`; the ready-made Gaming, Work, Night, Focus and Movie protocols get it too):
  1. Argus speaks the announcement in the films' style ("Initiating House Party protocol, sir.") while the steps start.
  2. A short power-up sound plays. It is made with WebAudio, with no sound file and nothing downloaded, and it is skipped during do-not-disturb.
  3. A HUD card (`protocol`) shows the steps ticking off (◦ ▸ ✓ ✗), a step meter and a status line. The steps run a beat apart (280 ms) so the ticks can be seen.
  4. A SignalRGB accent plays when the lights are on: brightness up, down, up and back with the API, else a cyan flash and back.
  5. The protocol's own closing line plays, or "House Party protocol complete, sir.", plus any step that failed.
  - "Stand down" runs without the show.
- **Settings:** Control card, "Dramatic protocols" (on) and "Play a short sound when a protocol starts" (on), stored in `device.argus.control` as `dramatic` and `protoSound`.
- **Tests:** `tests/ui/jarvisProtocols.test.mjs` covers parsing, the voice phrases, validation, unknown parts, change, add, rename, delete, the run sequence, the announcement, failures and the switches. `tests/ui/jarvisProtocolOps.test.mjs` runs end to end with the Rust side faked.
- **Not verified on the real PC:** the accent with the owner's SignalRGB setup, how loud the sound is, and voice steps run through the live controller.

## As built: more JARVIS wit (answer 11)
- **New pools:** `src/lib/convo/wit.ts` adds film-style dry line pools for acknowledgements, completions, errors, protocol start, done, failed, saved and deleted. Examples: "As you wish, sir.", "Done, sir. Shall I alert the media?", "I've taken the liberty of seeing to it, sir.", "A minor setback, sir: ...". Every pool has plain and witty lines.
- **How lines are picked:**
  - The wit setting sets the odds (neutral 0, light 0.35, lots 0.75).
  - At work (the professional style) Argus stays plain.
  - The same line never comes twice in a row.
  - `{a}` follows the address setting ("sir", the first name, or nothing).
- **Argus's spoken replies:** `signature.ts` `styleAck` now takes the wit level, so a bare "Done." and "That didn't work: ..." come out in his words (`talkRt.ts` passes `talk.s.wit`).
- **Small talk:** `replies.ts` has more witty lines for thanks, praise, hello, good night, bye, how are you, what's up, who are you, sorry, ack, laugh, no worries, insult, present, happy and bored. The "alert the media" line is in happy and praise.
- **Fixed lines:** `personality.ts` has more butler variants for ack, done, status, end of conversation, welcome back and nothing new. These fixed lines also never repeat back to back.
- **Default:** `argus.wit` is now **lots** (it was light). Lots of wit in the chat prompt asks Argus for calm, gentle, never-mean wit. CRT Bot shares the setting, so its playful lines also come up more often. The Wit choice lists "Lots of wit (default)" first.
- **Tests:** `tests/ui/jarvisWit.test.mjs` covers the lines, the setting, the address, no repeats and variety, and spoken replies. `convoBrain.test.mjs` now expects the new default.
