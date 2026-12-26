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
