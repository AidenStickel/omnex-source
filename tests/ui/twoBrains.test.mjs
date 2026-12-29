// Fast Brain step 1, Task 3: fast brain first, smart brain for hard questions and when the fast one hands over.
// Run: node --test tests/ui/twoBrains.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { handoffState, HANDOFF, HANDOFF_RULE, isHandoff, pickBrain } from "../../src/lib/voice/v3/twoBrains.ts";

test("plain rules pick the brain", () => {
  assert.equal(pickBrain("what time is it in Tokyo", { followUp: false }), "fast");
  assert.equal(pickBrain("explain why the sky is blue in detail", { followUp: false }), "smart");
  assert.equal(pickBrain("write me a short poem about rain", { followUp: false }), "smart");
  assert.equal(pickBrain("how tall is the eiffel tower", { followUp: false }), "fast");
  assert.equal(pickBrain("and what about paris", { followUp: true }), "smart", "a follow-up to a smart answer");
  assert.equal(pickBrain(Array.from({ length: 19 }, () => "word").join(" "), { followUp: false }), "smart");
});

test("a fast answer of exactly [[SMART]] hands over; a real answer doesn't", () => {
  assert.equal(isHandoff(HANDOFF), true);
  assert.equal(isHandoff(" [[smart]] "), true);
  assert.equal(isHandoff("Tokyo is 17 hours ahead."), false);
  assert.ok(HANDOFF_RULE.includes(HANDOFF));
});

test("while streaming: wait on a possible start, decide as soon as it's clear", () => {
  assert.equal(handoffState(""), "wait");
  assert.equal(handoffState("[["), "wait");
  assert.equal(handoffState("[[SMA"), "wait");
  assert.equal(handoffState("[[SMART]]"), "yes");
  assert.equal(handoffState("Sure"), "no");
  assert.equal(handoffState("<think></think>[[SMART]]"), "yes");
});
