# Companion Part 1 — Implementation Plan

**Goal:** A lively pixel companion on the desktop (4 characters, every animation state, roaming, voice, bubble, sounds) and the new "Companion" page (Live Stage look, Home tab with every setting; other tabs say what arrives in Parts 2–3).

**Spec:** `docs/superpowers/specs/2026-12-25-companion-design.md` (Part 1). Owner answers: memory `omnex-decisions-companion`.

**Branch:** `companion-part1` (cut from `overhaul` 7130f01). Never push or merge.

## Architecture

- **Sprite engine** (`src/lib/companion/`, pure TS, no DOM except `render.ts`): characters are palette-indexed pixel grids (string rows, one char = one palette index, `.` = clear). Each character has layered parts (body, eyes, mouth or screen, gills/antennas/ring, arms, legs, tail) and a *rig* that turns `(state, time, inputs)` into a pose: part offsets, squash/stretch, rotation (nearest-neighbour, so pixels stay on the grid), plus pixel effects (beam, Zzz, hearts, sparkles, dots, voxels). Every frame is composed into a small pixel buffer (48 × 48 base pixels) and drawn with image smoothing off at an integer scale (size 48–256 px → scale 2–10). The same buffer answers the hit test.
- **State machine** (`state.ts`): base modes (idle, listening, thinking, talking, sleeping, moving) plus one-shots with priorities (reactions, wave, point, poke, pet, surprise idles) and physical states (drag, thrown, drop). Sleep goes yawn → sleep → wake stretch. Pokes are counted: 4 in 3 s → dizzy, more → annoyed.
- **Frame clock** (`clock.ts`): 12 fps or 24 fps; animation time is quantized to the frame, the window moves at up to 30 Hz.
- **Physics** (`physics.ts`): gravity, bounce off the work area's edges, floor friction, settle.
- **Companion window** (`src/companion/`, lazy chunk loaded by `main.tsx` for `?window=companion`): transparent canvas + speech bubble + type box. Polls the cursor (Rust) at 20 Hz and toggles click-through so only opaque pixels (and the bubble) take clicks. Roaming (`roam.ts`, pure): wander, sit on window edges/taskbar (fall when the edge moves), follow the mouse, stay. Hides in full screen per the "when it shows" setting. Saves its position.
- **Rust** (`src-tauri/src/companion/`): `mod.rs` window commands (show/hide, place, click-through, cursor + work area, screen state + idle seconds, window edges), `edges.rs` pure edge logic (visible top edges in z-order, pick nearest, moved?), `settings.rs` pure settings parsing (on, size, saved position, window size). Opens the window at launch when `companion.on` is 1.
- **Voice bridge** (`src/lib/companion/mainBridge.ts`, lazy, main window only): forwards phase/level/heard/partial/reply/speaking/speech level to the companion window over Tauri events; runs "listen" and typed text sent back. The speech level comes from `src/lib/voice/v3/speechMeter.ts` (WAV envelope of each reply clip, word pulses for the system voice). The character's name is an extra wake phrase (`wake.ts` `setExtraWakes`). The voice pill hides while the companion is visible.
- **Companion page** (`src/pages/CompanionPage.tsx` + `src/components/companion/`, lazy): header, tabs, Home tab (live preview with state chips and size slider, character picker, personality, where it lives, when it shows, how to call it, speech bubble, screen vision, voice and brain, animation). Settings are raw `companion.*` keys in the settings store (no growth of the start-up `Settings` type).

## Files

| File | What |
|---|---|
| `src/lib/companion/types.ts` | shared types (Grid, Part, Pose, Fx, StateId, CharacterDef) |
| `src/lib/companion/pixels.ts` | PixelBuffer: blit grids (flip, squash, rotate on the grid), effects, hit test |
| `src/lib/companion/clock.ts` | FrameClock (12/24 fps) |
| `src/lib/companion/state.ts` | state machine, priorities, poke counter |
| `src/lib/companion/physics.ts` | throw/drop physics |
| `src/lib/companion/fx.ts` | pixel effects (beam, Zzz, hearts, sparkles, dots, voxels, waveform) |
| `src/lib/companion/rigkit.ts` | shared rig helpers (bob, blink, look-around, talk mouth, gestures) |
| `src/lib/companion/chars/{vio,axolotl,cube,crt}.ts` (+ `*Art.ts`) | the 4 characters: art + rig |
| `src/lib/companion/characters.ts` | registry, names, wake phrases, required states |
| `src/lib/companion/engine.ts` | ties clock + state + rig + buffer; used by the window and the page |
| `src/lib/companion/render.ts` | canvas drawing (smoothing off, integer scale) |
| `src/lib/companion/settings.ts` | settings keys, defaults, decode/encode |
| `src/lib/companion/roam.ts` | roaming decisions |
| `src/lib/companion/react.ts` | reactions to events, time of day, reply mood |
| `src/lib/companion/sounds.ts` | WebAudio chirps per character |
| `src/lib/companion/mainBridge.ts` | main-window voice bridge (lazy) |
| `src/lib/voice/v3/speechMeter.ts` | speaking level (start-up bundle, small) |
| `src/companion/CompanionWindow.tsx`, `useCompanion.ts`, `Bubble.tsx`, `companionWindow.css` | the desktop window |
| `src/companion/CompanionLab.tsx` | `?window=companion-lab`: every character × state, for checking the art |
| `src/pages/CompanionPage.tsx`, `src/components/companion/*.tsx`, `src/companion.css` | the page |
| `src-tauri/src/companion/{mod,edges,settings}.rs` | Rust window, edges, settings |
| edits | `main.tsx`, `App.tsx`, `Sidebar.tsx`, `hubs.ts`, `places.ts`, `NavGlyph.tsx`, `VoiceControl.tsx`, `wake.ts`, `controller.ts` (one-line hooks), `speaker.ts`, `catalog.ts` ("go to sleep" / "wake up"), `handlers.rs`, `lib.rs`, `modes.rs`/`voice3/extras.rs` (pub(crate) helpers), `tests/ui/places.test.mjs` (41 pages) |

## Tests

- `tests/ui/companionSprites.test.mjs`: every grid rectangular, every char in the palette, every character has every required state and renders a non-empty frame in each, sizes 48–256 give integer scales.
- `tests/ui/companionEngine.test.mjs`: state machine transitions (priorities, one-shots return, sleep yawn → sleep → wake, wake on voice), poke → dizzy threshold, 12 vs 24 fps clocks, physics bounce off edges and settle, hit test on opaque pixels only, settings defaults and decode, roaming targets, reactions, speech-meter envelope, extra wake phrases.
- `tests/ui/companionScreen.test.mjs`: the page draws (tabs, chips, picker, settings save `companion.*` keys).
- Rust: `companion::edges` (visible edges under covering windows, nearest edge, moved), `companion::settings` (defaults, position parse/clamp, window size).

## Checks

`npm run build` (start-up JS ≤ 1,500 KB), `node --test tests/ui`, in `src-tauri` `cargo test` and `cargo clippy --all-targets` (0 warnings). Visual check: Vite dev server on port 1477, `?window=companion-lab`, screenshots of each character in several states.

## Added during the build (owner, 2026-12-25/26)

- **One character at a time with GIFs**: `scripts/companion-gifs.mjs <character> [outDir] [--sheet] [--only=a,b]` renders every animation with the real engine through ffmpeg (12 fps, plus 24 fps for idle/talking/moving). Output: `G:\OmnexWork\scratch\companion-gifs\<character>\*.gif` (+ `DONE`).
- **Behaviour brain** (`src/lib/companion/brain.ts`, `appKinds.ts`): signals (voice, downloads/voice errors, time of day, typing + idle, full screen, music/video via `voice3_context`, the program in front via `companion_sense`, how the owner treats it) → moods (energy, boredom, happiness) → utility chooser (weighted pick among the top 3, cooldowns, no repeats, minimum hold). Likes/dislikes stored in `companion.likes`, bounded weights, "Reset what it learned". Behavior panel (reaction groups, liveliness). "Show why" line in the live preview and the window.
- **Gesture cues** (`src/lib/voice/v3/cues.ts`): `[point] [wave] [nod] [happy] [excited] [sorry] [think]` stripped in the controller (`set` and `speak`), acted out at sentence timing; one line added to the voice system prompt.
- **Voice commands for the companion**: one phrase table `src/lib/voice/companionCommands.ts` (name optional), the `companion` action (commands.ts, registry.ts), the pure plan `src/lib/companion/voicePlan.ts` (what it says, settings it changes, what the window does) and `voiceOps.ts` (runs it). Settings `companion.confirm` (default short word + animation) and `companion.followUpSecs` (0–30, stored for Part 1b).
- Tests: `tests/ui/companionSprites|companionEngine|companionBrain|companionVoice.test.mjs`; Rust `companion::edges`, `companion::settings`.
