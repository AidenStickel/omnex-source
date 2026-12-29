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

## Part 1c: AI status and usage commands (owner's 10 answers, 2026-12-26)
- **Covers:** cloud plans (Claude, ChatGPT; 5-hour and weekly; every saved account), code sessions (Claude Code / Codex: what each works on, progress, time running), the home AI (LM Studio), automation and agents (queue, Improve / Build itself runs).
- **Info:** what each job is working on (task, % done, time running), usage % per plan, resets in plain time ("resets at 3:40 PM, in 2 h"), tokens today and cost/value.
- **Answer:** speaks a short summary and pops a small live card next to the companion with bars and times.
- **Detail:** a setting (short then "Want details?" / full breakdown); default short.
- **Accounts:** sums up all ("Claude: 3 accounts, best one 12% used"), details on request.
- **Alerts it raises itself:** near a limit (80 / 90 / 98%, worried face), a limit reset, a job finished / failed / needs you, an account switch.
- **Check-ins:** a setting (only on alerts — default / every hour / when I come back).
- **Visuals:** holds a progress sign with a % bar while a job runs; mood follows usage (relaxed, sweating near a limit, cheers at reset); typing/working animation while a code session or agent runs.
- **Weekly handoff:** warns at 95%; at 98% says "time for the handoff" and offers to start HANDOFF_NOW (owner's rule: at 98–99% weekly usage write HANDOFF_NOW.md so the other account can continue).
- **Local AI details:** model and mode (graphics card or processor / Voice mode), speed (tokens/s), graphics-card and RAM use with a warning when tight, what it is answering and what waits.
- Example phrases: "how's my usage?", "what's Claude doing?", "when does my limit reset?", "how are my code sessions?", "how's the home AI?", "what's running?", "how much have I spent today?".

### Part 1c, 20 more answers (2026-12-26)
- **Card:** Neon mini dashboard (bars per plan, resets, job list with %, in the character's color). How long it stays is a setting (auto-hide ~20 s with a pin button — default / until closed). Card actions: open Usage page, switch account, pause/resume jobs, open the job.
- **Job control by voice:** pause / resume, stop / cancel (asks first), retry failed, start next in the queue.
- **Switch account by voice:** yes, asks first (says which account and waits for yes).
- **Money:** dollars + plan value ("$0.42 of API today; your plans gave $6.60 of work").
- **Forecast:** yes ("at this pace you'll hit the Claude limit around 4:10 PM").
- **Best time for big jobs:** when asked ("right after the 3:40 reset").
- **Phone alerts:** owner skipped — not built.
- **"Near" thresholds:** a setting (default 80 / 90 / 98%).
- **"What did Claude finish?":** a setting (short 2–3 lines — default / detailed / off).
- **Failures:** explain in plain words + suggest a fix (Retry / Open it).
- **Quiet hours:** alerts stay silent, except 98% and "needs you" (shown, no sound).
- **Alert sounds:** a setting (soft chime per level — default / voice only).
- **"Which AI was best today?":** yes (from the router stats). **"How much did local save me?":** yes (today/week/month estimate).
- **Daily recap:** a setting (on "good night" — default / at a set time / only when asked).
- **Near a limit with a job running:** at 98% asks: switch account, pause the job, or keep going.
- **Privacy:** account nicknames only, never emails, on the card and in speech.
- **When:** build now, before Part 2.

### Also requested (2026-12-26)
- **Throw to wake:** grabbing or throwing a sleeping companion wakes it (surprised), and after it lands it stretches and starts listening again (and resumes wake-word listening if sleep had paused it).

## Part 1d: the Companion page as the prompt hub (owner's 10 answers, 2026-12-26)
- **Goal:** type (or say) anything to the companion on the Companion page; it sends the request to the AI/app the owner is using and does it there.
- **Target:** the AI the owner is using in Omnex (home AI, Claude, ChatGPT, a Code session); a picker on the box shows and changes it.
- **Where answers show:** each is a setting — chat on the Companion page, companion bubble + voice, open in that app, live preview stage acting it out (all available).
- **Actions:** a full agent (Omnex tools and voice commands: open apps, run commands, start code sessions, automations, downloads), asking first only for risky things (delete, send, buy).
- **Coding requests:** a setting — start/continue a Code session in the right project (Claude Code / Codex / home AI coding) or ask which project and tool first.
- **History:** saved in Omnex history (same as AI Chat, searchable, marked "Companion").
- **Attachments:** files & images (drop on the box or the companion), screenshot ("use my screen", local vision), voice (mic button), Library / offline wiki. When offline knowledge is added, the companion asks which source to learn from and uses the one picked.
- **One thread:** spoken requests ("Hey Vio, …") and typed ones share one conversation.
- **Layout:** a new "Chat" tab on the Companion page plus a one-line "Ask Vio anything…" box under the live preview on Home.
- **While working:** step lines in the chat ("Opening Chrome… searching… done"), the progress sign on the desktop, a Stop button (and "stop"), which AI/model is working and its speed.
- **When:** right after Part 1c, before Part 2.
- **Own chat page (owner, 2026-12-26):** the companion gets its own chat page that looks mostly like the existing AI Chat page, with companion extras (the character and its state beside the thread, its name and personality, the AI/model picker, step lines and progress while it works, voice button, offline-knowledge picker, Stop). The Companion page's Chat tab opens this page.

## One-button "Improve" for the companion and home AI (owner, 2026-12-26)
- One **Improve** button: press once and the companion and home AI keep improving themselves automatically — intelligence, speed, efficiency, memory and more — with no further input.
- Builds on what Omnex already has: the voice Self-improve autopilot, the Improve page's tracks (Settings, Knowledge, Code, Model; changes kept only when graded tests prove them better, with Undo), graded benchmarks, the router that learns, the portable brain and its fine-tune export, Learn (web/offline knowledge).
- Areas: speed (tune context, GPU layers, quantization, KV cache, draft/speculative models, Voice mode split), intelligence (benchmark and switch to better models that fit the PC, better prompts, learned rules, retrieval from offline knowledge), memory (consolidate and clean Omnex memory, longer context when RAM allows), efficiency (route easy work to small models), voice/companion (practice, wake/hearing tuning, reactions it learns), and fine-tuning when an NVIDIA GPU is present.
- Runs while the PC is idle, pauses when the owner is back or a game runs, every change tested before it is kept, one log + weekly recap.
- **Who does the improving (owner, 2026-12-26):** the Improve button offers Local / Cloud / Auto (Auto = cloud when there is spare usage, local otherwise). Cloud improver default = Claude Code; a setting lets the owner pick another cloud AI (Claude, ChatGPT/Codex…). Cloud uses only spare usage (keeps a reserve, stops near limits, uses leftover before resets). The cloud improver may change Omnex's own code only in a safe copy (like Build itself) and waits for the owner's OK before it is used. Results (rules, prompts, settings, tests, training data, model picks) land in the local system so the local AI runs on its own.

## Rough-handling reactions (owner's 10 answers, 2026-12-26)
- **How it reacts:** a setting (short spoken line + bubble with the instant cached voice / bubble only / sound only).
- **5 patience stages** as throws repeat: "Ouch!" → "Hey, careful!" → "Seriously?!" → "I'm getting dizzy…" → "That's it, I'm out!".
- **Fully fed up:** a setting with all three — sulk then forgive (turns its back, won't talk ~30 s) / storm off and hide (walks off screen ~1 min) / throws a pixel back at the cursor.
- **Calms down quickly:** patience refills in about 15 s without rough handling.
- **Other triggers (all build the same patience):** hard landings ("Oof!"), being dragged ("Where are we going?", "Put me down!"), bouncing off edges ("Boing!"), poke spam ("Stop poking me!").
- **Shared lines** for all four characters (not per character).
- **Making up:** pet it, say "sorry" / "my bad", give a treat ("here's a treat" or drag a pixel snack to it), or just wait.
- **Memory:** light — jokes later ("You've thrown me 12 times today!"), no lasting grudge.
- **Effects:** dizzy stars after hard throws, a tiny bandage for a while, steam / anger mark when fed up.
- **Toss game:** "let's play toss" — in this mode it likes being thrown, cheers on long throws, counts your best distance, never gets fed up.

### Part 1d, 15 more answers (2026-12-26)
- Default AI when none is active: the last one used (starts with the home AI).
- Personality: light — short friendly lines from the companion; real work (code, answers) stays clean.
- Rich answers: formatting and code blocks, artifacts/previews (like AI Chat), images, tables.
- Smart suggestion chips under the box that change with context ("What's running?", "Summarize my screen", "Continue the last task").
- @ mentions route one message: @claude, @chatgpt, @home, @code, @agent.
- Multi-step jobs: show the plan, then go unless changed within a few seconds; risky steps still ask.
- Long jobs run in the background with a small job list; keep chatting; it tells you when each finishes.
- A small per-message line: AI · time · tokens · cost.
- Uses and adds to Omnex's shared memory ("remember this").
- One-click private / local-only switch: only the home AI, no cloud, not synced.
- A global shortcut opens a small box near the companion on any app (like Quick entry); full chat one click away.
- "Compare with Claude": two AIs side by side on demand; keep the better answer.
- Saved prompts run as /commands (e.g. /standup, /fixbuild).
- The desktop companion's double-click type box uses the same thread and the same agent powers.
- Build next, together with the rough-handling reactions (Part 1d).

## More interactivity (owner's 10 answers, 2026-12-26)
- **Windows:** peeks out from behind window edges; playfully pushes small windows a few pixels (a setting; never while you're typing in them); climbs window sides and sits on title bars; curls up asleep in a corner of your current window when idle.
- **Cursor games:** chase the cursor (wiggle near it → tag); hide and seek (it hides, you find and click it); follow the laser (hold a key: the cursor becomes a laser dot it chases).
- **Toys:** a ball and yarn it plays with on its own (you can toss them); it builds/stacks pixel blocks on the taskbar over time.
- **Right-click radial menu:** Talk, Pet, Play, Feed (treat), Hide, Sleep, Settings.
- **Drop a file on it:** it catches it and asks what to do — summarize, explain, convert, teach me this, file it in the Library.
- **Monitors:** a setting with all three — wander all screens and follow you to the screen you use / stay on one picked screen / jump to the screen the mouse is on.
- **Comments on what you're doing** (local only): a setting (frequency slider; off possible).
- **Mic sound reactions** (local only): clap twice → it jumps / comes to you; laugh → it laughs along; whistle → it looks up and runs to you.
- **Photo mode:** "take a picture of you" or a menu button: it poses; saves a transparent PNG/GIF to share.
- **Hover:** eyes follow the cursor; shy/blushes if hovered long; ticklish (fast wiggle → giggles); hover and hold still → a cute pose.

## Lyrics and captions in the companion's bubble (owner, 2026-12-26)

Owner: "add option for your companion to detect what's being said in audio such as a youtube video or a song lyric and to put the lyrics or captions from video/song in their text box."

1. Source: both. For songs, synced lyrics are looked up by the song's title and artist from Windows' now-playing info (free LRCLIB, timed to the music position). For videos and anything else, live captions come from the PC's sound (loopback) through the local speech model (whisper, already running on :8081).
2. Display is a setting with both styles: a karaoke line (current line with the active word lit, next line faded) and scrolling captions (last 2–3 lines roll up).
3. When is a setting: off / when I ask ("show the lyrics", "caption this") / automatically for music / automatically for music and videos. Default "when I ask" (my call).
4. Extras: he mouths and sings along (mouth moves with the words, music moves stay in sync), and "What song is this?" answers from the title or the lyrics.
5. Sharing the computer is a setting: voice first (captions pause while you talk to him; default, my call) / captions first.

## Tune everything (owner, 2026-12-26)

Owner: "I want every single part of the companion and its systems to be fully tunable to however i want."

Design (my calls; the owner can change any of them):
- One registry of tunables (`src/lib/companion/tune.ts`). Each entry has a key, label, plain-words help, group, type (number slider / switch / choice / text / list of lines), default, min, max, step and unit. Values are stored as `companion.tune.<key>` and apply live through the companion settings event.
- Every hard-coded number and line in the companion and its systems moves into the registry, grouped:
  - Movement (walk speed, wander frequency, sleep timing)
  - Animation (overall animation speed, idle trick rate, frame rate)
  - Music (gap between moves, which moves are in the music pool, stay-and-dance)
  - Lyrics and captions (a timing offset slider for sync, sing lead, box size, caption chunk length, fade time)
  - Rough handling (patience stages, fed-up thresholds, cooldowns, poke counts, toss physics)
  - Talking (line cooldowns, the drag line, comment frequency, and every line he says, editable)
  - Camera reactions (expression thresholds, sensitivity per expression, cooldowns, long-mood timing)
  - Games (round timings, difficulty numbers, countdown speed)
  - Voice and bubble (sizes, hide timing, typing box)
  - Brain (liveliness, boredom and happiness rates, reaction odds)
- UI: a "Tune everything" card on the Companion page opens a full panel with search, a reset per item, per group and for everything, named presets (save / load / delete), and export / import as a file.

## Emotions and more animations (owner, 2026-12-26)

Owner: "I want more animations for the companion as well as unique emotion looks and animations such as sad, angry, annoyed, bored, etc."

1. Emotions (all four groups):
   - Negative: sad, angry, annoyed, bored, tired, scared, embarrassed, jealous, lonely.
   - Positive: joyful, proud, excited, loving, relieved, silly, confident, grateful.
   - Thinking: curious, confused, focused, suspicious, determined, nervous.
   - Mixed: sarcastic, smug, shy, nostalgic, sleepy-grumpy, hyper.
2. How each shows (all four): a unique screen face (pixel eyes and mouth: tears, angry brows, droopy eyes…), screen color and effects (blue tint and rain for sad, red flicker and steam for angry, grey static for bored…), body posture (slumped, puffed up, fidgeting, arms crossed, tapping foot; NEVER leaning or tilting sideways), and antennas and side lights (droop, spark, blink patterns).
3. The mood system is a setting: moods build and fade (default, my call: he stays in a mood for a while and his idle, walk and talk change to match until it fades; tunable in Tune everything) or reactions only.
4. Triggers (all): how the owner treats him (petting, ignoring, throwing, praising, playing), what's happening (builds failing, downloads done, late nights, long idle, music), the owner's face on camera (mirror or respond), and commands ("be sad", "act angry", "show me bored").
5. Amount: a full set per emotion (an idle loop, a reaction, a walk style and a talk style, about 4 each), plus 20 extra general animations, with GIFs sent to the owner.
