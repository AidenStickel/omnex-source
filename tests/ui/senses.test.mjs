// N207: local eyes and voice. The microphone state is said plainly, missing pieces are listed in order,
// and pictures are checked before they are read.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { micOn, missing, phaseLabel, pictureProblem, timingLine, visionLine } from "../../src/lib/senses.ts";

const ready = { hearing: true, model: "lmstudio::qwen3.5-4b", modelError: null, vision: true, voice: "server", freeMemory: true };

test("the card says clearly when the microphone is on, and only while listening", () => {
  assert.equal(micOn("listening"), true);
  for (const p of ["idle", "thinking", "speaking", "looking"]) assert.equal(micOn(p), false, p);
  assert.match(phaseLabel("listening"), /^Microphone on/);
  assert.match(phaseLabel("thinking"), /^Microphone off/);
  assert.match(phaseLabel("idle"), /^Microphone off/);
});

test("nothing is missing when hearing, a home model and a voice are ready", () => {
  assert.deepEqual(missing(ready), []);
  assert.deepEqual(missing(null), []);
});

test("missing pieces come in the order to fix them, with the backend's own reason", () => {
  const m = missing({ ...ready, hearing: false, model: null, modelError: "Local eyes and voice only use a home model on this computer. Pick a local model.", voice: null });
  assert.equal(m.length, 3);
  assert.match(m[0], /whisper/);
  assert.match(m[1], /home model/);
  assert.match(m[2], /speech server|natural voice/);
});

test("timings read as one line; typed questions skip hearing", () => {
  assert.equal(timingLine({ hearMs: 800, thinkMs: 2100, speakMs: 1500 }), "Heard in 0.8 s, answered in 2.1 s, spoken in 1.5 s");
  assert.equal(timingLine({ hearMs: 0, thinkMs: 1000, speakMs: 500 }), "Answered in 1.0 s, spoken in 0.5 s");
});

test("a model without picture support is named as such", () => {
  assert.match(visionLine({ ...ready, vision: false }), /can't see pictures/);
  assert.match(visionLine(ready), /can see pictures/);
  assert.match(visionLine({ ...ready, vision: null }), /will try/);
  assert.equal(visionLine({ ...ready, model: null }), "");
});

test("pictures are checked for type and size before they are read", () => {
  assert.equal(pictureProblem({ type: "image/png", size: 1000 }), null);
  assert.match(pictureProblem({ type: "application/pdf", size: 1000 }), /PNG, JPEG/);
  assert.match(pictureProblem({ type: "image/jpeg", size: 21 * 1024 * 1024 }), /20 MB/);
});
