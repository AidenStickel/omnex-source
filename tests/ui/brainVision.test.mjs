// Argus brain part 2, Task 2: the local vision fallback, with a mock model.
// Run: node --test tests/ui/brainVision.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanAnswer, visionOps, whereWords } from "../../src/lib/argus/brain/vision.ts";
import { allAbilities } from "../../src/lib/argus/brain/generated.ts";
import { stableAbilities } from "../../src/lib/argus/brain/pick.ts";

const fixture = { answer: "<think>hmm</think>The **error** says: Disk full. Free some space. Then retry. And more.", ms: 2340, place: "card" };

test("look_at_screen answers from the picture, short and clean, with its source", async () => {
  const asked = [];
  const ops = visionOps({ look: async (q, whole) => (asked.push([q, whole]), fixture), find: async () => ({ found: false, x: 0, y: 0 }) }, true);
  const r = await ops.look_at_screen({ question: "what does the error say", area: "screen" });
  assert.deepEqual(asked, [["what does the error say", true]]);
  assert.ok(r.ok);
  assert.equal(r.spoken, "The error says: Disk full. Free some space. Then retry.");
  assert.match(r.say, /source: vision, 2\.3 s/);
  assert.equal(r.panel.id, "brain-vision");
  await ops.look_at_screen({});
  assert.deepEqual(asked[1], ["What is on the screen?", false], "the window in front by default");
});

test("find_on_screen gives a point that says it came from vision", async () => {
  const ops = visionOps({ look: async () => fixture, find: async () => ({ found: true, x: 1800, y: 120, rect: [0, 0, 1920, 1080] }) }, true);
  const r = await ops.find_on_screen({ description: "the settings gear" });
  assert.ok(r.ok);
  assert.equal(r.data.source, "vision");
  assert.match(r.say, /near the top right/);
  const none = visionOps({ look: async () => fixture, find: async () => ({ found: false, x: 0, y: 0 }) }, true);
  assert.equal((await none.find_on_screen({ description: "a unicorn" })).ok, false);
});

test("off means off: no picture is taken", async () => {
  let calls = 0;
  const ops = visionOps({ look: async () => (calls++, fixture), find: async () => (calls++, { found: true, x: 1, y: 1 }) }, false);
  assert.equal((await ops.look_at_screen({ question: "x" })).ok, false);
  assert.equal((await ops.find_on_screen({ description: "x" })).ok, false);
  assert.equal(calls, 0);
});

test("words for where a point is, and answers cleaned for speech", () => {
  const r = [0, 0, 900, 900];
  assert.equal(whereWords(450, 450, r), "in the middle");
  assert.equal(whereWords(50, 850, r), "near the bottom left");
  assert.equal(whereWords(50, 450, r), "near the left");
  assert.equal(whereWords(450, 50, r), "near the top");
  assert.equal(cleanAnswer(""), "I couldn't make that out.");
  assert.equal(cleanAnswer("Just text without a stop"), "Just text without a stop");
});

test("look_at_screen is in the fixed list; find_on_screen is reachable by name", () => {
  const all = allAbilities();
  assert.ok(stableAbilities(all).some((a) => a.name === "look_at_screen"));
  const f = all.find((a) => a.name === "find_on_screen");
  assert.ok(f && f.risk === "safe");
});
