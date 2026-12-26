# Calibration tools: Camera calibration and Voice & command calibration

Date: 2026-12-26. Owner: "I also want to add a system to omnex that asks you to basically calibrate movements and gestures and emotions etc for the camera to improve, be smart, and build upon as well as a separate voice and command calibration. Make these two tools separate buttons where to press, it takes you step by step through each calibration, allowing you to stop at any time and continue where you left off. Once stopped, update the given calibrations to automatically improve everything and if you wish you continue you can."

## Shared behavior (both tools)
- Two separate buttons: **Calibrate camera** and **Calibrate voice & commands**. Where (my call): the Camera page header and the Voice page header respectively, plus both in the New PC setup checklist and on the Companion page ("Seeing" and "Calling it" cards). Voice: "calibrate my camera" / "calibrate my voice".
- Step by step: a guided flow of short steps (each 5–30 s) with a clear instruction, a live preview or meter, the step's progress (step 7 of 42), and Skip / Redo / Back.
- **Stop at any time.** Progress is saved per step. Next time it says "Continue where you left off (step 18 of 42)" or "Start over".
- **On stop (or finish), apply right away:** everything collected so far updates the models, thresholds and templates immediately (through the same keep-only-if-better check as the self-improve loop), and a short summary shows what improved ("finger counts: 78% → 91%").
- **Build upon:** running again adds to what was learned (never wipes it unless the owner resets). Sections show "last calibrated" and a "needs a refresh" hint when accuracy drops or the setup changes (new mic or camera, lighting).
- Sections can be run alone (e.g. just "Expressions").
- All local; the data follows the camera storage setting (points only by default) and voice privacy settings; never synced.

## Camera calibration sections (builds on Part 4 / 4b tracking)
1. Setup check: lighting, distance, camera angle, framing (tips).
2. Hands: open/closed, each finger count 1–10 on both hands, every sign (thumbs, OK, peace, rock-on, point, pinch, heart, RPS shapes, wave, open palm, swipes).
3. Air drawing: pen down (index up / pinch), a few shapes, digits and letters in your own style.
4. Expressions and emotions: neutral, smile, laugh, surprise, sad, angry, tired/yawn, wink, kiss, tongue, eyebrow raise, looking away, eyes closed (each held a moment; "make your best sad face").
5. Head moves: nod, shake, look directions.
6. Body and pose: lean in/back, stand up, arms up, clap, stretch, slouch vs sit straight, a few dance moves.
7. Game check: a quick round of RPS, finger math and Simon to verify.

## Voice & command calibration sections
1. Mic check: level, noise floor, the best mic pick, mic boost.
2. Wake word: say "Hey Omnex" / "Hey CRT Bot" (and the companion's custom name) several times at different distances and volumes; tune the wake threshold and model.
3. Speech accuracy: read short sentences (with the owner's common words, app names, project names) to tune hearing (whisper / Parakeet prompt words, the pronunciation list).
4. Commands: say a set of common commands in your own words ("open AI Chat", "come here", "show the lyrics"…); the meaning ladder learns your phrasings, and "Did you mean" mistakes are corrected on the spot.
5. Companion commands and names: CRT Bot commands, game starts, camera commands.
6. Voice reply: pick the voice and speed by listening, and the talk level.
7. Quick test: a 1-minute scorecard (wake hits, command accuracy, speed) compared with before.

## Owner's 5 answers (2026-12-26)
1. **Length is a setting:** Quick (about 5 min) / Normal / Thorough. Each section is short; it can suggest one section a day.
2. **Reminders:** a setting with "when it would help" (accuracy drops, mic/camera/lighting changes or a big update; at most once a week) or "never". Default: never (only when the button is pressed).
3. **Guide:** CRT Bot guides it. He demonstrates each move, face and sign with his animations and says the instructions; the window shows the steps too.
4. **Feel:** a light game feel: a progress bar, "Nice!" feedback, a score per section, and a before/after accuracy reveal at the end.
5. **People:** profiles per person. Each person calibrates once; Omnex switches profile when you say "it's Sam" or pick it in games (no face recognition). The camera and voice learned data are kept per profile.

## Advanced camera calibration (owner's 15 answers, 2026-12-26)
Owner: "make it more advanced. Making it as accurate as possible and asking everything it needs from different distances same gesture, etc."
1. **Variations per gesture or sign (all):** distances (close, normal, far/standing), angles (tilted, rotated, side-on, palm/back facing), positions in the frame (left, center, right, high, low), both hands separately, and two hands at once for counts 6–10.
2. **Conditions (all):** lighting (bright, normal, dim; asks you to change a lamp or curtains, or saves per lighting automatically), sitting and standing, accessories (with and without glasses, rings, watch, headphones), and speed (slow and fast versions of waves, swipes and drawing).
3. **Samples:** adaptive. It keeps asking until it's confident (usually 3–5 holds): fewer for easy signs, more for confusable ones.
4. **Confusable pairs:** targeted drills. It finds which signs, letters and counts get mixed up (4 vs open hand, B vs 8, Z vs 2, 3 vs W, peace vs 2) and drills just those with side-by-side checks.
5. **Positioning:** a live outline guide. An on-screen box or silhouette shows where to put your hand or body, turns green when you're there, then captures automatically.
6. **Faces (all):** hold each expression about 2 s (neutral first, as the baseline), strength levels (slight, medium, strong), head angles (straight, slightly left, right, down), and natural moments (later, it occasionally asks "were you smiling just now?").
7. **Drawing (all):** every letter A–Z, a–z and digit 0–9 in the owner's style (in short rounds), shapes and air commands, sizes and speeds, and pen practice (a trace-the-path exercise that tunes pen up/down).
8. **Body (all):** a posture baseline (good sitting vs slouching), game moves (punch, dodge, dance, freeze, arms up, clap at different distances), stand / sit / leave and come back, and head moves at different speeds.
9. **Accuracy target:** each item must reach about 95% on a quick self-test before moving on; failed items are retried or flagged.
10. **Verify:** a blind test at the end (random signs, counts, faces, letters it didn't train on) showing true accuracy and the items needing work.
11. **Setups:** kept separately per camera and lighting setup, picked automatically, with merge or delete.
12. **Frames are a setting:** points only (default) or points plus cropped hand and face images kept locally to train better models (never synced).
13. **Pacing:** about 10 chapters of 3–6 min each; resume any time; a once-a-day "next chapter" suggestion only if reminders are on.
14. **Teach a new gesture:** show a custom move about 5 times from a few distances, name it, and map it to any command.
15. **Ongoing (after calibration):** games feed it (confirmed moves add examples) and drift detection (notices when accuracy falls with new lighting or a new camera and suggests re-calibrating just that part). No random quick checks.

## Camera calibration as built (branch `track4b`)
- The tool: `src/lib/camera/calib/steps.ts` (7 sections, 60 steps: Quick 15 ≈ 4–5 min, Normal 39 ≈ 11 min, Thorough 60 ≈ 17 min), `runners.ts` (what each step kind does frame by frame), `apply.ts` (what each section does on Stop / finish). Window pieces in `src/components/calibrate/camera/` (`cameraToolUi.ts`, `CameraStep.tsx`, `cameraApply.ts`, `drawRunner.ts`), plugged into the shared framework (stepper, progress per step and per person, resume, apply on stop, summary, profiles).
- Buttons: Camera page header, the Companion page "Seeing" card, the setup wizard's extras ("Camera"). Voice: "calibrate my camera" (all), "calibrate my hands", "calibrate my face".
- Apply: hands and drawings learn as calibration examples and run one safe self-improve pass (kept only if better on held-out examples); expressions become yes / no corrections (a face that came on while you showed another is a "no"); head moves replay your recorded head path at five sensitivities and keep a new one only if it catches your moves better; body moves correct false alarms; the setup check stores a fingerprint (camera + light) for "needs a refresh"; the game check reports how many rounds were read right. "Before" is how the reader did on your samples before learning them, "after" the held-out score of what runs now.
- "Teach me your hand" (`games/gCalib.ts`) stays as the Hands quick start before the first hand game.
