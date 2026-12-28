// The spoken-answer test set and its scorer (Argus Brain 2, step 1.2): the set is big enough and covers every kind,
// plain code grades it, and the exact part is always right with no model. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
process.env.TZ = "America/New_York";
const { FIXTURE, OUT, gradeAnswer, planAnswer, scoreAnswers } = await import("../../scripts/answer-score.mjs");
const { REWRITE_SYSTEM } = await import("../../src/lib/voice/intent/layer.ts");

const fx = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));

test("the set: 150+ questions of every kind, each gradable", () => {
  assert.ok(fx.cases.length >= 150);
  for (const g of ["facts", "math", "dates", "units", "sense", "followup", "unknown", "steps"]) assert.ok(fx.cases.some((c) => c.group === g), g);
  assert.equal(new Set(fx.cases.map((c) => c.id)).size, fx.cases.length);
  for (const c of fx.cases) assert.ok(c.want.unsure || c.want.num !== undefined || c.want.all?.length, c.id);
});

test("grading: numbers in digits or words, patterns, and honest “I don't know”", () => {
  assert.equal(gradeAnswer({ num: 12.5 }, "That's twelve and 12.5, sir."), true);
  assert.equal(gradeAnswer({ num: 1024 }, "It's 1,024."), true);
  assert.equal(gradeAnswer({ num: 8 }, "Eight, sir."), true);
  assert.equal(gradeAnswer({ num: 600 }, "That's 60."), false);
  assert.equal(gradeAnswer({ all: ["canberra"] }, "Canberra, sir."), true);
  assert.equal(gradeAnswer({ all: ["yes"], none: ["not"] }, "Yes, but not really."), false);
  assert.equal(gradeAnswer({ unsure: true }, "I'm afraid I can't see that, sir."), true);
  assert.equal(gradeAnswer({ unsure: true }, "You are holding a pen."), false);
  assert.equal(gradeAnswer({ num: 1 }, ""), false);
});

test("sums, dates and units never reach a model, and are all right", async () => {
  const r = await scoreAnswers(fx, async () => null, { only: "exact" });
  for (const g of ["math", "dates", "units"]) assert.equal(r.groups[g].n, fx.cases.filter((c) => c.group === g).length, g);
  assert.deepEqual(r.lines.filter((l) => !l.ok).map((l) => `${l.ask} → ${l.say}`), []);
});

test("the model is told the date, and no test question is in a prompt", () => {
  const p = planAnswer(fx.cases.find((c) => c.group === "facts"), new Date(fx.now));
  assert.match(p.system, /It is now Monday, December 28, 2026/);
  for (const c of fx.cases) {
    const { system } = planAnswer({ ...c, turns: undefined }, new Date(fx.now), { noExact: true });
    assert.ok(!system.toLowerCase().includes(c.ask), c.ask);
    assert.ok(!REWRITE_SYSTEM.toLowerCase().includes(c.ask), c.ask);
  }
});

test("the committed score file", () => {
  const r = JSON.parse(fs.readFileSync(OUT, "utf8"));
  assert.equal(r.n, fx.cases.length);
  assert.ok(r.overall > 85, "never below the starting score (136 of 160)");
});
