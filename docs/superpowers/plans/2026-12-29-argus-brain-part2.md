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

## As built (fill in)
