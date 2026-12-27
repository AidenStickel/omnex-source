# Gesture doctor: learn from misses (owner, 2026-12-27)

## The problem

The owner said: "I still struggle with gestures working 100% of the time." The worst gestures are swipes and the
wave, and point left / point right. The owner approved "Build it all now": a Gesture doctor that learns from misses.

## The evidence (the owner's test copy, localStorage)

- `omnex.camera.gestureStats` counts only gestures that **fired** (`ok` / `undo`). A miss (the owner made a gesture
  and nothing happened) was never recorded, so nothing could learn from failures. `pMiss` = 0 because no drill was
  done.
- The 8 hand gestures (wave, thumbs up / down, open palm = stop, point left / right, swipe left / right) are
  hand-written rules on MediaPipe's 21 hand points (`src/lib/camera/gestures.ts`). They don't learn.
- The tracking profile `omnex.camera.tracking.v1` has one calibration (normal light). The smart history
  `omnex.camera.smart.v1` shows the signs model untrained (mlp null), counts 0.886, pen 0.873. Camera: NexiGo N930AF
  1080p.

Reading the rules shows why the worst four fail (an inference from the code, to be confirmed on the real camera):

- A swipe must cover `(0.25 - 0.1 × sensitivity) × swipeK` of the picture width within `swipeMs` (450 ms by default),
  one way, with the hand open or pointing. A short or slow swipe, or a swipe with a relaxed hand, never fires.
- A wave needs 3 side-to-side turns of the open palm (2 at Easy). Two turns is a near miss every time.
- A point needs the index finger at least 60% sideways (`pointSide`); a natural point up and to the side is "no
  side" and never fires.
- Right after a failed wave the open palm is still up, so the rules fire **stop** instead (seen in the tests).

## The design

Everything is local and deterministic (no AI tokens): small nearest-match models over the owner's own examples, a
few hundred numbers each.

1. **Miss capture.** The vision loop keeps the last 6 s of the main hand in a ring (`doctor/ring.ts`, 42 numbers a
   picture). Saying "that was a swipe left", "I did a thumbs up", "missed: point right", "the swipe right didn't
   work", or tapping **Missed?** in the doctor saves the best 2.5 s of the ring as a labeled example
   (`pickSegment`: the most sideways movement for swipes and waves, the stillest hand for held gestures, so a label
   said a second or two later still finds the gesture). The ring is 6 s, longer than the 2.5 s example, for exactly
   that reason. Near misses are logged automatically: a gesture whose progress reached 65% of its threshold and
   then didn't fire within 0.8 s (held shapes are ignored while the hand moves). They count in the reliability badges
   (`miss` and `near` in `reliability.ts`; a near miss weighs a third of a reported miss) and wait in the doctor for
   a yes / no before they become examples.
2. **Personal models for all 8 gestures.**
   - Held gestures (thumbs, open palm, points): the 12 hand-shape numbers of `track/handFeat.ts` plus the index
     and thumb directions (the shape numbers alone can't tell left from right), a k-nearest match with a reach per
     gesture learned from the spread of its examples (`doctor/poseModel.ts`). "No gesture" moves give "other".
   - Moving gestures (swipes, wave): the palm path cut into moves (faster than 1.2 hand lengths a second, pauses
     under 150 ms bridged), each move resampled to 16 ordered points in a unit box, plus its size, time, turns and an
     8-way direction histogram; compared by dynamic time warping (`doctor/traj.ts`). $Q was not used for these: it
     ignores stroke direction, so a swipe left would match a swipe right. A move is judged once, when it ends.
   - **The vote** (`doctor/runner.ts`): the rules first; the personal model only when the rules found nothing, and
     its answer fires through the same tracker rules (`GestureTracker.offer`: on/off, the quiet moment, once until
     the hand changes). It can never lose a gesture the rules caught.
3. **Adaptive thresholds** (`doctor/thresholds.ts`), per person, only ever easier than the rule and inside bounds:
   swipe distance 0.5–1× the rule (80% of the owner's shorter swipes), swipe time 450–900 ms, wave turns 3 or 2,
   point sideways ratio 0.35–0.6, hold time 0.6–1× per held gesture. They sit on top of calibration's learned
   values (`mergeLearned`).
4. **Training through the safe rule** (`doctor/train.ts`): the examples are split for good with
   `track/improve.ts heldOut` (the same split the self-improve loop uses). A candidate is built from the training
   part; the current setup and the candidate are both scored on the held-out part by **replaying each clip through
   the real thing** (the rule tracker with the thresholds, voted with the model). Right = the gesture and only it;
   "none" clips must fire nothing. The candidate is kept only when it scores strictly better; then it is rebuilt
   from all examples. Each kept model is a version (examples used, thresholds, before / after); the last six are
   kept and the owner can roll back one at a time down to the rules alone. Training runs 3 s after a reported miss,
   at the end of the practice, or on **Train now**.
5. **The live "why" overlay** (Gestures hub → Gesture doctor): a mirrored skeleton with the fingertip trail and the
   palm's path, the best guesses now (the rules' progress toward each gesture and the personal model's confidence),
   the last try (fired, by the rules or the model, or why not) and what happened after (it does nothing in this
   context; mouse or guest mode stopped it). The rule tracker reports a reason per gesture each picture
   (`GDiag`: no hand, hand not open or pointing, too short, too slow, not one way, too vertical, too few turns, too
   wide, not held long enough, moved while holding, direction wobbled, not sideways enough, turned off, too soon
   after the last one, already fired); the loop adds low hand confidence, "does nothing here" and "stopped by mouse
   or guest mode" (`gestureRun.noteOutcome`).
6. **The 3-minute practice** ("Start the gesture doctor"; voice: "open the gesture doctor", "practice my gestures",
   "fix my gestures"): swipe left / right, wave, point left / right 8 times each, then thumbs up / down and the open
   palm 4 times each, then 3 "no gesture" moves (55 steps of 0.9 s get-ready + 2.2 s recording, about 2 min 50 s). A
   text progress bar with the time left. Nothing runs while practicing (Try-it). At the end it trains and shows the
   held-out scores: rules alone, before, after, and how many were caught while practicing.

Settings (the doctor's panel, stored with its data): the model votes with the rules, use the adapted thresholds,
notice near misses (all on by default).

## As built (branch `worktree-agent-ae464329f1cb32d3d`)

- New pure modules in `src/lib/camera/doctor/`: `clip.ts` (ring, clips, `pickSegment`, compact storage: 2 base-36
  characters a number, at most ~16 pictures a second, about 2.5 KB a clip), `traj.ts`, `poseModel.ts`,
  `thresholds.ts`, `why.ts`, `model.ts`, `runner.ts`, `train.ts`, `store.ts` (per person: the owner keeps
  `omnex.camera.doctor.v1`, others `…@<id>`; 16 examples a gesture, 10 near misses, 6 versions), `session.ts`, and
  `ring.ts`; the live glue `run.ts` (loaded by the vision loop with its settings).
- `gestures.ts`: `GestureTracker` gained `diag` (progress and reason per gesture), `offer()`, `quiet()`,
  `pointRatio`, `holdK`; `pointSide(h, ratio)`, `pointLean`, `GESTURES`, `emptyDiag`. The firing logic is unchanged
  (the existing gesture tests pass as before).
- `loop.ts`: pushes the main hand into the ring each picture, sends each picture to `doctorStep` (outside games and
  air drawings), exposes `live.doctor`; `applyLoop` puts the doctor's thresholds and model on the new tracker.
- `actions.ts` / `gestureRun.ts`: `noteOutcome` after a hand gesture is seen (ran, does nothing here, stopped).
- Reliability: `miss` and `near` counters, `noteMiss`, `recordMiss`; the hub badge title shows them.
- Voice (`gestureCommands.ts`, `voiceParse.ts` ops `doctor` and `miss`, `voiceRun.ts`): strict, only the 8 hand
  gestures; "that was a swipe" asks left or right; idioms like "you missed the point" fall through.
- UI (all lazy, loaded when the tab opens): `DoctorPanel.tsx`, `DoctorLive.tsx`, `DoctorPractice.tsx`, styles in
  `hub.css`; the hub's third tab "Gesture doctor" (also `hub:doctor` from voice).
- Cost: 0.03 ms a picture for the rules, the ring and a trained model together (measured in
  `tests/ui/gestureDoctor.test.mjs` on 1,320 pictures), against roughly 10–30 ms for MediaPipe's hand model, so
  the camera's checks a second should not change. Start-up JavaScript stays at 1494 KB.
- Tests: `tests/ui/gestureDoctor.test.mjs` (clips and capture, paths learn swipes and waves and reject noise,
  diagonal points learned, slow short swipes learned and kept only when better, the vote never loses a rules
  gesture, thresholds in bounds, near misses, why-reasons, cost), `tests/ui/gestureDoctorRun.test.mjs` (store,
  versions and rollback, the practice, the reliability miss counter, voice phrases),
  `tests/ui/gestureDoctorScreen.test.mjs` (the tab on the real screen).

## Needs the real camera

- The thresholds for "moving" (1.2 hand lengths a second), the reach radii and the 65% near-miss line were tuned on
  synthetic hands; real MediaPipe jitter on the NexiGo may need them adjusted (all in `traj.ts`, `poseModel.ts`,
  `runner.ts`).
- How well a voice label said 1–3 s after the gesture finds it in the ring (`pickSegment`).
- Whether a failed wave turning into "stop" happens in real use (the rules do it in the tests); if so, the doctor's
  model can't prevent it, only a rule change can.
- Before / after on the owner's own practice round.
