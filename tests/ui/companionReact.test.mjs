// Companion Part 1b: its reactions to other voice commands (screenshot flash, the timer sign, music, a hot PC).
// Run: node --test tests/ui
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { isHot, reactionFor } from "../../src/lib/companion/react.ts";
import { live, resetLive } from "../../src/lib/companion/live.ts";
import fs from "node:fs";

const st = (action, args = {}) => ({ action, args });
beforeEach(resetLive);

test("a timer becomes a sign it holds, and it waves when it rings", () => {
  const r = reactionFor(st("timer", { duration: "5 minutes" }), { say: "Timer set for 5 minutes." }, 1000);
  assert.deepEqual(r.tells, [{ op: "sign", arg: JSON.stringify({ endsAt: 301000, label: "Timer" }) }]);
  assert.deepEqual(r.rang, { secs: 300, text: "timer" });
  assert.deepEqual(reactionFor(st("reminder", { duration: "20 minutes", text: "stretch" }), { say: "ok" }).rang, { secs: 1200, text: "stretch" });
  assert.deepEqual(reactionFor(st("timers_cancel"), { say: "" }).tells, [{ op: "signoff" }]);
});

test("screenshot flash, music, volume, hot PC, napping", () => {
  assert.deepEqual(reactionFor(st("screenshot"), { say: "Saved." }).tells[0], { op: "flash" });
  assert.deepEqual(reactionFor(st("media", { op: "play" }), { say: "" }).tells, [{ op: "play", arg: "happy" }]);
  live.mode = "party";
  assert.deepEqual(reactionFor(st("media", { op: "play" }), { say: "" }).tells, [{ op: "dance", arg: undefined }]);
  assert.deepEqual(reactionFor(st("media", { op: "next" }), { say: "" }).tells, [{ op: "play", arg: "surprised" }]);
  assert.ok(isHot("The processor is at 95 percent, memory 8.0 of 16 gigabytes."));
  assert.ok(isHot("The processor is at 20 percent, memory 8.0 of 16 gigabytes, 84 degrees, disks have room."));
  assert.ok(!isHot("The processor is at 20 percent, 50 degrees."));
  assert.deepEqual(reactionFor(st("pc_status"), { say: "The processor is at 97 percent." }).tells, [{ op: "sweat" }]);
  assert.deepEqual(reactionFor(st("voice_sleep"), { say: "" }).tells, [{ op: "sleep" }]);
  assert.deepEqual(reactionFor(st("screenshot"), { say: "That didn't work: no screen" }).tells, [{ op: "play", arg: "worried" }]);
});

test("“my name is Sam” (remember_fact) also fills in what it calls you", () => {
  assert.equal(reactionFor(st("remember_fact", { key: "my name", value: "sam" }), { say: "ok" }).userName, "sam");
  assert.equal(reactionFor(st("remember_fact", { key: "my car", value: "red" }), { say: "ok" }).userName, undefined);
});

test("registry tells the companion about every step; start-up stays small", () => {
  const reg = fs.readFileSync(new URL("../../src/lib/voice/registry.ts", import.meta.url), "utf8");
  assert.match(reg, /ranHooks\.forEach\(\(f\) => f\(st, r\)\)/);
  const cat = fs.readFileSync(new URL("../../src/lib/voice/catalog.ts", import.meta.url), "utf8");
  assert.doesNotMatch(cat, /import .*companionCommands/, "the companion table loads after start-up");
  const vc = fs.readFileSync(new URL("../../src/components/VoiceControl.tsx", import.meta.url), "utf8");
  assert.match(vc, /import\("\.\.\/lib\/voice\/companionCommands"\)/);
});
