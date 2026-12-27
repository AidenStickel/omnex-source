# Gestures hub on the Camera page (owner's 12 answers, 2026-12-27)

The Part 6 gesture manager (Camera → Gestures tab: Active / Disabled lists, on/off, action, sensitivity, delete and
Restore defaults, search, Try-it) stays. The hub builds on its data (`camera.gestures`) and code.

## Owner decisions

1. Missing today: a "what can I do" guide, a practice area, and gestures that are easy to find.
2. Location: a big Gestures section on the Camera page's first tab (Live), with a button into the full manager.
3. Each item: short text + what it does (name, how to do it, current actions).
4. Covers every camera control: hand gestures (and taught ones), air drawings (check, X, circle, arrow), body and
   face (nods, smiles, winks, arms up, lean, clap…), hands-free mouse (finger mouse, head mouse).
5. Grouped by activity: Music, Windows & PC, Companion & Argus, Lessons & quizzes, Games, Mouse. A gesture can be in
   several groups.
6. Practice: free practice (each gesture lights up live with a confidence %) and a guided drill (pick a gesture, do
   it 5 times, score per try, tips like closer / slower / more light) until reliable.
7. Full editing in the guide (on/off, actions, sensitivity), on the same data as the manager.
8. A reliability badge per gesture from practice and real use (recognized vs. missed or undone), suggesting practice
   or Calibrate for weak ones.
9. Multi-action gestures: each gesture holds a list of actions; tick one or more. The old single action migrates.
10. Context: actions switch by what's happening (music, lesson, slideshow, game, plain desktop), and the owner can
    override per gesture and context. A small, testable context resolver.
11. Change any time: by voice, in the Camera page guide, and from a quick menu (companion button and a hotkey).
12. Named profiles (Music, Gaming, Lessons, Presenting, plus your own) that switch the whole set; voice and the
    quick menu switch them.

## As built (branch `worktree-agent-aa0197b6374a9bdf8`)

**Data (pure, `src/lib/camera/gestureCfg.ts`).** An item may carry `acts: Slot[]`, each `{ a, on, when? }`
(`a` = "" for the default with its context rules, a built-in action, `say:<voice command>` or `key:<keys>`;
`when` = contexts `music | lesson | present | game | desktop`, none = any time). A list that is one ticked any-time
action is stored as the old `action` field, so untouched settings read and save exactly as before. A real list
also stores its main action (first ticked any-time action) for older Omnex versions. The manager's action
dropdown (`setAction`) makes its pick the one ticked any-time action and keeps the rest of the list unticked. New
built-in actions: next / previous slide, next / previous lesson step, switch window, show desktop, minimize,
maximize, volume up / down, mute; plus `key:` (same key names as the PC's press-keys action; Win+R / Win+X refused).

**Which actions run (`gestureRun.ts`, `hub/acts.ts pickSlots`).** In context C: the ticked actions tied to C, else
the ticked any-time ones; "" becomes the default meaning; "none" means nothing. The question rules stay (while
Omnex asks, thumbs / OK / check / X / fingers answer, as long as the main action is the default). Defaults now
switch by context too: swipes and points (and the air arrow) are next / previous slide while presenting and next /
previous lesson step in a lesson; a tour still wins. `routeAll` runs every action (Try-it reports them all).

**Context resolver (`hub/context.ts`, runtime `hub/ctxNow.ts`).** Owner lock > companion game > the active
profile's context (Gaming = game, Lessons = lesson, Presenting = present) > slideshow > lesson or quiz > music
playing > desktop. A slideshow is not detected on its own yet (no window-title access without Rust): the Presenting
profile or the lock says so. Music comes from the PC's now-playing (cached 3 s, only asked when it can matter).
The lock is the hub's "Right now" picker.

**Face gestures.** The face shortcuts' expressions are hub gestures (`expr:nod`, `expr:smile`…). Off turns the
shortcut off; a list replaces it ("" = the old face shortcut). They now go through the gesture runner, so Try-it
reports them and mouse mode / guest mode pause them like every gesture. The manager's lists don't show them (the
Face tab keeps its shortcut setting).

**Profiles (`hub/profiles.ts`, setting `camera.gestureProfiles`).** The active set is always `camera.gestures`;
switching saves it under the active profile and loads the target (a built-in never used starts from its preset).
Built-ins: My gestures, Music, Gaming (only wave and open palm), Lessons, Presenting. Save as, delete (own ones),
reset (built-ins).

**Reliability (`hub/reliability.ts`, `hub/recorder.ts`, localStorage `omnex.camera.gestureStats`, this PC
only).** Real use: a gesture that ran counts as a success unless the next gesture undoes it within 4 s (next / previous
song, like / dislike, yes / no, slides, lesson steps, volume, a toggle pressed again); then it counts as an undo.
Drill tries count as practice passes / misses. Score = (hits + 1) / (hits + misses + 2), undo weighs 1.5. Badge: New
(< 3 results), Reliable (≥ 85%), OK (≥ 60%), Needs work. Weak gestures get "Practice it" and the matching
calibration chapter (hands, angles, counts, draw, face, body, or teach again).

**Practice (`hub/drill.ts`, `HubPractice.tsx`).** Both modes run in Try-it mode (nothing runs) with the loop's
"try" and "practice" wants (practice counts as the page, so face and body tracking run when allowed). Free practice
lights each gesture with a confidence (draw score, sign / count reading; hand gestures and moves use the hand
reading as an estimate). The drill gives 7 s per try; the right gesture passes (a low score adds "hold it
steadier"), another gesture or a timeout misses with a tip from the live view (no hand / face, light, distance,
speed). Reliable = 4 of 5; "Go again" repeats.

**Guide (`hub/guide.ts`, `HubGuide.tsx`, `HubRow.tsx`, `ActList.tsx`).** Groups from what each gesture's ticked
actions do, what its default covers, its context ties, and the camera games. Each row: name, how to do it, what it
does now, badge, on/off, Edit (full action list with ticks, "only in" contexts, suggested actions unticked, add any
action / voice command / keys; sensitivity; Practice it; Calibrate). Mouse group: Finger mouse and Head mouse with
Start. The manager's Edit shows the same action list.

**Quick menu (`hub/quick.ts`, `QuickMenu.tsx`).** A popup in the main window: profile picker, "Now: …", search,
activity filter, each gesture's on switch and compact action ticks. Opens with Ctrl+Alt+G (main window), the
companion's new radial "Gestures" button (brings the main window up), the hub's button, or by voice. For a hotkey
that works in every app, give the voice command "open the gesture menu" a shortcut in Settings → Voice control.

**Voice (`src/lib/voice/gestureCommands.ts`, parser `hub/voiceParse.ts`, work `hub/voiceRun.ts` + `voiceApply.ts`).**
Strict: phrases only answer when they name a gesture. Examples: "make thumbs up pause the music", "also make thumbs
up confirm", "add next song to the peace sign", "make swipe right go to the next slide when presenting", "make the
check press control s", "make wave say open music", "thumbs down should skip the song", "turn off the peace sign",
"turn on wave", "turn off swipe for windows" (unticks window / slide actions; a default that does slides only while
presenting is turned off just there), "turn off swipe during music", "stop thumbs up from liking songs", "switch
gestures to gaming", "use the presenting gestures", "gesture profile music", "save my gestures as movie night",
"open the gesture menu", "quick gestures", "practice thumbs up", "let's practice my gestures", "what does wave do".

**Tests.** `tests/ui/gestureHub.test.mjs` (migration, lists, context, profiles, reliability, drill, guide, voice
changes), `gestureHubVoice.test.mjs` (phrases and strictness), `gestureHubScreen.test.mjs` (Camera home hub and the
quick menu on the real screen).

**Not verified:** anything with a real webcam (confidences, drill timing and tips, face gestures through the
runner), the PC actions (slides with PowerPoint in front, Alt+Tab, volume) and the companion radial button in the
companion window.

## Docs to update

- Camera guide / How-To: the Gestures hub on Live, practice, profiles, quick menu (Ctrl+Alt+G), voice phrases.
- Companion guide: the radial menu's new Gestures button.
- Voice commands list (generated from the catalog: no manual change needed).
