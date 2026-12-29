# Argus Desk Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every capability shown in the Argus projector desk concept video work for real on the owner's projector table.

**Architecture:** A new full-screen, always-black **desk window** (a Tauri webview) on a chosen display hosts a **panel engine** (cards that can be dragged, flicked, rotated, closed and brought back) around Argus's glowing core. A **desk input layer** turns input into desk gestures. Mouse input in simulator mode works before the projector arrives. Camera input on the real desk uses calibration (a homography from camera to desk) and touch-vs-hover detection (fingertip meets its shadow). A **window bridge** moves real Windows windows onto the desk display and back. Voice commands route through the existing Argus command and brain layers. Existing Omnex parts supply panel content: briefing, Code progress, Spotify, downloads, timers, knowledge lookup and part 2 web abilities.

**Tech Stack:** Tauri 2 + React/Vite (desk window, panel engine), Rust (window moves, display info, camera homography, touch detection helpers, Windows-only code under `#[cfg(windows)]`), existing hand tracking (`src/lib/camera/handscreen/*`), existing Argus layers (`src/lib/argus/talk/*`, `src/lib/argus/brain/*`, `src/lib/voice/*`).

**Spec:** The concept video `Desktop\Omnex Stuff\New\Argus_Projector_Desk_Demo.mp4` (13 chapters, 2026-12-29). The owner said: "i absolutely love and want every single thing in the video to be capable of". Setup guide: `docs/Omnex_Argus_Projector_Desk_Plan.pdf`.

## Global Constraints

- Local only; never call a cloud service (owner decision 2026-12-29, "Stay local only").
- Sends, posts, buys and deletes always ask first. The desk only *offers* the confirm bar; tapping **Yes** is the owner's act.
- Start-up JavaScript ≤ 1500 KB: the desk window and all desk code load lazily.
- Respect file-size caps (`tests/ui/fileSizes.test.mjs`); `handlers.rs` is near its token limit, so register commands in a module.
- Linux CI runs `cargo clippy --all-targets -- -D warnings`: Windows-only helpers get `#[cfg_attr(not(windows), allow(dead_code))]`.
- Never use the word "jarvis" in new names, titles or files.
- Public repo: no screenshots, audio or personal data in commits; stage explicit paths.
- Desk visuals follow the Argus look: near-black, Argus cyan `#46d9ff`, thin HUD lines (the concept video's style).
- Everything must work in **simulator mode** (mouse on any monitor) so it can be built and tested before the projector arrives.

## Review Focus

1. **Accidental clicks while hovering:** a hovering hand must never tap. Expect a visible "hover" pointer and a separate "touch" ripple; a touch needs contact for ≥ 2 frames.
2. **Calibration drift:** if the camera or projector moves, taps land off target. Expect a quick "Re-calibrate?" prompt when the corner markers stop matching, never silently wrong taps.
3. **Window lost on the desk display:** if the projector is unplugged, windows on it must come back to a monitor automatically.
4. **Sends on the desk:** the "draft a reply" flow must never send without the confirm bar's **Yes**, even when a flick or a stray tap lands on it. Expect the confirm bar to ignore flicks and require a deliberate tap.
5. **Desk text readable from the chair:** panels must face the owner (orientation setting) and default to large text.

---

## Chapter → feature map (what the video shows → what we build)

| # | Video chapter | Feature | Reuses | New |
|---|---|---|---|---|
| 1 | Setting up the desk | Desk display pick, 4-corner + center calibration, grid sweep "Calibrated" | camera device picker (`src/lib/camera/devices.ts`) | Calibration screen, homography solver, saved per setup |
| 2 | Waking up Argus | "Hey Argus, wake up" boots the core; briefing panels pop in, narrated | wake phrase, `src/lib/argus/talk/briefing.ts`, `briefRun.ts`, `cardsRt.ts` | Desk panel renderer for briefing cards; boot animation |
| 3 | Working on the desk | "Put this on the desk" moves the front window to the desk, auto-fit; tap / scroll / pinch / dock | `src/components/code/RunProgress.tsx`, hand input (`src-tauri/src/argus/hands_input.rs`) | Window bridge (move, fit, remember origin); desk gestures → mouse/wheel/Ctrl+wheel injection |
| 4 | Drag a tab onto the desk | Drag a tab or window down off a monitor → lands flat, auto-fits, faces you; flick up sends it back | Windows extended display | Window-arrival hook (auto-fit when a window enters the desk display), flick-up return, orientation |
| 5 | Organizing panels | Drag, flick away, two-finger rotate, "bring it back" | HUD edit drag (`src/lib/argus/hud/edit.ts`) | Panel engine: rotate, flick physics, closed-panel history |
| 6 | Messages and email | Message card glows in; tap to open; "draft a reply"; confirm bar Yes/No | part 2 web abilities (`src/lib/argus/brain/web.ts`), ask-first gate (`src/lib/argus/talk/gate.ts`) | Desk message card, desk confirm bar |
| 7 | Music | Now playing card, beat ring around Argus, tap pause/play, swipe skip | Spotify card + beat visualizer (Spotify decisions 2026-12-27) | Desk music card, swipe gesture |
| 8 | Build helper | Circuit diagram on the table, pin highlights, "Next step" 1 of N | brain (can draft steps) | Guide format (JSON steps + SVG diagram + highlight points), glove wiring guide |
| 9 | Sketch to notes | Finger ink on the table; "clean this up" → clean layout + Notes panel | local vision model `qwen2.5vl:3b` | Ink layer, sketch → structured layout via vision, Notes panel |
| 10 | PC and downloads | PC health gauges + download bar with Pause | `src/components/DownloadsBar.tsx`, system stats | Desk gauge + download cards |
| 11 | Timers and focus | Big ring timer; focus mode dims all but the work window | existing timers | Desk ring timer, focus dimming |
| 12 | Look it up | "What's a resistor?" → offline encyclopedia card with picture | knowledge/ZIM (`src/lib/argus/brain/abilities/mind.ts`) | Desk article card (title, summary, first image, "more") |
| 13 | Clearing the desk | "Clear the desk" sweeps panels into the core, dims | — | Sweep animation, desk sleep |

**Honest gaps vs. the video (tell the owner):**
- The video's bespoke animated diagrams (the V = I × R card, the drawn glove circuit) are hand-made. Real look-ups show the encyclopedia's text and images. Guides show diagrams written once per guide (the glove guide ships with one).
- A budget projector is dimmer and adds lag (~50–100 ms {INF}). Touch reliability depends on lighting and calibration.
- "Sketch to notes" quality is limited by the small local vision model until the RX 7900 XT allows a 7B one.

---

## Phase 1: Desk window + panel engine (simulator mode, no projector needed)

### Task 1: Desk window and display choice
**Files:** Create `src-tauri/src/desk/mod.rs`, `src-tauri/src/desk/display.rs`; Create `src/desk/DeskApp.tsx`, `src/desk/desk.css`; Modify the Tauri window config and app routing (lazy route `#/desk`).
**Interfaces:** Produces `desk_open(display_id: Option<String>) -> AppResult<()>`, `desk_close()`, `desk_displays() -> Vec<DisplayInfo{id,name,rect,primary}>`; setting `device.desk.display`, `device.desk.orientation` (0/90/180/270), `device.desk.simulator` (bool).
- [ ] Test: `desk_displays` lists displays with rects; picking a missing display falls back to "ask" (Rust unit test on the pure picker).
- [ ] Implement: full-screen borderless always-black window on the chosen display; simulator mode opens it as a normal window on any monitor.
- [ ] Voice: "Argus, desk mode" / "desk off" (add to the Argus command list with tests in `tests/ui/`).
- [ ] Commit.

### Task 2: Panel engine
**Files:** Create `src/desk/panels/engine.ts` (pure state), `src/desk/panels/Panel.tsx`, `src/desk/panels/kinds.ts`; Test `tests/ui/deskPanels.test.mjs`.
**Interfaces:** Produces `DeskState { panels: DeskPanel[]; closed: DeskPanel[] }`, `DeskPanel { id, kind, x, y, w, h, angle, z, data }`, reducer `deskReduce(state, action)` with actions `add | move | rotate | flick | close | bringBack | focus | clear`.
- [ ] Tests: drag moves; two-finger rotate sets angle; a flick above a speed threshold closes and pushes to `closed`; `bringBack` restores the last closed; `clear` empties into `closed`; panels never leave the desk bounds.
- [ ] Implement panels with the video's look (corner brackets, title strip, glow-in animation, ripple on tap).
- [ ] Commit.

### Task 3: Argus core on the desk
**Files:** Create `src/desk/Core.tsx`; reuse Argus's talk state (`src/lib/argus/talk/talkRt.ts`) for speaking level.
- [ ] Core in the center with a wave ring that moves while Argus speaks, a boot animation on wake, a dim "sleep" state, and a beat ring when music plays.
- [ ] Captions strip ("You" / "Argus") toggle (setting `device.desk.captions`, default on).
- [ ] Commit.

### Task 4: Desk input layer (mouse first)
**Files:** Create `src/desk/input/gestures.ts` (pure), `src/desk/input/mouse.ts`; Test `tests/ui/deskGestures.test.mjs`.
**Interfaces:** Produces `DeskPointer { id, x, y, touching, t }` streams → `recognize(pointers): DeskGesture[]` (`tap | press | drag | flick | swipe | pinch | rotate | scroll`), all time-based (ms), never frame-count-based.
- [ ] Tests: tap (< 250 ms, < 12 px), long-press, drag, flick (speed > threshold at release), two-pointer pinch scale, two-pointer rotate angle, one-finger vertical scroll inside scrollable panels.
- [ ] Mouse adapter: left button = touch; Shift+drag = second finger (rotate/pinch) for simulator testing.
- [ ] Commit.

## Phase 2: Panel content (chapters 2, 5–7, 10–13)

### Task 5: Briefing panels on wake (chapter 2)
**Files:** Create `src/desk/content/briefing.ts`; reuse `src/lib/argus/talk/briefing.ts`, `briefRun.ts`, `cardsRt.ts`.
- [ ] On "wake up" in desk mode: calendar, weather, messages, reminders panels pop in one by one, each as Argus narrates it.
- [ ] Test the order and the narration hooks with fakes.
- [ ] Commit.

### Task 6: Messages + confirm bar (chapter 6)
**Files:** Create `src/desk/content/messages.tsx`, `src/desk/ConfirmBar.tsx`; reuse `src/lib/argus/brain/web.ts`, `src/lib/argus/talk/gate.ts`.
- [ ] New-message card glows in; tap opens; "draft a reply" fills a draft; the confirm bar shows "Send this reply to {name}? Yes / No".
- [ ] Tests: flicks and drags never trigger Yes; only a deliberate tap (press + release inside the button) does; No and timeouts cancel.
- [ ] Commit.

### Task 7: Music, PC health, downloads, timers, focus, look-up, clear (chapters 7, 10–13)
**Files:** Create `src/desk/content/{music,pc,downloads,timer,lookup}.tsx`, `src/desk/focus.ts`, `src/desk/clear.ts`.
- [ ] Music card (play/pause tap, swipe skip, beat ring); PC gauges; download card with Pause; ring timer ("focus mode, 25 minutes"); focus dims all but the work panel or window; look-up card from the offline encyclopedia (title, summary, first image, "more"); "clear the desk" sweeps panels into the core and dims.
- [ ] Voice: "bring it back", "focus mode", "clear the desk", "what's a …" route to desk actions when desk mode is on (tests in `tests/ui/`).
- [ ] Commit.

## Phase 3: Windows on the desk (chapters 3–4)

### Task 8: Window bridge
**Files:** Create `src-tauri/src/desk/windows.rs` (Windows: `MonitorFromWindow`, `SetWindowPos`, a `SetWinEventHook` for location changes); Test pure fit math in Rust.
**Interfaces:** Produces `desk_put_front_window()`, `desk_send_back(hwnd)`, `desk_fit(hwnd, area)`, event `desk://window-arrived {hwnd, title}`; remembers each window's origin monitor and its last desk spot per app exe.
- [ ] Tests (pure): fit keeps aspect, stays inside the desk area, respects a minimum readable size; "send back" restores the origin rect.
- [ ] "Put this on the desk" / "send it back" voice; auto-fit when a window is dragged onto the desk display; projector unplugged → windows return to the primary monitor.
- [ ] Commit.

### Task 9: Touch to real windows
**Files:** Modify `src/desk/input/*`; reuse `src-tauri/src/argus/hands_input.rs` for injection.
- [ ] When a desk gesture lands on a real window (not a panel): tap = click, drag = drag, one-finger scroll = wheel, pinch = Ctrl+wheel zoom, flick up = `desk_send_back`.
- [ ] Snap-to-buttons applies on the desk display (reuse the snap module from the hands-on build).
- [ ] Commit.

## Phase 4: Camera touch on the real desk (chapter 1)

### Task 10: Calibration
**Files:** Create `src-tauri/src/desk/homography.rs` (pure 4-point/5-point solve + apply, unit tested), `src/desk/Calibrate.tsx`.
- [ ] Tests: the homography maps the 4 corners exactly and the center within 1 px; a degenerate (collinear) set is rejected.
- [ ] Calibration screen: 4 corner dots + center, touched one by one (camera fingertip), then a grid sweep "Calibrated"; saved per desk display + camera; a drift check compares the corner markers at start-up and offers "Re-calibrate?".
- [ ] Commit.

### Task 11: Touch vs. hover detection
**Files:** Create `src/desk/input/camera.ts`; Rust helper `src-tauri/src/desk/shadow.rs` for the fingertip–shadow measurement on a small crop.
- [ ] Use hand landmarks (existing tracker, 60 fps build) for fingertip positions → homography → desk coordinates.
- [ ] Touch = the fingertip and its shadow meet (gap below a threshold for ≥ 2 frames); hover = visible pointer only. Fallback setting: pinch-to-touch when shadows are unreliable.
- [ ] Tests on recorded fixtures (pure functions over landmark + gap series): no taps from hovering, taps register within 2 frames, multi-finger pinch/rotate from two fingertips.
- [ ] Sensitivity setting + a touch test screen.
- [ ] Commit.

## Phase 5: Build helper and sketch to notes (chapters 8–9)

### Task 12: Guides
**Files:** Create `src/desk/guide/format.ts` (JSON: steps[], each `{text, highlight:[{x,y,r,label}], diagram?: svg}`), `src/desk/guide/GuidePanel.tsx`, `docs/desk-guides/glove-wiring.json`.
- [ ] "Help me wire the glove" opens the guide: diagram on the table, pulsing pin highlight, "Step 1 of 5", Next / Back taps, Argus reads each step.
- [ ] Argus can draft new guides as text steps through the brain (diagram optional).
- [ ] Tests: format validation, step navigation.
- [ ] Commit.

### Task 13: Sketch to notes
**Files:** Create `src/desk/ink/Ink.tsx`, `src/desk/ink/clean.ts`.
- [ ] Finger ink on a sketch panel; "clean this up" sends the ink image to the local vision model → a structured layout (boxes + labels) → clean layout card + a saved Notes panel.
- [ ] Tests: ink capture smoothing; the layout parser handles bad or partial model output safely.
- [ ] Commit.

## Phase 6: Polish to match the video

### Task 14: Look and feel
- [ ] Title-card style chapter toasts for major actions, tap ripples, glow-ins, the sweep animation, a soft cyan grid on calibration, and the black desk background, matched against stills from the concept video.
- [ ] Updates Guide entry, the desk plan PDF "Desk mode" section updated, glossary entries (`node docs/omnex-index/generate.mjs`).
- [ ] Full checks: `npm run build` (≤ 1500 KB start-up), related UI tests, `cargo test`, `cargo clippy --all-targets -- -D warnings`.
- [ ] Commit.

## Order and dependencies
- Phases 1–3 need **no projector** (simulator mode). They can start now.
- Phase 4 needs the projector + camera mounted; it reuses the 60 fps build and snap-to-buttons (building now).
- Phases 5–6 can run in parallel with Phase 4.
