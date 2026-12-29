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

## As built: Companion: memory of you and lessons (rows 7 and 10)

**Memory of you (row 7).** All deterministic, no AI, no tokens.
- *Where it lives.* `localStorage` key `omnex.companion.memory` in the main window: this PC only, like the game
  scores and the mood log. The setting "Sync my memory" (`companion.memSync`, off by default) also writes a copy to
  the synced setting `companion.memoryCopy` every 10 minutes. Other PCs merge that copy in at start
  (`store.ts mergeMem`); "Forget everything" records a wipe time, so an older copy can't bring deleted moments back.
- *Routine* (`memory/routine.ts`). The learner (`memory/learn.ts`, started with the companion's voice bridge) checks
  once a minute whether you're at the PC: keyboard and mouse via `companion_sense` idle seconds, plus the camera's
  arrive / leave sent from `camera/loop.ts`. It also notes now-playing songs, full-screen PC games of 5+ minutes,
  camera games and focus-mode minutes. Day logs are kept 8 weeks. The stats cover the last 28 earlier days (today
  never sets its own "usual"):
  - Usual start: the median, by weekday when 3+ of that weekday are known, plus its spread.
  - Break hours: hours with breaks on 40%+ of days. A break is 5 minutes to 3 hours away.
  - Music by time of day: a style named in the title (lo-fi, jazz…), else the artist. It needs 3+ plays on 2+ days.
  - Game days: played on half or more of those weekdays.
  - Focus hours: 20+ focus minutes on half or more of the days.
  - Active minutes per hour, for the chart.
- *What it changes.* The camera greeting (`camera/actions.ts greet`) and a new keyboard-and-mouse greeting add:
  - "You're early today!" (45+ minutes early) or "Later start than usual" (60+ minutes late, or 2× the spread).
    This comes only on the day's first sit-down.
  - "Want your usual lo-fi?" when nothing is playing. It's offered once per day per time of day. Yes runs
    "play lo-fi".
  - Else maybe a moment.
  
  At a usual break hour, after 45+ minutes at the PC, he offers a stretch; yes starts the stretch lesson. At your
  usual focus hours he stays quiet (setting). Settings: `memLearn` (Pause learning), `memGreet`, `memSuggest`,
  `memFocusQuiet`.
- *Moments* (`memory/moments.ts`). These arrive as signals on a tiny bus (`companion/memBus.ts`):
  - From games: a first game, a first win, a new record, 3/5/10-win streaks and trophies.
  - From the day log: 3/7/14/30/60/100-day streaks.
  - Songs you liked: camera thumbs, and "rate this song" with 4+ stars.
  - Yesterday's mood, only with the camera mood log on.
  - Finished lessons.
  - "Remember that I …".

  Ranking is weight × recency (10-day decay) ÷ (1 + 2 × mentions). He brings one up 1 a day on "rarely" (default)
  or 3 a day on "sometimes", plus 1 at talk level More. The gap between mentions is 3 h or 1 h. A moment comes up
  only after it's 2+ hours old and before it's 45 days old, and never again within 3 days. Lines go out loud only
  when the talk slider says his own remarks are spoken (`chatterAloud`). He keeps quiet during quiet hours or mute,
  focus / game / night modes, full screen, games, tours, lessons, while voice is busy, and at learned focus times.
- *Omnex's shared memory.* "Remember that …" still saves to Omnex's shared memory (`workspaces.memorySave`), so
  every AI knows it, and it also becomes a "told" moment that points to that memory id. Deleting the moment (the ✕,
  "forget that") also deletes the shared memory. Routines and the other moments stay separate on purpose:
  - They are high-volume behavioral data, not facts.
  - The shared memory can feed cloud AI brain packs.
  - The owner asked for this to stay local only.
  
  "What do you remember about me?" now reads both.
- *Voice:* "what do you remember about me?", "forget that" (the moment he just said, within 2 minutes, else the
  last thing you told him), "forget everything" (asks yes / no; the shared memory is kept), "stop / start learning
  my routine", and "what's my usual start time / break / music / game day / focus time".
- *UI.* The "Memory of you" card on the Companion page shows a small 24-hour chart with the usual start marked, the
  moment count, Learn my routine and Brings up memories. The full view (the card's drawer and the Memory tab adds:
  - your routine in words and the greeting, offer and focus switches;
  - every moment with ✕;
  - Pause / Resume learning, Sync, Export (JSON) and Delete all.

**Lessons (row 10).**
- *a. Guided help.* Lessons are JSON data (`lessons/guided.json`), checked by `validateGuided`. Each step has:
  - `say`;
  - `page` and an optional Camera `tab`;
  - `target` (a CSS selector, plus optional `text`);
  - `wait`: `next`, `click`, `see`, `setting`, `cam` (camera ids such as `gesture:thumbsUp` or `pose:armsUp`),
    `signal` (`game:start` / `game:stop`) or `time`;
  - an optional `hint`, said once after 25 s stuck.
  
  The runner (`lessons/run.ts`) opens the page, puts a pulsing ring on the element (no dimming, so the page stays
  usable) and sends CRT Bot to point at it. It reuses the What's New tour's code, now shared in `companion/spot.ts`,
  and `tourRun.ts` uses it too. He says each step out loud and in his bubble ("Show lesson captions"). Camera steps
  turn the camera loop on for the step: a new `lesson` want in `camera/loop.ts` counts as using the camera, and adds
  pose when needed. When the camera is force-off, "next" moves on. "Next" always moves on, so no step traps you.
  
  Shipped lessons: Tour the Companion page, Set up the camera and calibrate, Use hand gestures for music, Teach a new
  gesture, Play a camera game, Change how much he talks, plus Take a stretch break (checked by the camera). "Show me
  how to …" picks the best-fitting lesson by its words; with no fit, it makes a wiki lesson. Pointing at things
  outside Omnex (Windows) was not built (optional).
- *b. Wiki lessons* (`lessons/wiki.ts`, `quiz.ts`). Omnex's search (`search_everything`, kind `library`, the N187
  .zim passages) finds the article, and `library_article` reads it. No new Rust was needed. The home AI on this PC
  (`askHome`, local only) gets the article as data and returns JSON with 3–5 steps and 3–5 questions (true / false
  or 4 choices). That JSON is validated. If the AI is off, isn't running, or its answer fails the checks, a seeded
  rule builder makes the lesson instead: the first sentences become steps, "fill the gap" choices come from the
  article's names and numbers, and true / false questions use real sentences and changed ones. So lessons always
  work offline with no tokens.
  
  Steps move on with "next" or after 9 s. Questions are asked out loud. While a question waits, `live.quiz` makes
  `botKit.asking()` and the hand-gesture context see a question, so the gesture manager's existing context rules
  turn a thumbs up / down into "yes" / "no" and a finger count into "1"–"4". The voice rule takes those, plus
  "true", "the second one", "B" or a choice's words. Setting `lessonAnswers`: voice, thumbs and fingers, or voice
  only.
  
  Progress (`omnex.companion.lessons`, this PC) keeps each topic's lesson, quiz history and a Leitner box (1, 3, 7,
  14, 30, 60 days): 80%+ moves up a box, under 50% goes back to 1 day. "Quiz me again on X in 3 days" sets the date.
  Due topics get a once-a-day review offer (`lessonReview`). The camera's "show me how this works" now starts a wiki
  lesson on the object it names, and the AI explains as before when the wikis don't have it.
- *Voice:*
  - "show me how to …", "teach me about …", "give me a lesson on …";
  - "quiz me" (the review quiz when a topic is due; otherwise it stays the trivia game);
  - "quiz me on X" (a lesson topic; otherwise trivia), "quiz me again [on X] [in N days]";
  - "what lessons are there";
  - while a lesson runs: "next", "back", "repeat", "stop" / "stop the lesson", and quiz answers.
  
  "Teach me about this" stays the camera's, and "teach me something new" stays a fun fact.
- *UI.* The "Lessons" card starts the first three guided lessons, has a "Teach me about…" box and shows what's done
  and due. The full view (the drawer and the Lessons tab) lists every guided lesson with Start and the topics with
  best score, next review, Quiz me and ✕. It also holds the settings: camera checks steps, home AI writes lessons,
  quiz answers, review offers and lesson captions.

**Tests.**
- `tests/ui/companionMemory.test.mjs` (10): routine stats, greeting timing, the music offer, focus quiet, moment
  ranking and rarity, words, forget / delete, storage and the sync merge.
- `companionLessons.test.mjs` (6): the shipped lesson data, step progression for every wait kind, "show me how"
  matching, the AI JSON and the rule builder, answers by voice, thumbs and fingers, and spaced review.
- `companionMemVoice.test.mjs` (5): phrases, context rules, and that the camera lesson, fun facts and trivia keep
  their meaning.
- `companionMemScreen.test.mjs` (2): on the real page, the Memory tab with delete, pause and delete all; a guided
  lesson that rings the slider and waits for it; a wiki lesson from a fake wiki whose quiz is answered the thumbs and
  finger way, then scored and scheduled.

**Not tried on real hardware:** pointing on a real multi-monitor setup, real camera checks during lesson steps,
real home-AI lesson quality, and real .zim archives.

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

## Settings → Backup and the New PC guide (as built, 2026-12-27)

Owner's ask: a step-by-step guide to move the whole Omnex system (Argus included) to a new PC, plus a Settings
button that does what the guide says. Answers: external drive; by hand for now, but a Backup button that opens a
native folder picker; everything, exactly.

- **UI:** a new Settings group "Backup" with `src/components/backup/BackupCard.tsx`, lazy-loaded (SettingsPage is
  itself lazy, so start-up JS is unchanged). Ten checkboxes with live sizes, a total, "Never included", Back up now
  (native picker) → size line with free space (refuses when it won't fit or when the target lies inside a copied
  folder) → progress bar + text bar + ETA + Cancel → result with skipped files and Open backup folder.
- **Plan (pure, tested):** `src/lib/backup/plan.ts` (items, jobs per item, exclusions, fits, folder name, ETA) and
  `src/lib/backup/manifest.ts` (manifest.json, RESTORE.md). Tests: `tests/ui/backupPlan.test.mjs`.
- **Rust:** `src-tauri/src/fullbackup/` — `mod.rs` (roots, measure, free space, picker via tauri-plugin-dialog,
  docker check, start/cancel/write/open), `copy.rs` (walk, exclusions, a hard secret list, `VACUUM INTO` for every
  SQLite file with its -wal/-shm folded in, never overwrite, checksums.sha256 for files up to 1 MB), `extra.rs`
  (`docker exec supabase-db pg_dumpall` and the git bundle / uncommitted patch / untracked files, remote passwords
  stripped). Copy-only: no source file is ever deleted or moved.
- **Defaults:** Omnex data, voice lab + tools + speech models, G:\Apps, wallpaper + shortcuts, Omnex Stuff, Claude
  Code memory on; Ollama and LM Studio models, source code and the sync server dump off.
- **Guide:** `docs/migration-guide/` → `docs/Omnex_Backup_and_New_PC_Guide.pdf`.
- **Not tried for real:** no backup of the owner's real data was run; no restore onto a real new PC; the docker dump
  path was not run during testing (same command as selfhost/backup.sh).

### Understand any wording + understanding test set (as built, 2026-12-27)
- **What:** sentences no fixed phrase matches go to the quick local model (qwen3:1.7b): a plain-command rewrite that must run through the normal matcher and share a word with what was said, or, for indirect wordings, a strict-JSON pick from the 16 closest intents that must agree with the rewrite. Checked against the catalogs before anything runs; two uses make a wording a learned phrasing.
- **Where:** `src/lib/voice/intent/` (lazy), `src/lib/convo/intentHook.ts` (called from `runtime.ts` take()), Rust `argus_intent` (`src-tauri/src/argus_talk/intent.rs`). Settings `argus.understand` (on) and `argus.understandSmart` (off: 10-30 s per escalation measured here) in the Conversation card.
- **Score:** `tests/fixtures/understanding.json` (256 phrases), `scripts/understanding-score.mjs`, `docs/understanding-score.json`: 68.8% rules only, 80.5% with the model. Full design and numbers: `docs/superpowers/specs/2026-12-27-understanding.md`.

### Smart gloves (as built, 2026-12-27)
- **What:** DIY ESP32 gloves send finger curl over UDP 9876 (JSON, ≤ 512 bytes); the camera keeps the hand's position. Pairing gates everything; localhost unless "Gloves over Wi-Fi". Calibration (open, fist, pinch ×4, spread), hysteresis, glove-or-camera arbitration (fresh < 150 ms), buzz on click / grab / drop.
- **Where:** Rust `src-tauri/src/gloves/`; window `src/lib/gloves/` (public interface `hands.ts`: `handState`, `buzz`); camera hooks in `gestures.ts`, `mouse/clicks.ts`, `mouse/control.ts` through `gloves/hook.ts`; Settings → Gloves; voice "calibrate my gloves"; simulator `scripts/glove-sim.mjs`; firmware and guide under `docs/gloves*`. Full design: `docs/superpowers/specs/2026-12-27-gloves.md`.

## Spotify for Argus (as built, 2026-12-27)

Full Spotify support for Argus is in its own spec: `docs/superpowers/specs/2026-12-27-spotify.md` (official PKCE
sign-in, playback on this PC only, library with ask-first removes, HUD panel, popup card, Spotify card, beat-reactive
rings, ducking, camera / hands / glove controls, DJ lines, the listening log and exact-track lyrics).

## P2-B Pill Tabs: Argus and Camera hubs (as built, 2026-12-28)

The Argus and Camera hubs now match Clean Slate A (`docs/overhaul-looks/preview/r2-cs-a.js`, `finalist.html?v=CS-A&h=argus|camera`) with the real components; the pill shell and its title row are in `2026-12-27-pill-tabs-app.md`.

- **Argus → Stage** (`CompanionPage`, `p2/StageTop.tsx`): the Live stage panel (hologram or CRT Bot, state chips, size, ask line; "Use CRT Bot" / "Use Argus" switches the character) with the protocols as big pills under it (`argus/ProtoPills.tsx`: a press runs it; "New by voice" opens Control's editor). Side column: "Calling it" (wake word, push-to-talk, always listen), "How Argus acts" (`TalkActs`: personality and how often it speaks up; CRT Bot: its personality and how much it talks), then "HUD panels" (Argus) or "Speech bubble" (CRT Bot) in Simple and "Tune everything" in Advanced. Every other card follows under "More settings", with Right now first; nothing shown on top repeats there.
- **Title row** (`companion/TitleSlot.tsx`, like `HubActions` but it tells the page where its buttons went): Argus shows Companion on, Reset and "Talk to …" (listens for one command); Advanced adds What's new and Test it. Voice: Calibrate. Voice Studio: the engine switch. The pages' own titles show only outside Clean Slate.
- **Camera** (`CameraPage`): its section tabs are pill tabs on the title row (Settings is the hub's gear; its tab shows while open), then Teach a new gesture and Force camera off (an icon in Simple; Advanced adds Calibrate and the words). Left: the camera view (source, size and frame rate fold into one line), three facts (`camera/CamFacts.tsx`: profile and context, hands-free mouse, whether anything may leave this PC; each opens its setting) and Show and ask on Live. Right on Live: "What can I do?" (profile pills, group chips, one-line gesture rows with reliability, Edit and a switch; the context lock, save/reset/delete profile and the quick menu in Advanced) and "Practice" (practice, or the gesture doctor).
- **Styles**: `src/pills-arguscam.css`, loaded with these lazy pages (0 KB at start-up).
- **Tests**: `tests/ui/pillsArgusCamScreen.test.mjs`; the gesture hub, gesture doctor and companion ops screen tests follow the new layout.

## No Mock AI, no Roadmap page (as built, 2026-12-28)

- **Mock AI: test builds only.** `providers::PROVIDERS` lists the `mock` entry, `Api::Mock` and `Kind::Mock` under
  `#[cfg(test)]`, so a release build has no Mock AI in any list, default, picker or route. Rust tests keep it as a
  stand-in ("Test AI"). The mock streaming adapter, its "/error" trick and the `dev.mockError` switch are deleted.
- **Explicit rejection.** `providers::unknown_message("mock")` says "The Mock AI was removed. Pick a local model".
  Chat, one-shot calls, endpoint changes and tasks use it.
- **Graceful fallback.** In the window, `liveKey()` (smartPickKey.ts) opens any saved `mock::` key as Smart pick
  (chat panes, project default, pickers). On the app side, `providers::resolve_smart` turns `smart::local` into the
  Argus → Mind models: the quick model for one-shot calls, the smart model for chats, tasks and phone requests. A
  saved Mock AI default or phone pick becomes the local smart model.
- **Text-tool bug fixed.** `toolModel()` (smartTool.ts) resolves Smart pick to a real local model before
  `text_tool` runs. The app side resolves any Smart pick that still arrives. Tests: `tests/ui/smartTool.test.mjs`,
  `providers::tests::smart_pick_resolves_to_the_local_mind_models`.
- **Roadmap page removed** with its route, hub, place and palette entries, banner, icon, tour step, voice phrases
  and CSS. `src/lib/roadmap.ts`, `docs/roadmap.json` and the PDF builder stay. An old link to it lands on Home.
