# Voice extras: analytics, panel buttons, live view, history, brain view, health, data, benchmarks

Date: 2026-12-25 · Branch: `overhaul` · Owner's 20 answers: memory `omnex-decisions-voice-extras` ("build all at once").
Builds on the meaning ladder (`2026-12-25-voice-meaning-ladder-design.md`, merged at ae18321 and later).

## Why

The owner wants the voice system to have every useful button and number: to see how it is doing, fix it from anywhere, check its health, and compare models with their own history.

## Goals (all in one update)

1. **Analytics sheet** — a new tile on the Voice page (Launcher look, lazy). Ranges: today (by hour), 7 days, 30 days (by day), all time (by week). Shows:
   - understood first try %, with a chart;
   - speed per step (hearing, understanding, acting, speaking): median and slowest;
   - top commands and most-failed commands;
   - where answers came from (built-in, synonym, learned, context, meaning-match, small model, home AI, asked);
   - **goals with progress bars**, editable (defaults: 95% understood first try; built-ins under 0.4 s; home AI under 2 s).
2. **Practice controls** (TeachCard): Quick practice (about 10 commands, ~2 min) / Full practice (all); **Schedule a practice** (time of day, off by default; still "only when I say" until the owner turns the schedule on); **Review before keeping** (a list of new wordings with checkboxes; only ticked ones are kept; a setting, default on for Full practice).
3. **Panel buttons** (the voice pop-up): Repeat last command; Teach this (box: what the last phrase should have done); Mute replies for 1 hour; **push-to-talk** (hold the mic button to talk, release to send).
4. **Live view** in the panel while talking: mic level meter, live words, the ladder step that answered, and sureness %.
5. **History browser** (a section of the Analytics sheet or its own sheet, builder's call): search and filter by words, date, worked/failed and ladder step; replay audio when "Keep recordings" is on; "Fix it" on any past command (teach what it should have done).
6. **Brain view** (in the Memory sheet): how many meanings, held-out accuracy, last retrain; type a phrase → top 5 closest meanings with scores; a confusion list (commands it mixes up most).
7. **Health**: service lights with Start buttons (LM Studio, meaning model, Parakeet, whisper.cpp, Orpheus/clone API); one **Fix-it** button that starts whatever is down; warnings in the panel ("The meaning model is off, so understanding is limited"); a **startup self-check** (mic, hearing, speaking) with a quiet result note.
8. **Data**: export the brain to a file, import one, and storage use (brain, meaning index, small model, recordings).
9. **Weekly recap** goes to the Inbox as a note (only there).
10. **Quiet hours**: set times with no spoken replies (text only).
11. **Benchmarks**: hearing (replays saved recordings, or Windows-voice clips of past commands when there are none, through each installed hearing model: accuracy and speed); thinking (past unknown phrases through each local AI); voice (time each speaking voice on the same sentences); **recommend the winner** (a note when another model is clearly better; switching still goes through the model-slot test).
12. **Tips**: after a command, sometimes "You could also say …" (a shorter known wording), at most once per command per day.

## Non-goals (owner skipped these)

One-area practice, CSV export, commands-list tools (usage counts, test buttons, pins, bulk edit), brain version history, reset learning, spoken or PDF or phone recaps, game/focus/presentation modes, privacy page, keyboard shortcuts, phone versions.

## Anti-goals

- Slowing start-up: only ~14 KB is left in the 1,500 KB start-up budget, so every new sheet and chart loads lazily; the panel additions must be tiny.
- Background work the owner didn't start: benchmarks, practice and the self-check run only when asked or scheduled by the owner (the self-check at start-up is the one exception the owner chose).
- Charts that misread: follow the dataviz rules (one axis, thin marks, labels, a table view).

## Constraints

Same as the ladder: AUTO.md; `overhaul`; tests first; build, UI tests, cargo test, clippy pass; controller.ts under its cap (one-line hooks); no file over ~8,000 tokens; new Tauri commands in `handlers.rs`; plain English; `askYes` not `window.confirm`. The data for analytics comes from what the brain already logs (`logRun`, outcomes, timings, the ladder's `via`); add fields where missing (rung, sureness, per-step ms) rather than a second log.

## Approach

One approach fits: extend the existing Voice page (Launcher sheets), the voice panel and the v3 modules, lazily loaded. Alternatives (a separate analytics page, or the Usage & Stats page) were offered and the owner picked the Voice page sheet.

## Left to the builder

Chart library use (the app's existing chart pattern, or plain SVG), exact layout, history storage limits, benchmark sentence sets, how the schedule fires (the existing scheduler/timers), tip wording rules.
