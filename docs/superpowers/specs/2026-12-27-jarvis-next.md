# Argus JARVIS functionality: owner's 15 answers + hands-on-screen answers (2026-12-27)

**Purpose:** Record what the owner wants added to Argus to work like JARVIS in the Iron Man films.

**EX:** Build first: hands on screen (glowing cyan hand skeletons that grab, move, resize, minimize, close and click windows). Also wanted:
- full home control
- gesture-driven panels
- voice-run workshop projects
- "build me an app" with an OK before running
- live awareness (calendar, email, PC/network, news)
- research reports
- dramatic voice-built protocols
- gentle screen watching
- a summonable full HUD
- music on request
- more JARVIS wit
- identify + suggest for held-up objects
- a private day log

Translation is not wanted.

| # | Topic | Decision |
|---|---|---|
| 1 | Home control | All four: smart plugs + lights, climate, security cameras + doorbell, TV + speakers. |
| 2 | Holo UI | Gesture-driven panels: grab, move, zoom and dismiss Argus's panels and 3D views by hand. Plus **hands on screen** (below). |
| 3 | Workshop | Voice-run projects: folder, plan, notes, files and status by voice, tied to Code and Library. |
| 4 | Build for me | Builds and tests locally, shows the result, and asks before installing or running. |
| 5 | Awareness | All four: calendar + deadlines, email/message triage (never sends without OK), PC + network status, news + weather alerts. |
| 6 | Research | A report + spoken summary (web only when allowed). |
| 7 | Protocols | Voice-built and dramatic: create any protocol by voice; Argus announces it with lights, sound and a HUD card. |
| 8 | Screen watch | Gently: notices errors, crashes and finished tasks, and speaks only when it matters. |
| 9 | Full HUD | "Argus, HUD on" summons a transparent overlay across the monitors; "HUD off" hides it. |
| 10 | Music | Only on request. |
| 11 | Banter | More JARVIS wit: film-style lines, still calm. |
| 12 | Translate | Not needed. |
| 13 | Show + act | Identify a held-up object and suggest an action. |
| 14 | Day log | A private local log, asked about anytime and deletable. |
| 15 | First | **Hands on screen + grab windows.** |

## Hands on screen
| # | Topic | Decision |
|---|---|---|
| H1 | Look | A glowing cyan hand skeleton (joints + fingers), see-through, following the real hands across the monitors. |
| H2 | Hands | Both. |
| H3 | Actions | All: pinch + drag to move a window or tab across all 4 monitors; two-hand resize; flick to minimize and fist-crush to close (asks if unsaved); a quick pinch to click. |
| H4 | When | Say "hands on" or hold both open hands up; "hands off" or dropping the hands for a few seconds turns it off. |

## As built: Hands on screen

**Purpose:** Record how hands on screen works, so later changes keep its rules.

**EX:** Both hands show as glowing cyan skeletons on all four monitors and can tap, move, resize, minimize and close windows. "Hands on" or both open hands held up for 1 s starts it. "Hands off" or 4 s without hands stops it. Camera gestures and the finger mouse pause while it runs.

| Part | Where | How it works |
|---|---|---|
| Mapping | `src/lib/camera/handscreen/geo.ts` | The action point is the middle of the thumb and index tips. It goes through the finger mouse's corner calibration (`mouse.calFinger`, else the default box), speed, One-Euro smoothing, dead zone and acceleration (`mouse/pointer.ts`). The result is a physical pixel on the virtual desktop (x = -1920 to 5760 on the owner's desk). The skeleton keeps the hand's real shape at a fixed palm length (70, 95 or 125 px). |
| Engine | `handscreen/engine.ts` (pure) | One state per hand: idle, pinch, grab, tab, resize, fist, none. The pinch closes under 0.24 hand sizes and opens over 0.40. It must stay open 90 ms before a grab drops. A hand lost under 400 ms keeps its grab. |
| Tap | engine | A pinch released within 280 ms that moved under 28 px clicks at the pinch point (real mouse, `handscreen_input`). Only over a window it may touch. No tap while the other hand holds a window. |
| Pinch + drag | engine + `handscreen_place` | A pinch held 280 ms or moved 28 px grabs the window under it. The window follows the hand with `SetWindowPos` (asynchronous, no activation). A maximized window is restored under the hand first (`handscreen_grab`). A pinch within 44 px of a browser window's top drags with the real mouse, so a tab tears off as usual. |
| Two-hand resize | engine `resized` | Both hands pinching the same window resize it. The edges follow the hands. The middle follows the hands' middle. The size stays between 320 x 200 and the desk. The window stays on the desk. One hand letting go returns to moving. |
| Flick | engine `isFlick` | A grabbed window thrown down at least 150 px within 160 ms, faster than 2,600 px/s, is minimized. It is put back where it was before the grab first, so it restores there. |
| Fist-crush | engine + `ask.ts` | A closed fist (`handPose` "fist") held still (palm moves under 0.06) for 400 ms over a window asks to close it. A fist that forms through a pinch never clicks. A 1.5 s cooldown follows. Unsaved work (the title test in `voice3/windows.rs`) asks first: thumbs up saves and closes, a second fist closes like X (the app shows its own "Save?"), an open hand or 8 s cancels. Closing uses `voice3_close`. |
| On / off | `handscreen/activate.ts` | `BothPalms`: two open palms held 1 s, roughly still, once per hold. `AutoOff`: no hands for 4 s (2 to 30 in the panel). A watchdog stops it when camera frames stop. Force-off and camera games stop it too. "Hands on" clears a camera force-off. |
| Pausing | `activate.ts` `pauseOthers` / `restoreOthers` | A gesture gate lets nothing through (swipes, signs, the points and pinch that move Argus, air drawings). The vision loop skips the gesture tracker, the gesture doctor and the mouse tick. The finger mouse stops and returns if it was on. |
| Runtime | `handscreen/run.ts` (lazy) | Loaded on "hands on", the gesture or the panel button. Hover lookups run about 10 times a second per hand, never while a hand holds a window. One window move is in flight at a time, and the newest wins. Overlay frames go out at up to 33 per second and are skipped when unchanged. |
| Rust | `src-tauri/src/camera/handscreen.rs` | `WindowFromPoint` + `GetAncestor(GA_ROOT)`. Omnex's click-through overlays are looked under with a z-order `EnumWindows` scan (visible, not minimized, not cloaked, not click-through). It never touches Omnex's own process, shell classes (desktop, taskbars, Start, Task View, menus), borderless full-screen windows or anything with EverBetter in its name. Every action checks the window again. Elevated windows report "runs as administrator". The real mouse moves only while armed, and disarming releases a held button. |
| Overlay | `public/hand-screen-overlay.html` + `.js` | One transparent, click-through, always-on-top window the size of the virtual desktop, closed when off. A canvas draws the bones with a soft glow, joints, a see-through palm, the pinch point, the fist's progress ring, a dashed outline on the hovered window and a solid glow on a grabbed one. Joints glide between camera frames with `requestAnimationFrame`. Only the last drawn area is cleared, and drawing stops when nothing moves. |
| Voice | `src/lib/voice/cameraCommands.ts` | "Hands on", "show my hands", "turn on hands on screen"; "hide my hands", "turn off hands on screen". A plain "hands off" means this only while it is on. Otherwise Argus Hands' "hands off" answers. |
| Settings + UI | Camera → Gestures → Hands on screen (`HandScreenPanel.tsx`) | `camera.handScreen.gesture`, `autoOffSecs`, `size`, `tap`, `flick`, `crush`, `resize`. On/off buttons and how-to list. |

**Performance (estimate, not measured on the owner's PC):** The camera loop runs at the tracking speed (auto, up to 30 checks a second), as in mouse mode. The added work per frame is under 1 ms of JavaScript: mapping, the engine and one JSON frame of about 1 KB. Rust calls are one window move and about 20 hover lookups a second. The overlay draws about 50 short paths per frame at up to 60 fps, under 1 ms. Compositing a full-desktop transparent window costs some GPU time while hands are drawn.

**Needs the real camera and desk to verify:** the corner calibration covering all four monitors, the pinch thresholds on the owner's hands, the flick speed, the fist hold, tab tear-off in Chrome or Edge, resizing apps with their own minimum sizes, the overlay spanning all monitors at the owner's scaling, and the GPU cost of the overlay.
