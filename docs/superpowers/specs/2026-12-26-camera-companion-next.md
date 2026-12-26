# Camera and companion: what's missing (owner's 10 answers, 2026-12-26)

Owner: "Ask me 10 questions about what you think I'm missing in omnex with camera and companion. Go in depth."
Not built yet. All of it stays local first (north star: all-local), all new code lazy.

| # | Topic | Owner's answer |
|---|---|---|
| 1 | Puppet / avatar mode (CRT Bot copies your face live, OBS overlay) | **No.** He stays his own character; mirroring stays at waving and smiling back. |
| 2 | Hands-free PC control | **Both, switchable:** finger mouse (point to move, pinch to click, two fingers to scroll) and head mouse (head moves the cursor, blink or mouth-open clicks). Turned on by gesture or voice so it never grabs the mouse by surprise. |
| 3 | Focus and wellbeing (focus sessions, eye strain, daily recap, hydration) | **Skipped.** Not decided; ask again before building. |
| 4 | Screen awareness | **Reactions + help on ask:** he knows the active app (game, code, video) and reacts in character; reads the screen with the local model only when asked ("what's this?", "help me here"). |
| 5 | More than one person in view | **All four, as options:** main-user lock (closest and centered person only; default, my call), opt-in local face recognition you set up, guest mode (pauses gestures, goes quiet when a second person appears), or anyone can use gestures. |
| 6 | Desktop life | **Sits and climbs on windows** (stands on the active window, rides it when dragged, falls when it closes) and **multi-monitor roaming** (walks across all screens, follows you to the one you use). |
| 7 | Memory of you | **Routines + moments:** learns your routine (start time, breaks, music by time of day) and remembers moments ("you beat my RPS record yesterday"); everything viewable and deletable, local only. |
| 8 | More characters | **CRT Bot only.** No new characters; polish him. |
| 9 | Phone | **All four:** CRT Bot on the phone (widget and app, same moods, hands off between PC and phone), phone camera games, phone as a wireless second camera for the PC, remote check-in (see what he's up to, alerts, poke him, last time at the desk). |
| 10 | Lessons | **Both:** on-screen guided help (he walks to the button, points, narrates; the camera checks you followed) and wiki-based lessons with spoken quizzes answered by voice, thumbs or finger count, with progress tracking. |

## Camera: hands-free mouse and more than one person (as built)

Rows 2 and 5. All local; every new file is lazy (the Camera page chunk or loaded by the vision loop). Start-up stays
at 1482 / 1500 KB.

### Hands-free mouse

- **Modes:** finger mouse (index fingertip moves; pinch and let go = click; pinch held 350 ms = drag until you let
  go; thumb + middle pinch = right-click; index + middle up together and moving = scroll) and head mouse (the nose
  tip from the face mesh moves; the click trigger is a setting: long blink (default, 450-1200 ms; 1.2-2.5 s =
  right-click), blink, mouth open, or dwell (hold still 1.2 s)). The cursor holds still while a click starts, and
  while pinched it steers from the pinch's middle plus the fingertip's offset, so it doesn't drop toward the thumb.
- **Never by surprise** (`src/lib/camera/mouse/safety.ts`): it turns on only from an explicit source (the hold
  gesture, voice, a button, or any gesture given the new "Mouse mode on / off" action in the gesture manager), never
  while the camera is forced off, while Gestures are set to Off, during a camera game, or where it isn't supported.
  The hold gesture is a setting: open palm 2 s (default), fist 2 s, or none. The palm's own quick action (pause music)
  fires on the way to 2 s, so turning mouse mode on with the palm undoes that pause (media keys toggle). It turns off
  the same ways, on Force camera off, and after N seconds (setting, default 10) without your hand (finger) or face
  (head); a 1 s watchdog also turns it off if the camera stops sending frames.
- **While it's on:** a click-through cursor ring (the companion overlay window "mouse", `public/companion-overlay.*`)
  follows the cursor and shows pinch / drag / scroll / click; every other gesture pauses through a new gate in
  `gestureRun.ts` (only "Mouse mode" actions pass); camera games ignore it (the auto-off clock pauses, any drag is let
  go). The vision loop runs at the tracking speed (auto, up to 30 checks a second) while it's on.
- **Pointer math** (`mouse/pointer.ts`): calibration box → 0..1 of the virtual desktop, speed around the middle, the
  existing One-Euro filter (smoothing setting → cutoff 4 Hz to 0.3 Hz), a dead zone, and an acceleration curve (a short
  step goes part of the way, a long step all the way, never below 15 % so it always arrives).
- **Calibration** (`mouse/calib.ts`, Settings → Hands-free mouse → Calibrate): point at or look at the 4 outer corners
  of all screens, each caught after holding still 1 s; the next corner waits until you move away. Kept per mode in
  `device.camera.mouse.calFinger` / `calHead` (this PC only). Without it, a sensible default box is used.
- **Rust** (`src-tauri/src/camera/mouse.rs`): `mouse_info`, `mouse_arm`, `mouse_move` (0..1 of the virtual desktop →
  pixel → SendInput absolute 0..65535 with MOUSEEVENTF_VIRTUALDESK, so every screen is reachable; at most one move per
  16 ms), `mouse_button`, `mouse_scroll`, `mouse_ring`. Nothing moves until armed; disarming lets go of a held button.
  Uses the `windows-sys` features already in the tree (no new dependency). macOS and Linux build and answer "isn't
  supported on this OS yet"; the Camera page disables the buttons there.
- **UI:** Camera → Gestures → "Hands-free mouse" panel (on / off buttons, how each mode works, hold progress,
  auto-off countdown, link to settings); Camera → Settings → "Hands-free mouse" sub-tab (mode, gesture, auto-off,
  speed, smoothing, acceleration, dead zone, scroll speed, head click trigger, calibrate / reset corners).
- **Voice:** "mouse mode on / off", "turn on / off mouse mode", "start / stop the hands free mouse", "finger mouse",
  "head mouse".

### More than one person

- **Setting** `camera.people.mode` (Settings → Privacy & cloud → More than one person): only me / main user lock
  (default), people I set up (face recognition), guest mode, anyone (the old behavior).
- **Main user lock** (`people/mainUser.ts`): the main face scores size × a centered bonus; the lock follows the same
  face between pictures and switches only when another face scores 1.3× higher for 1 s. Hands belong to the face
  nearest side to side (in face widths); without faces, the biggest centered hand (and the other hand if about as
  big). Outside games only the main user's hands reach gestures, signs, finger counts and the mouse. The face detector
  runs for this even with "Sees you" off (no greeting, no looking).
- **Guest mode:** 2+ people (sure, not tiny faces) for 2 s = guest; under 2 for 8 s = gone. Gestures and the mouse's
  hold gesture pause (gate); CRT Bot goes polite (own lines short and bubble-only, comments at most "rarely", greets
  with a wave only) or quiet (no own lines, no comments), a setting. Both windows get it (`companion/talk.ts`
  `setGuestTalk`; the companion window hears the "guest" order).
- **Face recognition (opt-in):** a step-by-step dialog (what's kept, a name, 15 pictures over 5 angles, then an honest
  result). Model choice: MediaPipe's **Image Embedder (MobileNet V3 large, 10.9 MB, Apache 2.0)** from the same official
  bucket and the same download path as the other camera models (`models.rs`, size + SHA-256 checked), run on a crop
  of the face box with `regionOfInterest`. It fits the stack as-is (`@mediapipe/tasks-vision` already ships
  `ImageEmbedder`; no ONNX runtime is in the app, and adding one for a dedicated face-ID model would add a new runtime
  and a much bigger chunk). It is a general picture model, not a trained face-ID network, so the UI says so: it shows
  each person's same-person score (mean likeness between their own pictures), the match bar (10th percentile minus
  0.02, moved by Easy / Normal / Strict) and how many of their pictures pass it; with two or more people it also shows
  how often setup pictures pick the right person, and says this can't be measured with one. A "Test now" button
  reports the live match. Only embeddings are stored, in this PC's local storage (`omnex.camera.faceIds`, never
  synced, never sent); no pictures. "Delete all face data" removes everything; removing the last person falls back
  to main user lock. With it on, gestures and mouse mode only work while the main face matched in the last 4 s
  (checked about once a second), and greetings go only to people it knows, by name if "Greet people by name" is on.
- **Privacy text** updated: "No face recognition unless you set it up" (Privacy & cloud, Face & body, the face
  detector's model description); code comments say the same.
- **Voice:** "guest mode on / off", "we have company", "only me", "anyone can use gestures", "only people I know"
  (refused with a pointer to Settings until someone is set up).

### Tests

`tests/ui/cameraMouse.test.mjs` (settings, mapping, smoothing, dead zone, acceleration, pinch and blink / mouth /
dwell state machines, safety rules, the 2 s hold, undoing the palm's pause, corner capture, gates, voice phrases),
`tests/ui/cameraPeople.test.mjs` (setting, main-user selection and its steadiness, whose hands count, guest trigger,
face math, guest manners), `tests/ui/cameraMouseScreen.test.mjs` (the panel, the settings sub-tab, the people panel and
the setup dialog's first steps). Rust: `camera::mouse` tests (virtual desktop union, normalized → pixel, pixel →
SendInput absolute with round trip, wheel units, 60 Hz limiter, refused until armed) and the model list.

### Not tested on real hardware yet

The real cursor (SendInput) and the ring window following it; pinch / blink thresholds with a real webcam and real
hands; the face matcher's actual accuracy on real faces (expected to be modest: a general embedder); multi-monitor
reach with mixed DPI screens.

## Companion: desktop life and screen awareness (as built)

Rows 4 and 6. All local; all new code lives in the companion window's lazy chunk or loads on first use.

**Settings** (`src/lib/companion/settings.ts`, Companion page card "Desktop and screen", `p2/P2Desktop.tsx`, lazy):
Climb on windows `climbOn` off / active window only (default) / any window; Screens `screens` follow me (default) /
all screens / this screen only (the old "jump" mode loads as follow me); Screen awareness `screenAware` off / app
reactions only / reactions + help on ask (default); `screenScope` window in front (default) / whole screen; `appMap`
(your "program = kind" list, before the built-in one) and `appNever` (never react to). Tunables: new file
`tune/desktop.ts` (Desk and windows: climb timer, perch poll ~10 Hz, ride time, fall speed/gravity, hop limits,
follow-idle, all-screens visit timer; new group "Screen awareness": dwell, gaps, per-kind gap, video nap, lines).

**Sits and climbs on windows** (`src/companion/perch.ts`, pure `src/lib/companion/perchMath.ts`). Rust
`companion_desk_wins` (EnumWindows front first, DWM visible frame, skips Omnex's own process, minimized, cloaked,
tool/owned, untitled and full-screen windows) feeds the climb plan; `companion_win_rect(id)` is read every frame
while he stands on a window, so a drag carries him with no easing (no lag, no jitter). He walks to the window's
side, climbs with the new `climb` animation (CRT Bot #113, a 1.6 s loop replayed while climbing; no sideways
wobble), steps on the title bar and rides it. Closed, minimized, too narrow, maximized off the top, or covered at his
feet: he falls (thrown pose, capped speed, dead stop, the landing animation only after a real drop) onto the highest
allowed window top below, else the taskbar. Windows whose side doesn't reach the floor: he walks under the title bar
and pops up (poof). After `desk.rideMs` he steps off the nearer side. Never starts while a full-screen app is in front;
a full-screen app arriving makes him get off. Pushing small windows now happens while riding. "Climb that window" by
voice works even with the setting off.

**Several screens** (`src/lib/companion/screens.ts`, `desk.ts`). Rust `companion_screens` gives each screen's work
area (floor) and whole rectangle (touching test). Touching and level floors: walk across; touching with a step up to
`desk.hopMaxPx`: one smooth hop; a gap, a screen above/below or a big step: pop over with the poof. Follow me: the
mouse's screen, or the active window's screen once the mouse has rested `desk.followIdleMs`, after `desk.followMs`.
All screens: visits another screen (mostly a touching one) every `desk.allEverySecs` + random.

**Screen awareness** (`src/companion/aware.ts`, pure `appReact.ts`, `appKinds.ts`). Rust `companion_sense` now
reports Omnex itself as "omnex". Kinds: game, code editor, video, browser, music, chat (new), Omnex (office/other: no
reaction). One reaction per arrival after `aware.dwellSecs`, a global gap (More halves it, Silent doubles it), a long
per-kind gap, nothing in focus/game mode, asleep, quiet hours or while voice is busy, nothing for never-list apps.
Lines go to the bubble and are spoken only at Normal/More (existing `speak` path). Games: cheer, then the brain keeps
him quiet (`brain.ts`: game → watch, quiet). Videos: he sits to watch and dozes off after `aware.videoSleepMins` with
no input for 2 minutes, waking when the video goes or you're back.

**Help on ask** (`desktopOps.ts`, pure `screenHelp.ts`, Rust `companion/screen_look.rs`). "Explain this error",
"help me here", "what am I looking at?" (companion on), and a bare "what's this?" (screen while the camera is off,
the camera while it's on: `screenFlags`). Rust refuses unless `companion.screenAware` is "help", captures the
monitor of the window in front, crops to the window (or keeps the whole screen), shrinks to 1600 px wide, PNG in
memory only, and calls `senses_look` (local model only; never saved, never uploaded; no cloud fallback by design).
The companion window shows a blue "Reading screen" eye (`ScreenEye.tsx`) and looks through binoculars meanwhile. The
answer is the voice reply, so it shows in the bubble and is spoken per the talk slider. Voice: also "follow me
between screens", "roam all my screens", "stay on this screen", "climb on any window", "only climb on my window",
"stop climbing on windows", "stop watching my screen", "only react to my apps", "you can watch my screen".

Tests: `tests/ui/companionDesktop.test.mjs` (surfaces, riding, falls, monitors, follow me, kinds, rate limits,
privacy, phrases), `tests/ui/companionDesktopScreen.test.mjs` (the card); Rust tests in `surfaces.rs`,
`screen_look.rs` and `mod.rs`. Not tried on real hardware yet: dragging a window with him on it, multi-monitor
hops, DPI-mixed monitors (all logical px use the companion window's scale, as before), and the vision answer quality.
