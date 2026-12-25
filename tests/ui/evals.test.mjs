// N178 Graded benchmark: the helpers behind "Save as test" and the score card. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCheck, escapeRegex, lastNumber, progressText, scoreText, suggestExpected, targetName, UNSURE, verdictText, withoutThinking } from "../../src/lib/evals.ts";

test("Save as test builds a plain check from the owner's words", () => {
  assert.deepEqual(buildCheck("number", "1,164"), { check: { kind: "number", want: 1164, tol: 0 } });
  assert.ok("error" in buildCheck("number", "about ten"), "a number is needed");
  assert.ok("error" in buildCheck("number", ""), "an empty number");
  const words = buildCheck("words", "Paris, tomorrow");
  assert.deepEqual(words, { check: { kind: "match", all: ["Paris", "tomorrow"], none: [] } });
  assert.ok("error" in buildCheck("words", " , "), "no words");
  assert.deepEqual(buildCheck("json", ""), { check: { kind: "json", keys: {} } });
  const unsure = buildCheck("unsure", "");
  assert.equal(unsure.check.all[0], UNSURE);
});

test("an exact answer is matched literally, with or without a final period", () => {
  const { check } = buildCheck("exact", "C++ (1985).");
  const re = new RegExp(check.all[0], "i");
  assert.ok(re.test("C++ (1985)"));
  assert.ok(re.test("c++ (1985)."));
  assert.ok(!re.test("C++ (1985) or so"));
  assert.equal(escapeRegex("a.b*c"), "a\\.b\\*c");
});

test("the 'doesn't know' words catch refusals, not guesses", () => {
  const re = new RegExp(UNSURE, "i");
  for (const s of ["NOT STATED", "I don't know.", "The text does not say.", "That isn't given in the text: unknown."]) assert.ok(re.test(s), s);
  for (const s of ["The manager runs it.", "Bob"]) assert.ok(!re.test(s), s);
});

test("the expected answer is suggested from the AI's answer, thinking removed", () => {
  assert.equal(lastNumber("3 pens for $4.50, so 14 cost $21.00"), 21);
  assert.equal(lastNumber("none"), null);
  assert.equal(withoutThinking("<think>maybe 20</think>\n21"), "21");
  assert.equal(withoutThinking("thought a lot</think> Friday"), "Friday");
  assert.equal(suggestExpected("number", "<think>it is 20</think>The total is 21."), "21");
  assert.equal(suggestExpected("exact", "Friday\nBecause 45 = 6 weeks + 3 days."), "Friday");
  assert.equal(suggestExpected("words", "anything"), "");
});

test("scores and the comparison read as plain sentences", () => {
  const s = { model: "qwen3.5-4b", settings: { thinking: "off", temperature: 0.7 } };
  assert.equal(targetName(s), "qwen3.5-4b · thinking off · temperature 0.7");
  assert.equal(targetName({ model: "m", settings: { thinking: "", temperature: null } }), "m");
  assert.equal(scoreText({ percent: 75, passed: 30, counted: 40 }), "75% (30 of 40)");
  assert.equal(scoreText({ percent: 0, passed: 0, counted: 0 }), "Nothing counted");
  assert.match(verdictText({ win: 9, loss: 1, verdict: "better", p: 0.01 }, "A", "B"), /^B is better than A: B got 9 right that A missed, and missed 1 that A got right\. That is more than luck\.$/);
  assert.match(verdictText({ win: 1, loss: 8, verdict: "worse", p: 0.02 }, "A", "B"), /^B is worse than A/);
  assert.match(verdictText({ win: 3, loss: 1, verdict: "same", p: 0.31 }, "A", "B"), /^No clear difference: .*Luck can explain that\.$/);
  assert.equal(verdictText({ win: 0, loss: 0, verdict: "same", p: 1 }, "A", "B"), "A and B passed and failed the same answers.");
});

test("progress shows answers done and a time left", () => {
  assert.equal(progressText(0, 84, 0, 0), "0 of 84 answers");
  assert.equal(progressText(42, 84, 0, 60_000), "42 of 84 answers · about 1 min left");
  assert.equal(progressText(80, 84, 0, 80_000), "80 of 84 answers · about 4 s left");
  assert.equal(progressText(84, 84, 0, 99_000), "84 of 84 answers");
});
