// Tune everything: camera tracking (Camera Part 4, docs/superpowers/specs/2026-12-26-camera.md, "Part 4"). The
// fine-grained knobs of hand tracking, the air pen, the sign vote, the drawing recognizer, rock paper scissors'
// read at "shoot", calibration and the auto-improver. The owner-facing choices (pen down sign, tracking speed,
// smoothing, auto-improve, storage) are normal Camera settings (track/trackSettings.ts). When the auto-improver has
// retuned, its values replace the nearest-match and pen ones below unless "Use what it learned" is off.
import { tuneDefs } from "../tuneKit.ts";

const t = tuneDefs("Camera tracking");

export const DEFS = [
  t.on("track.useTuned", "Use what the auto-improver learned", "On: the retuned sign, count and pen values replace the ones below. Off: always these.", true),
  t.num("track.euro.dCutoff", "Speed estimate smoothing", "One-Euro's cutoff for the speed estimate (Hz). Lower = calmer speed, a little slower to react.", 1, 0.2, 5, 0.1, "Hz"),
  t.num("track.gate", "Same-hand jump limit", "Largest jump between two pictures (in palm sizes) that still counts as the same hand.", 3, 0.5, 6, 0.1, "×"),
  t.num("track.predictDamp", "Gap fill follow-through", "How far a lost hand keeps moving the way it went while it's filled in (0 = it stops).", 0.6, 0, 1, 0.05, "×"),
  t.num("track.model.minHand", "Hand detection confidence", "How sure the hand model must be to find a new hand. Lower finds hands in poor light but sees more false hands.", 0.5, 0.2, 0.9, 0.05, ""),
  t.num("track.model.minTrack", "Hand tracking confidence", "How sure it must be to keep following a hand.", 0.5, 0.2, 0.9, 0.05, ""),
  t.num("track.pen.onHi", "Pen down: index-up score", "Index up minus the most-raised other finger, needed to put the pen down (−1..1).", 0.55, -1, 1, 0.05, ""),
  t.num("track.pen.offLo", "Pen up: index-up score", "The pen lifts when the score drops below this (keep it under the pen-down score).", 0.3, -1, 1, 0.05, ""),
  t.num("track.pen.pinchOn", "Pinch pen down distance", "Thumb–index distance that puts the pinch pen down (palm sizes).", 0.3, 0.05, 1, 0.01, ""),
  t.num("track.pen.pinchOff", "Pinch pen up distance", "Thumb–index distance that lifts the pinch pen.", 0.48, 0.05, 1, 0.01, ""),
  t.ms("track.pen.downMs", "Pen down wait", "The pen-down sign must hold this long to start a stroke.", 50, 0, 500, 10),
  t.ms("track.pen.upMs", "Pen up wait", "The pen-down sign must be gone this long to end a stroke (stops strokes breaking).", 160, 0, 800, 10),
  t.num("track.vote.enter", "Sign vote to start", "Share of recent pictures a new sign needs before it counts.", 0.6, 0.3, 1, 0.05, "odds"),
  t.num("track.vote.stay", "Sign vote to stay", "Share a sign needs to keep counting (lower = steadier, slower to let go).", 0.4, 0.1, 0.9, 0.05, "odds"),
  t.ms("track.count.holdMs", "Finger count hold", "How long a finger count is voted over before it counts (finger math, \"pick 3\").", 500, 150, 1500, 50),
  t.num("track.knn.k", "Sign matches compared", "How many nearest examples vote on a sign or count.", 5, 1, 15, 1, ""),
  t.num("track.knn.reject", "Unknown-shape distance", "A hand farther than this from every example is \"other\" (higher = forces a sign more often).", 0.3, 0.05, 2, 0.05, ""),
  t.num("track.knn.userBoost", "Your examples count", "How many times one of your own examples counts against a built-in one.", 2, 0.5, 20, 0.5, "×"),
  t.num("track.gestureW", "Hand-sign model weight", "How much MediaPipe's hand-sign model counts against the nearest match (0 = ignore it).", 0.4, 0, 1, 0.05, "odds"),
  t.num("track.draw.minScore", "Drawing: least match", "A drawing must match at least this well to count as what was asked for.", 0.3, 0, 1, 0.05, "odds"),
  t.num("track.draw.cmdMin", "Air command: least match", "An air command must match at least this well to run.", 0.45, 0, 1, 0.05, "odds"),
  t.num("track.draw.cornerW", "Drawing: corner weight", "How much a different number of sharp corners counts (keeps a wobbly square from being a circle).", 0.18, 0, 0.6, 0.02, ""),
  t.num("track.draw.scale", "Drawing: score falloff", "Distance at which a drawing's match score reaches zero (higher = more forgiving scores).", 0.32, 0.1, 0.8, 0.02, ""),
  t.ms("track.rps.windowMs", "Rock paper scissors: read window", "How long after \"shoot\" your throw is read.", 900, 300, 2000, 50),
  t.ms("track.rps.stillMs", "Rock paper scissors: settle time", "Your hand must be still this long for an early read.", 150, 50, 600, 10),
  t.num("track.rps.need", "Rock paper scissors: agreement", "Share of the settled pictures that must agree on the throw.", 0.7, 0.4, 1, 0.05, "odds"),
  t.ms("track.calib.signMs", "Calibration: time per sign", "How long \"Teach me your hand\" watches each sign.", 1300, 600, 4000, 100),
  t.secs("track.calib.stepS", "Calibration: wait per step", "How long a step waits for your hand before it moves on.", 6, 2, 20, 1),
  t.num("track.hard.margin", "Hard case margin", "A sign this close to a tie is a hard case the AI helper may label.", 0.15, 0, 0.6, 0.01, ""),
  t.secs("track.hard.everyS", "Hard cases at most every", "Least time between two saved hard cases.", 20, 5, 600, 5),
  t.num("track.nightly.idleMin", "Nightly retune: idle minutes", "Minutes nobody touched the PC before the nightly retune may run outside the night hours.", 20, 5, 240, 5, "min"),
];
