// Argus brain part 2, Task 8: watch and learn ("watch me do this" → a named skill that replays by element names).
// Run: node --test tests/ui/brainWatch.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { nameOf, saveAs, stepsLine, toSkillSteps, watchOps } from "../../src/lib/argus/brain/watch.ts";
import { matchSkill } from "../../src/lib/argus/brain/skills.ts";

const w = (kind, o = {}) => ({ kind, name: "", role: "", window: "", text: "", keys: "", ...o });
const WATCHED = [w("app", { name: "Notepad" }), w("app", { name: "Notepad" }), w("click", { name: "File", role: "menuitem" }), w("type", { text: "Hi", name: "Text editor" }), w("keys", { keys: "ctrl+s" }), w("click", { name: "" })];

test("watched steps become screen abilities, by name", () => {
  const steps = toSkillSteps(WATCHED);
  assert.deepEqual(steps, [
    { name: "focus_app", args: { name: "Notepad" } },
    { name: "click_element", args: { name: "File", role: "menu" } },
    { name: "type_text", args: { text: "Hi", into: "Text editor" } },
    { name: "press_keys", args: { keys: "ctrl+s" } },
  ]);
  assert.equal(stepsLine(steps), "open Notepad, click File, type “Hi”, press ctrl+s");
});

test("the name said becomes the request that replays it", () => {
  assert.equal(nameOf("call it my morning setup"), "morning setup");
  const skills = saveAs([], "Morning setup", toSkillSteps(WATCHED), 5);
  assert.equal(skills[0].pattern, "morning setup");
  assert.ok(matchSkill("morning setup", skills));
  assert.ok(matchSkill("do my morning setup", skills), "with a verb in front");
  assert.ok(matchSkill("run the morning setup", skills));
  assert.equal(matchSkill("evening setup", skills), null);
  assert.equal(saveAs(skills, "morning setup", [], 9).length, 1, "the same name replaces the old one");
});

test("watch, stop, name: the skill is saved; nothing to name says so", async () => {
  let saved = null, started = 0;
  const hold = { steps: null };
  const d = { start: async () => void started++, finish: async () => ({ steps: WATCHED, skipped: 2 }), skills: async () => [], save: async (s) => void (saved = s), now: () => 1, hold };
  const ops = watchOps(d);
  assert.match((await ops.watch_me()).say, /password boxes/);
  assert.equal(started, 1);
  const stop = await ops.stop_watching({});
  assert.match(stop.say, /4 steps: open Notepad.*2 left out.*What shall I call it\?/);
  const named = await watchOps(d).name_learned({ name: "save my note" });
  assert.ok(named.ok, "the steps wait between requests");
  assert.equal(saved[0].pattern, "save my note");
  assert.equal((await watchOps(d).name_learned({ name: "again" })).ok, false);
  const direct = await watchOps({ ...d, hold: { steps: null } }).stop_watching({ name: "quick save" });
  assert.match(direct.say, /Learned “quick save”/);
});
