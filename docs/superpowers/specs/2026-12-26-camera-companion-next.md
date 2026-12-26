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

## Phone: companion, camera games, phone as a webcam, remote check-in (as built)

Row 9, all four parts. Local first: the games read hands on the phone, the phone camera goes only to its own PC
over the private live link, and nothing new is paid or in the cloud. PC side: every new file is lazy (the Camera page
chunk, the Companion page chunk, the companion window, or loaded when the phone is the camera source). Start-up stays
at 1482 / 1500 KB.

### CRT Bot on the phone

- **Same art, no new drawing.** `scripts/companion-phone-frames.mjs` runs the PC's own sprite engine
  (`src/lib/companion`: the CRT rig, palette and moods) in Node and writes `mobile/assets/companion/crt_frames.json`:
  106 clips at 12 fps (idle, talking, listening, thinking, sleeping, walking, typing, 40 one-shots including every
  camera-game move, and all 29 moods as an idle plus the mood's reaction), 1,857 unique 48 × 48 frames, 71 colors,
  palette-indexed and run-length coded (933 KB, 63 KB gzipped; git and the APK compress it). It also writes 39 PNG
  stills (4×) for the widget into `res/drawable-nodpi/crt_*.png`. `--check` reports when they're out of date after an
  art change. `mobile/lib/companion/sprite.dart` decodes frames into color runs and paints them with whole-number
  scaling and no smoothing, like the PC.
- **Companion screen** (`companion_screen.dart`, Home → CRT Bot, or the widget): he mirrors what he does at home
  (`clipFor`: his animation if the phone has it, otherwise his mood's idle), with his mood, what he's doing and the
  last time you were at the desk. Tap him to poke.
- **Widget** (`OmnexBotWidgetProvider.kt`, 3 × 1): his picture for the mood he's in, a line and the desk time; tap
  opens his screen. Updated by the screen and by the background check (from the synced PC status). A `tools:keep`
  rule keeps the `crt_*` drawables in shrunk release builds.
- **Hand-off.** Opening him on the phone after 2+ minutes away from the PC (camera or keyboard, whichever is later)
  sends `handoff`: on the PC he says "Going over to your phone!", walks to the nearer screen edge and is gone
  (`src/companion/phoneLink.ts`); on the phone he walks in from the side and waves, then lives there (mood idle,
  a little trick every ~11 s, taps poke him locally). He comes back to the PC when you use it again (idle ≤ 2 s,
  after a 20 s grace) or with "Send him home". Voice on the PC: "go to my phone", "come back from my phone".

### Remote check-in

- **PC routes** (`src-tauri/src/link/phone_routes.rs`, same guard as every `/v1` route: private networks only, a
  paired or same-account phone): `GET /v1/companion` (on, state, mood and strength, asleep, where, doing, mode,
  `deskAt` + `deskBy`, idle seconds, his last 10 alerts, the last poke) and `POST /v1/companion` with
  `op: poke | wave | hi | handoff | back | play`.
- **Where the data comes from** (`src-tauri/src/companion/phone.rs`, memory only): the companion window reports every
  3 s and on every change (`companion_phone_report`; stale after 15 s = "off"); the last desk time is the later of the
  camera's last sighting (the window hears the vision loop's `camera-see` events) and the PC's idle time; the status
  watcher forwards each alert (`companion_phone_alert`, deduped within a minute, 30 kept). The synced PC status gets
  only `companion: {on, emo, where, alerts (5)}` so it doesn't re-sync on every animation.
- **Pokes:** he plays the poke or wave and says a line ("Hi, Sam! I see you on your phone."). Refused when the
  companion is off (409), when "Pokes from the phone" is off, or after 6 in 30 s (429).
- **Alerts on the phone:** the screen and the background check turn new alerts into phone notifications ("CRT Bot:
  …"); the first run only remembers where it is; a PC restart (numbers from 1 again) counts as new.
- **Settings** (Companion page → new Phone card, synced `companion.*` keys, all on by default): "Goes to my phone",
  "Pokes from the phone", "Alerts on the phone". The card also shows where he is and the last poke.

### Phone camera games

- **Hand model:** Google's official `mediapipe_vision` 0.7.0 (publisher google.dev, Apache-2.0) with only the
  `hand_landmarker` task (pubspec `hooks.user_defines`). Its build hook adds Google's MediaPipe 1.4.0 vision library
  (`libmediapipe_tasks_vision.so`, SHA-256 pinned, about 19 MB for arm64; a different file from the
  `libmediapipe_tasks_vision_jni.so` that flutter_gemma brings and the build already leaves out). The model downloads
  once on first use (`ModelStore.allowDownloads`, pinned SHA-256), so the APK stays smaller; after that the games
  work offline. Considered and dropped: ML Kit (pose only, no finger joints), `hand_landmarker` (discontinued),
  adding `com.google.mediapipe:tasks-vision` next to flutter_gemma's `tasks-vision-image-generator` (the same
  classes twice, a duplicate-class build failure).
- **Camera:** the official `camera` plugin (CameraX), front camera, NV21 stream; `frames.dart nv21ToRgb` converts
  only the pictures the model takes (`VisionImage.deferred`), rotated by the sensor orientation.
- **Sign logic:** `mobile/lib/companion/signs.dart` ports the PC's one-picture rules (`gestures.ts` and `signs.ts`:
  hand size, finger out / in, thumb out, tips touch, `signOf`, `fingerCount`, `rpsOf`) and the vote (`vote.ts`).
  `scripts/phone-sign-fixtures.mjs` builds 54 hands with the PC's `synthHand` at three rolls, both hands, and records
  the PC's answers; the Dart test checks the port gives the same sign, count and throw for every one.
- **Games** (`games.dart` + `games_screen.dart`): rock paper scissors (best of five, smart brain: the PC's
  `predict` / `pickMove`, his throw shown with `rps_*`, then windance / soreloser / tiegame, trophy or victory),
  Simon says with the hand-sign orders (the PC's `nextRound` / `checkRound`, traps, three lives) and "show me N
  fingers" (ten rounds). **Linked to the PC:** "Also on my PC" sends each move (`op: play`, only the 15 camera-game
  animations in `GAME_ANIMS`), and CRT Bot on the PC plays it too.

### Phone as a second camera for the PC

- **Transport: JPEG pictures, one HTTPS POST each, over the existing live link** (`POST /v1/camera/frame`, raw body,
  2 MB route limit). Why: the link is already HTTPS with a pinned certificate and the right guard; axum here has no
  WebSocket feature and there is no WebRTC stack on either side; a POST per picture on the pooled connection
  (`LiveLink.postBytes`, no new TLS handshake per picture) gives natural back-pressure: the phone sends the next
  picture only after the PC answered the last one, at most 12 a second (`FramePacer`). The PC keeps only the newest
  picture, in memory (`src-tauri/src/camera/phone_cam.rs`).
- **Phone side** (`webcam_screen.dart`, CRT Bot → Be the PC's camera): asks `GET /v1/camera` every 2 s and streams
  only while the PC wants pictures and the screen is open; Android's own encoder makes an upright JPEG off the main
  thread (`PhoneCameraJpeg.kt`, channel `omnex/jpeg`, quality 70, 480p); the screen stays awake meanwhile.
- **PC side:** Camera page → Live preview → **Camera source: This PC's camera / Phone camera** (`device.camera.source`,
  this PC only). With the phone, `stream.ts acquire` opens `src/lib/camera/phoneCam.ts`: it asks for each new picture
  (`phone_cam_frame`, the picture number + JPEG as raw bytes, which also renews a 4 s "want" lease), draws it on a
  canvas and hands out `canvas.captureStream()`, so tracking, gestures, games, calibration, photos and recordings read
  it exactly like a webcam. Stopping the camera (or Force camera off) stops asking; the lease runs out and the phone
  is told to stop. The page shows "Phone camera connected · N pictures a second" or what to do on the phone. Voice:
  "use my phone camera", "use the PC camera".

### Calls made

- Android **minSdk 24 → 28** (Android 9): the MediaPipe vision library requires it (the hook refuses lower).
- The hand model downloads at first use instead of being bundled (about 8 MB once; APK smaller; no binary in git).
- The phone only hands off on opening his screen (not in the background) and stays there until you use the PC.
- The synced PC status carries only mood, where and alerts; the live animation needs the live link (the screen says
  so and falls back to the synced version).
- Pictures are sent unmirrored and upright (like a webcam); the PC mirrors the preview as it does for its own camera.

### Tests

PC: `tests/ui/phoneCompanion.test.mjs` (ops list, poke plans, game moves, the return rule, doing lines and the report,
frame split, polling pace and status line, Camera source setting, phone switches, voice phrases) and
`tests/ui/phoneCompanionScreen.test.mjs` (Camera source on the Camera page, the Phone card). Rust: `companion::phone`
(ops incl. game moves, poke setting + rate limit, desk time, stale / closed, alerts ring, hand-off), `camera::phone_cam`
(JPEG check, kept only while wanted, lease, frame rate), `link` (the new routes need a paired or signed-in phone; a
real HTTP round trip: JPEG answered, non-JPEG refused, oversized refused). Phone: `test/companion_test.dart` (frame
decode, every clip on the stage, loops and one-shots, the widget drawables exist, the bot view paints and ends a
one-shot, check-in parsing, clip choice, lines, synced fallback, alerts plan, hand-off rule, NV21, pacing, the
webcam line, sign parity with the PC on 54 hands, the sign vote) and `test/companion_games_test.dart` (rules and full
game flows for all three games).

### Not tried on a real phone yet

The camera plugin and the hand model on a real device (rotation, front-camera orientation, model download and
speed, GPU or CPU), the native JPEG encoder and rotation, the frame rate over Tailscale and home Wi-Fi, the widget on a
home screen (picture and tap), the hand-off walk on the PC with a real phone, and phone notifications for alerts.
