// Quiet hours (owner, 2026-12-28: Argus flickers and stutters while he talks): during quiet hours the brain
// says "sleep" on every tick, so a reply woke him only briefly and every pause between sentences put him back
// to sleep and replayed his boot-up. Voice activity now keeps him awake until a grace period after it ends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { voiceWakeUntil } from "../../src/lib/companion/voiceWake.ts";

test("talking, listening and thinking keep him awake for the grace period after they end", () => {
  assert.equal(voiceWakeUntil("talking", 1000, 0, 30000), 31000);
  assert.equal(voiceWakeUntil("listening", 5000, 31000, 30000), 35000);
  assert.equal(voiceWakeUntil("thinking", 5000, 0, 30000), 35000);
});

test("idle or off never extends it, and a longer wake (mouse, 'wake up') is kept", () => {
  assert.equal(voiceWakeUntil("idle", 9000, 31000, 30000), 31000);
  assert.equal(voiceWakeUntil("off", 9000, 0, 30000), 0);
  assert.equal(voiceWakeUntil("talking", 1000, 300000, 30000), 300000);
});

test("a pause between sentences inside the grace stays awake", () => {
  let until = voiceWakeUntil("talking", 0, 0, 30000);
  until = voiceWakeUntil("idle", 4000, until, 30000); // a 4 s gap while the next sentence is made
  assert.ok(4000 < until, "still awake during the gap");
});
