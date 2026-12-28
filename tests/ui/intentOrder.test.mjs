// "Understand any wording": where the model step sits. Fixed phrases, corrections, learned phrasings and small talk
// never reach it; it runs before "Did you mean …?", "I don't have that command" and the chat brain for requests;
// with no answer everything stays as it was. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { simDeps } from "../../scripts/understanding-score.mjs";
import { intentGate, simulate } from "../../src/lib/voice/intent/order.ts";

const lightsOn = { kind: "run", steps: [{ action: "argus_control", args: { op: "rgb_on" } }], phrase: "lights on", via: "understood" };
/** A model step that records what it was asked and always answers `a`. */
function spy(a) {
  const seen = [];
  const fn = async (t) => (seen.push(t), a);
  return { fn, seen };
}

test("the gate: only sentences nothing ran; chat-bound ones only when they sound like a request", () => {
  const none = { kind: "none", suggestions: [] };
  assert.equal(intentGate({ kind: "command" }, { kind: "run", steps: [], via: "built-in", text: "" }, true), false);
  assert.equal(intentGate({ kind: "command" }, { kind: "correction", meant: "x" }, true), false);
  assert.equal(intentGate({ kind: "unclear" }, none, false), true);
  assert.equal(intentGate({ kind: "command" }, { kind: "ask", candidate: "x", steps: [], question: "" }, false), true);
  assert.equal(intentGate({ kind: "chat", more: false }, none, true), true);
  assert.equal(intentGate({ kind: "chat", more: false }, none, false), false);
  assert.equal(intentGate({ kind: "chat", more: true }, none, true), false);
  assert.equal(intentGate({ kind: "small", intent: "thanks" }, none, true), false);
  assert.equal(intentGate({ kind: "command" }, { kind: "none", suggestions: [], reply: "Done" }, true), false);
});

test("fixed phrases and small talk never reach the model", async () => {
  const s = spy(lightsOn);
  const deps = await simDeps(s.fn);
  for (const t of ["volume up", "open notepad", "pause the music", "thank you argus", "hello", "who are you"]) await simulate(t, deps);
  assert.deepEqual(s.seen, []);
  assert.equal((await simulate("volume up", deps)).steps[0].action, "volume");
  assert.equal((await simulate("thanks buddy", deps)).kind, "small");
});

test("the model runs before “Did you mean …?” and before the chat brain for requests", async () => {
  const s = spy(lightsOn);
  const deps = await simDeps(s.fn);
  // A near miss: today "Did you mean …?"; with an answer, it runs.
  const near = await simulate("record a video of me", deps);
  assert.equal(near.kind, "action");
  // Chat-bound but a request ("I can't see anything").
  const req = await simulate("i can't see anything", deps);
  assert.equal(req.kind, "action");
  assert.deepEqual(req.steps[0], { action: "argus_control", args: { op: "rgb_on" } });
  assert.ok(s.seen.includes("i can't see anything"));
  // After a greeting, the rest is a request of its own.
  assert.equal((await simulate("hey august turn on the lights", deps)).kind, "action");
});

test("no answer (offline, slow, unsure) keeps today's behavior exactly", async () => {
  const off = await simDeps(async () => null);
  const rules = await simDeps(null);
  for (const t of ["record a video of me", "i can't see anything", "make it brighter in here", "uh", "why is the sky blue", "open notepad"]) assert.deepEqual(await simulate(t, off), await simulate(t, rules), t);
});

test("the model saying chat sends an unclear sentence to the brain; noise stays nothing", async () => {
  const deps = await simDeps(async () => ({ kind: "chat" }));
  assert.equal((await simulate("make the lamp thing happier", deps)).kind, "chat");
  const n = await simDeps(async () => ({ kind: "none" }));
  assert.equal((await simulate("make the lamp thing happier", n)).kind, "none");
});
