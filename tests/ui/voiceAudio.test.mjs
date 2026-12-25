// Voice control: voice-activity detection and resampling to 16 kHz for whisper.cpp.
// Run: node --test tests/ui
import { test } from "node:test";
import fs from "node:fs";
import assert from "node:assert/strict";
import { downsample, rms, Vad } from "../../src/lib/voice/audio.ts";

test("rms of silence is 0 and of a full-scale square wave is 1", () => {
  assert.equal(rms(new Float32Array(256)), 0);
  assert.equal(rms(Float32Array.from({ length: 256 }, (_, i) => (i % 2 ? 1 : -1))), 1);
});

test("downsample 48 kHz to 16 kHz keeps the duration", () => {
  const src = new Float32Array(48000).fill(0.5);
  const out = downsample(src, 48000, 16000);
  assert.equal(out.length, 16000);
  assert.ok(Math.abs(out[100] - 0.5) < 1e-6);
  // Same rate: unchanged copy.
  assert.equal(downsample(src, 16000, 16000).length, 48000);
});

test("VAD finds one utterance between silences", () => {
  const v = new Vad({ frameMs: 100, endSilenceMs: 500, minSpeechMs: 200, maxSpeechMs: 8000 });
  const events = [];
  let t = 0;
  const feed = (level, n) => { for (let i = 0; i < n; i++) { const e = v.push(level, (t += 100)); if (e !== "none") events.push(e); } };
  feed(0.002, 20); // room noise: learns the floor
  feed(0.08, 10); // speech
  feed(0.002, 8); // silence long enough to end
  assert.deepEqual(events, ["start", "end"]);
});

test("VAD ignores a click shorter than the minimum speech length", () => {
  const v = new Vad({ frameMs: 100, endSilenceMs: 500, minSpeechMs: 300, maxSpeechMs: 8000 });
  const events = [];
  let t = 0;
  const feed = (level, n) => { for (let i = 0; i < n; i++) { const e = v.push(level, (t += 100)); if (e !== "none") events.push(e); } };
  feed(0.002, 10);
  feed(0.2, 1);
  feed(0.002, 10);
  assert.ok(!events.includes("end"), events.join(","));
});

test("VAD cuts very long speech at the maximum length", () => {
  const v = new Vad({ frameMs: 100, endSilenceMs: 500, minSpeechMs: 200, maxSpeechMs: 1000 });
  const events = [];
  let t = 0;
  for (let i = 0; i < 10; i++) v.push(0.002, (t += 100));
  for (let i = 0; i < 30; i++) { const e = v.push(0.1, (t += 100)); if (e !== "none") events.push(e); }
  assert.ok(events.includes("end"));
});

test("with a starting noise guess, speech in the very first block still counts", () => {
  const v = new Vad({ frameMs: 100, endSilenceMs: 300, minSpeechMs: 200, maxSpeechMs: 8000, initialFloor: 0.003 });
  let t = 0;
  assert.equal(v.push(0.1, (t += 100)), "start");
  v.push(0.1, (t += 100));
  v.push(0.1, (t += 100));
  let ev = "none";
  for (let i = 0; i < 4 && ev === "none"; i++) ev = v.push(0.002, (t += 100));
  assert.equal(ev, "end");
});

test("retime changes pauses but keeps the learned room level", () => {
  const v = new Vad({ frameMs: 100, endSilenceMs: 300, minSpeechMs: 100, maxSpeechMs: 8000, initialFloor: 0.003 });
  v.retime({ endSilenceMs: 1000 });
  let t = 0;
  v.push(0.1, (t += 100));
  const evs = [];
  for (let i = 0; i < 6; i++) evs.push(v.push(0.002, (t += 100)));
  assert.ok(!evs.includes("end"), "a 600 ms pause doesn't end a command any more");
});

test("VAD adapts to a noisy room instead of hearing speech forever", () => {
  const v = new Vad({ frameMs: 100, endSilenceMs: 500, minSpeechMs: 200, maxSpeechMs: 8000 });
  let t = 0;
  let starts = 0;
  for (let i = 0; i < 200; i++) if (v.push(0.03, (t += 100)) === "start") starts++;
  assert.ok(starts <= 1, `steady fan noise started ${starts} utterances`);
});

test("a timing change during a sentence keeps listening to it, so the sentence can end (2026-12-25)", () => {
  // The bug: speech started, the controller changed the timing with retime(), which reset the detector, so
  // every sentence started again and again and never reached speech recognition (314 starts, 0 ends in 20 s).
  const vad = new Vad({ frameMs: 40, endSilenceMs: 400, minSpeechMs: 200, maxSpeechMs: 5000, initialFloor: 0.002 });
  let t = 0;
  const push = (lvl) => vad.push(lvl, (t += 40));
  assert.equal(push(0.1), "start");
  vad.setTiming({ endSilenceMs: 250 });
  assert.equal(vad.active, true, "still listening to the same sentence");
  const evs = [];
  for (let i = 0; i < 10; i++) evs.push(push(0.1));
  for (let i = 0; i < 10; i++) evs.push(push(0.001));
  assert.ok(evs.includes("end"), "the sentence ends");
  assert.ok(!evs.includes("start"), "and never starts over");
  const ctl = fs.readFileSync(new URL("../../src/lib/voice/controller.ts", import.meta.url), "utf8");
  const live = ctl.slice(ctl.indexOf("private startLive("), ctl.indexOf("private startLive(") + 1200);
  assert.doesNotMatch(live, /vad\?\.retime\(/, "startLive never resets the sentence it is listening to");
});
