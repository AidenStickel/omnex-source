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
