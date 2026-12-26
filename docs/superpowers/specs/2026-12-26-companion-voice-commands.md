# Companion voice commands (owner's 20 answers, 2026-12-26)

Companion to `2026-12-25-companion-design.md`. Every command works with or without the character's name ("Vio, …"), goes through the existing voice command system and meaning ladder (synonyms for natural wording), and confirms with a **short word + matching animation by default** ("On it!"); the confirm style is a setting (short word + animation / animation only / full sentence). Modes and personality changes update the matching Companion-page setting so the page stays in sync.

## Already in Part 1 (owner approved earlier)
come here · corners · sit on this window · follow me / stay there / wander · hide / come back · go to sleep / wake up · bigger / smaller · switch to <character> · dance / wave / spin.

## Part 1b (right after Part 1 merges)
- **Fun:** tell me a joke / fun fact · how are you feeling? (answers from the brain's real mood and why) · do a trick / high five (with the cursor) · play a mini game (rock-paper-scissors, guess the number, catch).
- **Attention:** look at me / watch this · be quiet / mute for an hour (still animates) · talk louder / softer / faster / slower · stop / never mind (stops at once).
- **Timers:** remind me in / at ___ (speaks + waves) · timer it sits on (holds a countdown sign) · focus timer (pomodoro 25/5; guards quietly, cheers at breaks) · tell me when ___ finishes (downloads, jobs).
- **Modes:** focus mode (quiet, still, holds questions) · game mode (hides + mutes until the game closes) · party mode (dances to music, extra effects) · night mode (dim, soft voice, sleeps sooner).
- **Personality:** be calmer / more playful · talk less / more · call me ___ · your name is ___ (renames it and its wake word).
- **Pet care:** play fetch (throw a pixel ball with the mouse) · good job / bad (counts as like/dislike for the brain) · come say hi.
- **Chat:** let's chat (conversation mode, no wake word until "bye") · stop listening (mic off until click/key) · remember that ___ (Omnex memory) · what do you remember about me? (+ "forget that").
- **Omnex:** switch your brain (big / faster) · train yourself / improve (practice or autopilot) · how's my PC? (CPU, memory, GPU, temps, disk; sweats when hot) · downloads and updates (what's downloading, pause downloads, check for updates).
- **Media:** play music and dance · what song is this? (Windows media session, shown in a bubble) · skip / pause / volume (with a reaction) · rate this song (remembers liked songs).
- **Info:** time / date / calendar (local) · weather (internet) · news headlines (internet) · look it up (offline wikis first, then web if allowed). Internet ones say so when offline.
- **Routines:** good morning (stretch, time, weather, reminders, what's new) · good night (quiet hours on, goodnight, sleeps) · I'm back (greets, sums up what happened) · I'm leaving (waves, pauses mic, guards quietly).
- **Teach:** "when I say ___, do ___" by voice, saved as a custom command (existing custom-command store).
- **Capture:** take a screenshot (flash animation, saved) · note this / take a note (Omnex Notes) · summarize this page · copy that (last answer to clipboard).
- **Follow-up listening:** a setting, 0–30 s after each answer, no wake word needed (owner chose "setting").
- One companion on screen at a time (switch by voice).
- **What's new tour (owner request 2026-12-26):** after Omnex updates, the companion waves and asks "Want me to show you what's new?". Yes → it narrates each new item from `src/lib/changelog.ts` (newest release), opens the page and points at the feature using the existing tour highlighting (`src/lib/tour.ts` steps: page + CSS selector), then waits for "next / back / skip / later / tell me more". "What's new?" works any time; "what was new in 5.x?" for older releases. Setting: ask after update (default) / start automatically / never. Replaces the auto-open What's New tab when the companion is on (the tab still exists).
- Skipped by the owner: appearance commands (change color, glow, see-through) — not built.

## With Part 2 (lessons) and screen vision
- **Screen help:** what's this? / help me with this · point at the ___ button · read this to me · explain this error.
- **Lessons:** show me how ___ works · shorter / longer / simpler / deeper · pause / next / back / repeat · save / export / quiz me.
- **Coding:** explain this code · run the tests · what's failing? · hand it to Code (opens a Code session with the context).
