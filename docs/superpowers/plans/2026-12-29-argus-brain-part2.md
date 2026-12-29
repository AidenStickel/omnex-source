# Argus brain, part 2: do anything on screen — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Purpose:** Let Argus operate any app and website by looking at the screen, use the owner's signed-in accounts, and learn tasks by watching, fully local.

**EX:** Part 1 gave Argus a think → act → check brain with abilities. Part 2 adds the universal "senses and hands" for
everything no ability covers: read any window's controls (accessibility tree), see the screen with a local vision
model when controls have no names, click/type/scroll like a person, drive websites through the owner's own Chrome
(signed in), use Gmail/Calendar/Discord/Steam through those sites, file move/rename/delete with undo, clipboard /
selected text / recent files awareness, an always-on local screen summary, pointing + voice, and "watch me do this".
Owner order (2026-12-29): part 2 before the Hearing & Voice Lab, start immediately.

**Spec:** memory `omnex-decisions-jarvis-brain.md` (all sections) and `feedback-install-each-update.md`; part 1 plan and its "As built" notes: `docs/superpowers/plans/2026-12-28-argus-jarvis-brain-part1.md`; the brain speed fix (commit e7fc0e3: fixed ability list + note next to the words — keep it: never vary the system prompt or the tool list per request).

## Global constraints
- Fully local. Downloads are owner-approved: one vision model from Ollama's library (Qwen-VL class, 3–6 GB; prefer the smallest that reads UI text well, e.g. a 3B; read its size from the registry manifest first and state it in the report). Prefer Omnex's EXISTING Chrome extension bridge (`src-tauri/src/chrome/`, "Browser tasks") over adding Playwright; add Playwright only if a task truly needs it (then report the download size).
- Safety: undoable actions run; delete/send/post/buy/permanent always ask; screen actions never click buy/pay/send/delete-type buttons without a spoken yes; signed-in accounts may be read and prepared, sends ask.
- Speed: keep the stable tool list (new abilities join the fixed list in a stable order or are reached by name through the note); vision runs only when the accessibility tree can't answer.
- Start-up JS 1497/1500 KB: everything lazy. File-size caps apply. Windows code `#[cfg(windows)]`; Mac via `src-tauri/src/camera/mac.rs` patterns where reasonable.

## Review focus
1. A click lands on a named element, never a guessed coordinate, unless vision supplied it and says so.
2. A website task with the owner's account stops before any send/buy and shows what's ready.
3. The vision model loading must not break voice: load on demand, unload after, and keep the fast brain loaded.
4. "Watch me do this" never records passwords (skip password fields) and stores steps by element name.
5. File delete goes to the Recycle Bin (undoable), never permanent.

### Task 1: Screen reader + hands (accessibility tree)
Reuse `src-tauri/src/argus/hands_uia.rs` (Windows UI Automation) and Mac AX code. Abilities: `screen_elements(window?)` (names, roles, rectangles, enabled; trimmed), `click_element(name|role, window?)`, `type_text(text, into?)`, `press_keys(combo)`, `scroll(direction, amount)`, `focus_window(name)`. Each acts on an element found by name, re-checks the result, and reports what changed. Tests with a fake tree.

### Task 2: Local vision fallback
Pull the approved vision model (size first). Ability `look_at_screen(question)` → screenshot (active window or full) → local VLM → answer, and `find_on_screen(description)` → point/box with "source: vision". Load on demand with a short keep_alive; never while a game is full screen. Tests with fixtures (mock model).

### Task 3: Computer-use loop
Extend the part 1 loop: when no ability fits, plan with screen abilities (tree first, vision second), act, re-read, up to the step cap; live steps panel with Stop; owner's real-world setting (open / up to checkout / all the way with yes, default checkout) respected.

### Task 4: Websites with the owner's accounts
Through the existing Chrome extension bridge: open/fill/click/read on the owner's signed-in Chrome; abilities for Gmail (read, summarize, draft reply — send asks), Google Calendar (read, add event), Discord web (read, draft), Steam (launch/update/friends via the client or store page). Tests with mocked bridge responses.

### Task 5: Files with undo
`move_files`, `rename_files`, `create_folder`, `delete_files` (Recycle Bin; risk "ask"), batch patterns ("by date"), undo stack entries.

### Task 6: Awareness
Clipboard text, selected text (UIA TextPattern / copy fallback), recent files, plus an always-on light screen summary (active window title + top elements every few seconds, local only, nothing saved) added to the per-request note (not the system prompt).

### Task 7: Pointing + voice
With hands on / camera on, "put that there", "close this", "what's that" use the pointing hand's screen position (handscreen state) to pick the window/element.

### Task 8: Watch and learn
"Argus, watch me do this" → records apps opened, elements clicked (by name), text typed (never in password fields), keys; "call it …" names it; replays by name through the screen abilities, adapting to moved buttons; stored as a skill (part 1 skills store).

### Task 9: App hints (light)
Scan installed apps and their menus/shortcuts where cheap (Start menu, a few common apps' known shortcuts) into hints the screen loop reads; never shown as a list.

### Task 10: HUD picker typing
Let the HUD edit mode take keyboard input for "pin a website" (focusable input only in edit mode).

## As built (2026-12-29, builder on a worktree branch from overhaul 26c7280)
Built: Tasks 1-10, one commit each. Updates Guide chapter `docs/updates-guide/parts/2026-12-29-argus-brain-part2.html`.
Speed rule kept: one fixed system prompt and one fixed ability list (CORE + the registry, PICK_MAX 30 → 35); every
per-request detail (screen summary, clipboard, app hints, likely abilities) goes in `brainNote` next to the words.

- **One Rust command.** `src-tauri/src/argus/brain2.rs` `argus_do(op, args)` carries every part 2 op (handlers.rs
  was at 7,991/8,000 tokens): windows / focus / observe, look / find, web.*, steam, files.*, aware.*, point.*,
  watch.*, apps. Runtime glue: `src/lib/argus/brain/part2.ts` (ext handlers per request, the Stop listener, the
  glance loop, `part2Note`); one spread + one note line in take.ts.
- **Task 1.** `brain/screen.ts` (pure) + `abilities/screen.ts`: screen_elements, click_element, type_text,
  press_keys (the last two replace the older voice-action abilities of the same names: undoable, so they run),
  scroll_screen, focus_window. Reuses `hands_uia.rs` (new `observe_window`/`info`) and Argus Hands' `argus_hands_act`
  (banner, Esc / corner / voice stop, Rust hard limits) and `hands/plan.ts matchElement` + `hands/safety.ts`. Each
  act re-reads the window and reports a diff. Enter in a chat app asks. `AbilityResult.spoken` (short line when the
  step ends the request) and `.more` (the model must read it first) added; `quickDone` uses them. Mac AX not wired
  (the ops answer "Windows only" off Windows).
- **Task 2.** `argus/vision.rs` + `brain/vision.ts`: look_at_screen (in CORE) and find_on_screen; click_element
  falls back to vision only when no control has the name ("found by vision"). qwen2.5vl:3b pulled, 3,200,627,168
  bytes. Measured on the 8 GB card: loading it on the card evicted qwen3:4b, so `on_card` uses the card only with
  ≥ 4.3 GB free, else `num_gpu 0` (processor, 768 px picture; 1024 px on the card). keep_alive 30 s, num_ctx 6144.
  Refused while `companion_sense` says game / full screen. Read a test dialog correctly: 1.4 s warm on the card,
  30 s on the processor.
- **Task 3.** `Ability.long` (screen and web abilities) raises the step cap to the "Most steps" setting (16; 12/24/
  30); others keep 8. Steps panel gets a Stop button (`act:brainstop` → `stoppedSince` in `still()` +
  `argus_hands_stop`). Real-world "open" refuses clicks/typing in cart/checkout windows.
- **Task 4.** `argus/web2.rs` + `brain/web.ts` + `abilities/web.ts` over the existing extension bridge (no
  Playwright, no cloud AI): browser_open/read/click/type/key, gmail_check/draft/send, google_calendar_day/add,
  discord_read/draft/send, steam_open (steam:// whitelist). Rust gate: acts only in tabs Argus opened; sends, posts,
  submits, sign-ins → `needsYes` until confirmed; final buy only with real-world "all"; never sensitive fields or
  blocked sites; page text wrapped as untrusted. gmail_send / discord_send ask through the loop (their names).
- **Task 5.** `argus/files2.rs` + `brain/files.ts`: list_folder, move_files, rename_file, sort_folder (date / type /
  name), delete_files (SHFileOperation FOF_ALLOWUNDO → Recycle Bin; restore via Shell.Application "undelete"). Undo
  entries for all. Refuses system / program folders, Omnex data, the legacy install, .git, drive roots, EverBetter;
  never overwrites. Plan's `create_folder` already existed (part 1 voice action), kept.
- **Task 6.** `argus/aware2.rs` + `brain/aware.ts`: read_clipboard, selected_text (UIA TextPattern, else a quiet
  Ctrl+C with the clipboard restored; never in terminals or password boxes), recent_files; glance every 8 s (only
  on a new title or after 30 s; skipped in full-screen games) → `brainNote.screen` with a clipboard snippet (secrets
  dropped by `looksSecret`). Setting "Notice my screen".
- **Task 7.** `argus/point.rs` + `brain/point.ts` + `camera/handscreen/pointed.ts` (one line in handTick): whats_that,
  close_this, put_that_there (undo = old rect). No hand → mouse cursor.
- **Task 8.** `argus/watch.rs` (WH_MOUSE_LL / WH_KEYBOARD_LL, injected input ignored, UIA at clicks and focus) +
  `brain/watch.ts`: watch_me, stop_watching, name_learned → part 1 skill of focus_app / click_element / type_text /
  press_keys; `matchSkill` also accepts "do my / run the …". Secret boxes and sign-in windows never recorded. US
  keyboard layout assumed for typed characters.
- **Task 9.** `brain/appHints.ts` + argus_do "apps" (Start menu names, read once): front app's known shortcuts and
  installed apps that were named go in the note.
- **Task 10.** HUD edit mode focusable (`set_focusable`, WS_EX_NOACTIVATE cleared in `detach`); Add to HUD gets
  boxes for a web page and a folder/app (`PinInput`).
- **Not built / left:** Mac Accessibility for the screen abilities; screen clicks on buy/send/delete stay refused
  even after a yes (Hands' hard limit; sends/buys go through the website path, which asks); vision on the processor
  is slow; Gmail reply-in-thread is left to browser_click/type (no dedicated ability); watch-and-learn replays only
  what has names.
- **Needs the owner's live test:** screen steps on real apps with qwen3:4b choosing abilities, vision speed and
  eviction behavior with the voice brain loaded, Gmail / Calendar / Discord labels in the real pages, Recycle Bin
  restore, the watch hooks, pointing with hands on screen, HUD typing.

