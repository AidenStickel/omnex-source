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
