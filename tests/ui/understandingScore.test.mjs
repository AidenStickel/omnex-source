// The understanding test set and its scorer (fix 5): at least 200 real-world phrasings over every area, each with
// the expected outcome; the scorer runs them through the real path and grades them with no model calls. Here the
// model is mocked. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { FIXTURE, OUT, grade, loadEnv, score, scorerIntent, stepOk } from "../../scripts/understanding-score.mjs";
import { REWRITE_SYSTEM } from "../../src/lib/voice/intent/layer.ts";

const fx = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
const env = await loadEnv();

test("the set: 200+ phrasings over every area, each with an expected outcome", () => {
  assert.ok(fx.cases.length >= 200, `${fx.cases.length}`);
  const areas = new Set(fx.cases.map((c) => c.area));
  for (const a of ["apps", "media", "volume", "lights", "protocols", "camera", "gestures", "companion", "monitors", "timers", "briefings", "questions", "smalltalk", "noise", "mishear"]) assert.ok(areas.has(a), a);
  for (const c of fx.cases) {
    assert.ok(typeof c.say === "string" && c.say.length, JSON.stringify(c));
    assert.ok(["chat", "small", "none"].includes(c.expect) || c.expect.action || c.expect.any?.length, c.say);
  }
  assert.equal(new Set(fx.cases.map((c) => c.say)).size, fx.cases.length, "no duplicates");
});

test("every expected action is what its built-in phrase really runs", () => {
  for (const c of fx.cases) {
    if (typeof c.expect === "string") continue;
    for (const w of c.expect.any ?? [c.expect]) assert.ok(stepOk(w, env.C.matchCommand(w.like)), `${c.say}: "${w.like}"`);
  }
});

test("grading: actions by action and key details; chat, small talk and noise by kind", () => {
  const timer = { action: "timer", args: { duration: "5 minutes" } };
  assert.equal(grade(timer, { kind: "action", steps: [{ action: "timer", args: { duration: "5 minutes", label: "" } }], via: "" }), true);
  assert.equal(grade(timer, { kind: "action", steps: [{ action: "timer", args: { duration: "10 minutes" } }], via: "" }), false);
  assert.equal(grade(timer, { kind: "ask", candidate: "x", steps: [] }), false);
  assert.equal(grade({ action: "reminder", args: { text: "check the oven" } }, { kind: "action", steps: [{ action: "reminder", args: { text: "check oven" } }], via: "" }), true);
  assert.equal(grade("chat", { kind: "chat" }), true);
  assert.equal(grade("small", { kind: "chat" }), false);
  assert.equal(grade("none", { kind: "none" }), true);
  assert.equal(grade("none", { kind: "action", steps: [{ action: "media", args: {} }], via: "" }), false);
  assert.equal(grade({ any: [timer], alsoSmall: true }, { kind: "small", intent: "goodnight" }), true);
});

test("scored with the rules only, then with a mocked model: per area and overall, and the model only helps", async () => {
  const cases = fx.cases.filter((c) => ["lights", "noise", "volume"].includes(c.area));
  const rules = await score(cases, null);
  assert.equal(rules.n, cases.length);
  assert.ok(rules.areas.lights && rules.areas.noise && rules.areas.volume);
  // A mocked model that understands the lights phrases (and nothing else).
  const LIGHTS = { "make it brighter in here": "brighten the lights", "it's way too bright": "dim the lights", "make the room darker": "dim the lights", "i want purple lighting": "set the lights to purple", "turn on rainbow mode": "rainbow mode", "shuffle the lighting effects": "shuffle the lights", "could you brighten things up a bit": "brighten the lights" };
  const chat = async (req) => (req.system === REWRITE_SYSTEM ? { content: JSON.stringify(LIGHTS[req.text] ? { kind: "command", command: LIGHTS[req.text] } : { kind: "none" }) } : null);
  const after = await score(cases, await scorerIntent(chat, { quick: "q", hard: "" }, []));
  assert.ok(after.areas.lights.pct > rules.areas.lights.pct, `${after.areas.lights.pct} vs ${rules.areas.lights.pct}`);
  assert.ok(after.areas.volume.pct >= rules.areas.volume.pct);
  assert.ok(after.areas.noise.pct >= rules.areas.noise.pct);
  assert.ok(after.overall > rules.overall);
});

test("the committed score file has the baseline and the after numbers", () => {
  const r = JSON.parse(fs.readFileSync(OUT, "utf8"));
  assert.ok(r.phrases >= 200);
  assert.ok(typeof r.baseline.overall === "number" && typeof r.after.overall === "number");
  assert.ok(r.baseline.areas.lights && r.after.areas.lights);
});
