// Fast Brain step 1, Task 6 and the owner's #1 voice problem: talking over Argus stops him; his own voice coming back
// through the speakers never counts as the owner. Run: node --test tests/ui/bargeIn.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { BargeWatch, bargeIn, echoDb, inEchoWindow, ownWords, toDb } from "../../src/lib/voice/v3/bargeIn.ts";

test("the rule: 8 dB over the echo for 180 ms, only while he speaks", () => {
  assert.equal(bargeIn({ speaking: true, micLevelDb: -30, echoLevelDb: -30, msAbove: 500 }), false, "echo only");
  assert.equal(bargeIn({ speaking: true, micLevelDb: -20, echoLevelDb: -30, msAbove: 200 }), true, "owner 10 dB over for 200 ms");
  assert.equal(bargeIn({ speaking: true, micLevelDb: -20, echoLevelDb: -30, msAbove: 100 }), false, "too short (a click)");
  assert.equal(bargeIn({ speaking: false, micLevelDb: -10, echoLevelDb: -30, msAbove: 900 }), false, "not speaking");
});

test("frame by frame: his echo never stops him; the owner talking over him does, within 200 ms", () => {
  const w = new BargeWatch();
  let t = 0;
  // His own voice leaking back at full speech level, for two seconds.
  for (let i = 0; i < 100; i++) assert.equal(w.push(0.035, 1, (t += 20)), false);
  // The owner speaks over him, about 10 dB louder than the echo.
  let stopped = -1;
  for (let i = 0; i < 20 && stopped < 0; i++) if (w.push(0.035 * 3.3, 1, (t += 20))) stopped = i;
  assert.ok(stopped >= 0 && (stopped + 1) * 20 <= 200, `stopped after ${(stopped + 1) * 20} ms`);
  assert.ok(toDb(0.035 * 3.3) - echoDb(1) >= 8);
});

test("his own sentence coming back through the mic is ignored; the owner's words are not", () => {
  const said = ["The weather today is sunny with a high of seventy two.", "Anything else, sir?"];
  assert.equal(ownWords("the weather today is sunny", said), true);
  assert.equal(ownWords("Whether today is sunny with a high of 72", said), true, "near spellings count");
  assert.equal(ownWords("anything else sir", said), true);
  assert.equal(ownWords("open spotify", said), false);
  assert.equal(ownWords("hey argus what time is it", said), false);
  assert.equal(ownWords("", said), false);
});

test("the echo window: while speaking and 400 ms after", () => {
  assert.equal(inEchoWindow(true, 0, 5000), true);
  assert.equal(inEchoWindow(false, 5000, 5300), true);
  assert.equal(inEchoWindow(false, 5000, 5500), false);
  assert.equal(inEchoWindow(false, 0, 5500), false);
});
