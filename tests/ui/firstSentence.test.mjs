// Fast Brain step 1, Task 4: speak while writing. The first piece goes when a 4+ word clause ends (or at 60
// characters); later pieces are whole sentences up to 220 characters; abbreviations and numbers never split.
// Run: node --test tests/ui/firstSentence.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextSpeakable, Speakable } from "../../src/lib/voice/v3/firstSentence.ts";

const stream = (text, size = 3) => {
  const sp = new Speakable();
  const out = [];
  const when = [];
  for (let i = 0; i < text.length; i += size) {
    for (const s of sp.push(text.slice(i, i + size))) out.push(s), when.push(i + size);
  }
  out.push(...sp.end());
  return { out, when };
};

test("“Sure, Tokyo is 17 hours ahead” goes first, not before its clause ends", () => {
  const text = "Sure, Tokyo is 17 hours ahead. It's 9 AM there on Tuesday.";
  const { out, when } = stream(text);
  assert.equal(out[0], "Sure, Tokyo is 17 hours ahead.");
  assert.ok(when[0] >= text.indexOf("ahead.") + "ahead. ".length - 3, `too early: ${when[0]}`);
  assert.deepEqual(out, ["Sure, Tokyo is 17 hours ahead.", "It's 9 AM there on Tuesday."]);
  assert.equal(nextSpeakable("Sure, Tokyo", true), null, "“Sure,” alone is too short a clause");
});

test("a long first clause ends at its comma", () => {
  assert.deepEqual(nextSpeakable("Well, the short answer is yes, but it depends", true), { say: "Well, the short answer is yes,", rest: " but it depends" });
});

test("no punctuation for 60 characters: the first piece goes at a word break", () => {
  const r = nextSpeakable("The quick brown fox jumps over the lazy dog and keeps running far awa", true);
  assert.ok(r && r.say.length >= 40 && !r.say.endsWith(" "), JSON.stringify(r));
  assert.equal(r.rest.trim(), "awa");
});

test("abbreviations and numbers don't split", () => {
  assert.deepEqual(stream("Dr. Smith said version 3.5 is out. It works.").out, ["Dr. Smith said version 3.5 is out.", "It works."]);
  assert.deepEqual(stream("Use e.g. the blue one. Then wait.").out, ["Use e.g. the blue one.", "Then wait."]);
});

test("later pieces join whole sentences up to 220 characters", () => {
  const r = nextSpeakable("One. Two. Three. Four", false);
  assert.deepEqual(r, { say: "One. Two. Three.", rest: " Four" });
  const long = `${"A".repeat(150)}. ${"B".repeat(100)}. C.`;
  assert.equal(nextSpeakable(long + " ", false).say, `${"A".repeat(150)}.`);
  assert.equal(nextSpeakable("no end yet", false), null);
});

test("thinking blocks are left out", () => {
  assert.deepEqual(stream("<think>hmm, let me see. ok</think>Paris is the capital of France. Yes.").out, ["Paris is the capital of France.", "Yes."]);
});
