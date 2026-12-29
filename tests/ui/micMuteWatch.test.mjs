// Muted-mic warning (owner, 2026-12-28: the Yeti's front button mutes it without Windows or Omnex knowing; twice
// it sent pure digital silence and Argus couldn't hear). A real microphone always picks up a little room noise, so
// seconds of exact zeros mean it is muted at the mic itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SilenceWatch, muteHint } from "../../src/lib/voice/v3/muteWatch.ts";

const RATE = 16000;
const frame = (v) => new Float32Array(1600).fill(v); // 100 ms
const noise = () => Float32Array.from({ length: 1600 }, () => (Math.random() - 0.5) * 0.002); // quiet room

test("seconds of exact zeros report muted once; a quiet room never does", () => {
  const w = new SilenceWatch();
  const out = [];
  for (let i = 0; i < 60; i++) out.push(w.push(noise(), RATE)); // 6 s of a quiet room
  assert.ok(out.every((x) => x === null), "room noise is not muted");
  for (let i = 0; i < 39; i++) assert.equal(w.push(frame(0), RATE), null, "under 4 s of zeros: not yet");
  assert.equal(w.push(frame(0), RATE), "muted");
  for (let i = 0; i < 30; i++) assert.equal(w.push(frame(0), RATE), null, "said once per mute");
});

test("sound coming back reports back once, then a new mute can be reported again", () => {
  const w = new SilenceWatch();
  for (let i = 0; i < 40; i++) w.push(frame(0), RATE);
  assert.equal(w.push(noise(), RATE), null, "one frame is not enough");
  assert.equal(w.push(noise(), RATE), "back");
  for (let i = 0; i < 39; i++) w.push(frame(0), RATE);
  assert.equal(w.push(frame(0), RATE), "muted");
});

test("the hint names the Yeti's front button, or a general mute switch", () => {
  assert.match(muteHint("Microphone (Yeti Stereo Microphone) (046d:0ab7)"), /Yeti.*front button/i);
  assert.match(muteHint("Microphone (NexiGo N930AF FHD webcam Audio)"), /mute switch/i);
  assert.match(muteHint(""), /mute switch/i);
});
