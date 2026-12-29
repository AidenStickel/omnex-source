// Argus JARVIS brain, Task 7: skills he writes himself (a plan that worked twice runs at once next time) and wishes.
// Run: node --test tests/ui/brainSkills.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { addWish, doneOf, learn, matchSkill, parseSkills, removeSkill, runSkill, skillFrom } from "../../src/lib/argus/brain/skills.ts";
import { allAbilities } from "../../src/lib/argus/brain/generated.ts";

const rec = (name, args, ok = true) => ({ name, args, ok, result: "Done.", label: name });
const run1 = doneOf("open spotify and turn the music down", [rec("open_app", { name: "spotify" }), rec("change_volume", { direction: "down" })], 1);
const run2 = doneOf("open discord and turn the music down", [rec("open_app", { name: "discord" }), rec("change_volume", { direction: "down" })], 2);

test("only a multi-step run where every step worked counts", () => {
  assert.equal(doneOf("x", [rec("open_app", { name: "a" })], 1), null, "one step: nothing to learn");
  assert.equal(doneOf("x", [rec("open_app", { name: "a" }), rec("media_control", { op: "play" }, false)], 1), null);
  assert.ok(run1 && run2);
});

test("the same plan twice becomes a skill with the changed words as slots", () => {
  const s = skillFrom(run1, run2, 1, 3);
  assert.equal(s.pattern, "open {1} and turn the music down");
  assert.deepEqual(s.steps, [{ name: "open_app", args: { name: "{1}" } }, { name: "change_volume", args: { direction: "down" } }]);
  assert.equal(skillFrom(run1, run1, 1, 3), null, "the same words twice: nothing changed to learn");
  const other = doneOf("play jazz and pause", [rec("play_music", { query: "jazz" }), rec("media_control", { op: "pause" })], 3);
  assert.equal(skillFrom(run1, other, 1, 3), null, "a different plan");
  const unsaid = doneOf("open my thing and turn the music down", [rec("open_app", { name: "RovePlay" }), rec("change_volume", { direction: "down" })], 4);
  assert.equal(skillFrom(run1, unsaid, 1, 3), null, "a value that wasn't in the words can't be a slot");
});

test("learn keeps runs and makes the skill on the second success; a matching request fills the slots", () => {
  let st = learn([], [], run1);
  assert.equal(st.made, null);
  st = learn(st.runs, st.skills, run2);
  assert.ok(st.made);
  const m = matchSkill("Open Steam and turn the music down", st.skills);
  assert.deepEqual(m.steps, [{ name: "open_app", args: { name: "steam" } }, { name: "change_volume", args: { direction: "down" } }]);
  assert.equal(matchSkill("open steam", st.skills), null);
  assert.equal(learn(st.runs, st.skills, doneOf("open blender and turn the music down", run2.steps.map((x) => rec(x.name, x.name === "open_app" ? { name: "blender" } : x.args)), 5)).made, null, "already a skill for it");
  assert.deepEqual(parseSkills(JSON.stringify(st.skills)), st.skills);
  assert.deepEqual(removeSkill(st.skills, st.made.id), []);
});

test("a skill runs its steps with the loop's checks; a risky step still asks", async () => {
  const all = allAbilities();
  const steps = [];
  const asked = [];
  const ctx = { abilities: all, all, system: "", sir: ", sir", confirm: async (q) => (asked.push(q), false), run: { step: async (s) => (steps.push(s), { ok: true, say: "Done." }), phrase: async () => ({ ok: true, say: "" }), call: async () => null, now: () => 0 } };
  const ev = [];
  for await (const e of runSkill([{ name: "open_app", args: { name: "steam" } }, { name: "change_volume", args: { direction: "down" } }], ctx)) ev.push(e);
  assert.deepEqual(steps.map((s) => s.action), ["open_app", "volume"]);
  assert.equal(ev.at(-1).text, "Done, sir.");
  const ev2 = [];
  for await (const e of runSkill([{ name: "lock_pc", args: {} }], ctx)) ev2.push(e);
  assert.equal(asked.length, 1);
  assert.equal(steps.length, 2, "no yes, nothing ran");
  const ev3 = [];
  for await (const e of runSkill([{ name: "gone_ability", args: {} }], ctx)) ev3.push(e);
  assert.equal(ev3.at(-1).kind, "error");
});

test("wishes: what he couldn't do, once each, newest last", () => {
  let w = addWish([], "order me a pizza", 1);
  w = addWish(w, "Order me a pizza!", 2);
  w = addWish(w, "book a flight", 3);
  assert.deepEqual(w.map((x) => x.said), ["Order me a pizza!", "book a flight"]);
});

test("the Improve page lists the skills under Advanced with remove, and the wishes", async () => {
  const { close, load, React, render, settleUntil } = await import("../screens/harness.mjs");
  try {
    const { BrainSkillsRows } = await load("src/components/argus/BrainSkillsRows.tsx");
    const skills = [{ id: 1, pattern: "open {1} and turn the music down", steps: [{ name: "open_app", args: { name: "{1}" } }, { name: "change_volume", args: { direction: "down" } }], uses: 0, at: 1 }];
    const s = await render(React.createElement(BrainSkillsRows), { settings_get_all: { "device.argus.brain.skills": JSON.stringify(skills), "device.argus.brain.wishes": JSON.stringify([{ said: "order me a pizza", at: 5 }]) }, settings_set: null });
    await settleUntil(() => /pizza/.test(s.text()));
    assert.match(s.text(), /Advanced: what Argus taught himself/);
    assert.match(s.text(), /open … and turn the music down/);
    await s.click([...s.host.querySelectorAll("button")].find((b) => b.textContent === "Remove"));
    assert.deepEqual(s.sent("settings_set").at(-1)?.args, { key: "device.argus.brain.skills", value: "[]" });
  } finally {
    await close();
  }
});
