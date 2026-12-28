# Argus popup cards (2026-12-27)

The owner asked: "I want Argus to have more popup boxes for different things, especially for the daddy's home bit."

## The owner's four answers

1. **During "wake up, daddy's home"**, all four cards:
   - **Big welcome card:** "Welcome home, sir" (the form-of-address setting), the time, the date and the weather.
   - **Now playing:** the song's title, a progress bar, the volume and a Stop button while it plays.
   - **While you were away:** what happened (downloads, reminders, messages, PC Guardian notes), each item clickable.
   - **System status:** CPU, GPU, VRAM, RAM, drives, and "All systems nominal." or the issue.
2. **Popups elsewhere**, all four:
   - **Timers and reminders:** a live countdown card, then a done card with a chime.
   - **Answers and weather:** a card with the answer to a question and weather answers.
   - **Alerts:** download finished, Guardian warnings, the camera turned on or off, low disk.
   - **"What I'm doing":** a live card of his tasks and what waits on the owner.
3. **Placement:** beside Argus, as floating HUD panels next to his rings, wherever he is on the four monitors.
4. **Behavior:** clickable (Stop, Open, Dismiss), fading after 10–30 s by kind unless the mouse is on it. Now playing
   stays while the song plays. Timers stay until done. "Clear the panels" clears them.

## As built

**Model** (`src/lib/argus/talk/cardModel.ts`, `hud.ts`). A HUD panel keeps its id, title, lines and time. It can also
carry a kind (`text`, `welcome`, `nowPlaying`, `away`, `system`, `timer`, `answer`, `alert`, `activity`) and richer
parts: a headline, a sub line, a paragraph, up to 6 clickable rows, up to 6 meters, a progress bar, a countdown end,
up to 3 buttons, a level and a status line. `cleanPanel` cleans every part and drops unknown actions and page names.
Old callers that send only a title and lines get a plain `text` card, as before.

**Times by kind:** welcome 20 s, while you were away 30 s, system 20 s, answer 20 s, alert 12 s (urgent 30 s), what
I'm doing 15 s. Now playing and a running timer stay (time 0) until taken away. The store shows at most 5 cards. With
too many, the oldest card that fades goes first; cards that stay go only when every card stays. A card under the mouse
doesn't fade, and stays 4 s more after the mouse leaves. A countdown the main window never replaced goes 60 s after
its end.

**Drawing** (`src/companion/HudPanels.tsx`, `HudCards.tsx`, `hudPanels.css`; the companion window's lazy chunk).
Near-black panels with thin cyan `#2fe6ff` lines, amber for warnings, red for urgent. The column sits on the side of
the ring with room, centered on the ring when it fits. The window grows taller when the column needs it (a small
ring). Every card but a plain text panel has a × to dismiss. Rows and Open buttons bring Omnex forward on their page
(`app_show_main`). Stop goes back to the main window over `omnex://argus-panel-action` and stops the welcome song.
The mouse hold uses the cursor the window already polls, plus mouse enter and leave.

**When each card appears** (`src/lib/argus/talk/cards.ts` builds them; `cardsRt.ts` shows them in the main window):

| Card | When |
| --- | --- |
| Welcome | "Wake up, daddy's home": with the welcome line. The weather line comes from `argus_weather` only when the owner's city is set and Omnex isn't offline. |
| Now playing | When the welcome song starts. Updated every second (progress of the part the routine plays, live volume, "lowered while I talk"). Goes when the song stops (Stop, the fade, its end). |
| While you were away | Right after the song starts. The items are fetched once as the routine starts (`ops1bMore.ts whileAwayItemsNow`): downloads, timers and reminders that rang, Guardian notes, and lines Argus held back while away. The spoken briefing after the song uses the same data. |
| System status | Right after the song starts. The Guardian's last reading (or a new `guardian_health`) through its rules: CPU, GPU, VRAM, RAM, the fullest drives, then "All systems nominal." or the first problem. Details opens the Companion page. |
| Timer / reminder | Every timer or reminder the companion hears about (`scheduleRang`): a live countdown, then a done card with a chime. "Cancel the timers" takes the countdowns away. |
| Answer | A reply from the conversation layer (`convo/chatRun.ts`), and Argus Mind's quick answers, facts, headlines and scores. |
| Weather | Weather answers (Argus Mind and the companion's "what's the weather"). |
| Alert | A download finished or failed (`omnex://download-done`), Guardian warnings and urgent lines that were said or shown (low disk opens Storage), the camera turned on or off by voice. |
| What I'm doing | "What are you doing?" (live for 15 s, with a short spoken answer), and by itself while multi-step work runs (a voice plan of 2+ steps, or an Argus Hands task), then 8 s after. Doing: plan steps, a task on screen, the song, timers, downloads, AI tasks. Waiting on you: a question, an OK, a detail, a paused task. |

During the welcome routine the four cards stay while it runs. When it ends (or is stopped) each fades in its own
time.

**Settings** (Companion page, Argus: talk, under HUD panels): one switch per group: welcome home cards, timers and
reminders, answers and weather, alerts, what I'm doing (`argus.cardsWelcome`, `argus.cardsTimers`,
`argus.cardsAnswers`, `argus.cardsAlerts`, `argus.cardsActivity`; all on). All need "HUD panels" on. "Show sample
cards" shows one of each look.

**Voice:** "what are you doing" / "what are you working on" / "show me your tasks" (only while Argus is out). "Clear
the panels" also takes "clear the popups" and "clear the cards".

**Tests:** `tests/ui/argusPopups.test.mjs` (model, fade rules, hover hold, cards that stay, builders, voice steps,
the welcome routine's card order) and `tests/ui/argusPopupsScreen.test.mjs` (HudPanels draws every kind with working
buttons; the card runtime's timers, alerts, answers, weather and group switches).

**Not checked on the real screen yet:** the cards' look on the owner's monitors, the window growing upward near the
top of a screen, the mouse hold through the click-through window, the chime volume, and whether the intent layer
sends "what are you doing?" to the Argus phrase before small talk.
