// Fast Brain step 1, Task 0: never silent. When nothing understood a request, Argus says what he heard and offers
// 2–3 likely commands as one short question. Run: node --test tests/ui/voiceOffer.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { offerOptions, offerQuestion, worthOffering } from "../../src/lib/voice/v3/offer.ts";
import { matchChoice } from "../../src/lib/voice/v3/choice.ts";

test("one short question with what was heard and the choices", () => {
  assert.equal(offerQuestion("arrange my windows.", ["open settings", "whats new"]), "I heard “arrange my windows”. Did you mean open settings, or whats new?");
  assert.equal(offerQuestion("x y", ["a", "b", "c", "d"]), "I heard “x y”. Did you mean a, b, or c?");
});

test("only for a real request with two or more choices", () => {
  assert.equal(worthOffering("on.", ["a", "b"]), false);
  assert.equal(worthOffering("arrange my windows", ["a"]), false);
  assert.equal(worthOffering("arrange my windows", ["a", "b"]), true);
  assert.equal(worthOffering("Tai Pillow", ["help", "open settings", "new chat"]), false, "only the stand-in ideas");
});

test("answers: the words, an ordinal, a number, or no", () => {
  const o = offerOptions(["open settings", "whats new", "new chat"]);
  assert.equal(matchChoice("open settings", o), "c0");
  assert.equal(matchChoice("the second one", o), "c1");
  assert.equal(matchChoice("number three", o), "c2");
  assert.equal(matchChoice("no", o), "no");
  assert.equal(matchChoice("never mind", o), "no");
  assert.equal(matchChoice("play some jazz", o), null);
});
