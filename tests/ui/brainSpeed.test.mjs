// Argus brain speed (owner, 2026-12-28: "after i ask him to do something he says 'let me check sir' and it takes a
// long time"). Measured on the owner's PC: a changed ability list or system prompt makes Ollama re-read ~3,300 tokens
// (~18 s); the same start of the prompt is reused in 0.3 s. These pin the fix. Run: node --test tests/ui/brainSpeed.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { runBrain, manyAsks } from "../../src/lib/argus/brain/loop.ts";
import { allAbilities } from "../../src/lib/argus/brain/generated.ts";
import { CORE, PICK_MAX, stableAbilities, likelyNote } from "../../src/lib/argus/brain/pick.ts";
import { brainSystem, brainNote } from "../../src/lib/argus/brain/persona.ts";

const all = allAbilities();
const call = (name, args = {}) => ({ function: { name, arguments: args } });

test("the ability list is the same, in the same order, whatever is said", () => {
  const a = stableAbilities(all).map((x) => x.name);
  const b = stableAbilities(all).map((x) => x.name);
  assert.deepEqual(a, b);
  assert.equal(a.length, Math.min(PICK_MAX, all.length));
  assert.deepEqual(a.slice(0, CORE.filter((n) => all.some((x) => x.name === n)).length), CORE.filter((n) => all.some((x) => x.name === n)));
  const w = stableAbilities(all, new Set(["web_search"])).map((x) => x.name);
  assert.ok(!w.includes("web_search"));
});

test("abilities outside the fixed list are named in the note, with their inputs", () => {
  const offered = stableAbilities(all);
  const note = likelyNote("open the voice library", all, offered);
  if (note) {
    assert.match(note, /^Other abilities you can call by name/);
    for (const a of offered) assert.ok(!note.includes(`${a.name}(`), `${a.name} is already offered`);
  }
});

test("the system prompt stays the same; time, PC, memories and hints go in the note", () => {
  const base = { persona: "argus", address: "sir", realWorld: "checkout", fast: true, split: true };
  const one = brainSystem({ ...base, clock: "8:00 PM", context: "Chrome", memories: ["likes 40%"], hint: "x" });
  const two = brainSystem({ ...base, clock: "9:15 PM", context: "Notepad", memories: ["plays Valorant"], hint: "y" });
  assert.equal(one, two);
  assert.ok(!one.includes("Now:"));
  const note = brainNote({ ...base, clock: "9:15 PM", context: "Notepad", memories: ["plays Valorant"], hint: "y" });
  assert.match(note, /Now: 9:15 PM/);
  assert.match(note, /Notepad/);
  assert.match(note, /plays Valorant/);
  // Without split, the old combined prompt is kept (other callers).
  assert.match(brainSystem({ ...base, split: false, clock: "8:00 PM" }), /Now: 8:00 PM/);
});

function rig(script, o = {}) {
  const reqs = [];
  const model = async (req) => {
    reqs.push(req.messages[req.messages.length - 1]);
    const s = script[Math.min(reqs.length - 1, script.length - 1)];
    return { content: s.content ?? "", toolCalls: s.calls ?? [] };
  };
  const ctx = {
    abilities: stableAbilities(all), all, system: "sys", note: o.note, quickDone: o.quick ?? true, sir: ", sir", smart: false, stepMs: 500,
    confirm: async () => false,
    run: { step: async () => ({ ok: true, say: "Spotify's open." }), phrase: async (t) => ({ ok: true, say: `said ${t}` }), call: async () => [], now: () => 0 },
  };
  return { model, ctx, reqs };
}
async function run(said, r) {
  const out = [];
  for await (const e of runBrain(said, r.ctx, r.model)) out.push(e);
  return out;
}

test("one clear action that reports what it did ends without a second model pass", async () => {
  const r = rig([{ calls: [call("open_app", { name: "Spotify" })] }, { content: "SHOULD NOT BE ASKED" }]);
  const ev = await run("open spotify", r);
  assert.equal(r.reqs.length, 1, "only one model call");
  assert.equal(ev[ev.length - 1].text, "Spotify's open.");
});

test("several asks still let the model see the results first", async () => {
  assert.ok(manyAsks("open notepad and spotify"));
  assert.ok(manyAsks("open notepad, then type hello"));
  assert.ok(!manyAsks("open spotify"));
  const r = rig([{ calls: [call("open_app", { name: "Notepad" })] }, { calls: [call("open_app", { name: "Spotify" })] }, { content: "Both open, sir." }]);
  const ev = await run("open notepad and spotify", r);
  assert.equal(r.reqs.length, 3);
  assert.equal(ev[ev.length - 1].text, "Both open, sir.");
});

test("the changing note goes next to the owner's words", async () => {
  const r = rig([{ content: "Hello, sir." }], { note: "Now: 9:15 PM." });
  await run("hello", r);
  assert.equal(r.reqs[0].role, "user");
  assert.match(r.reqs[0].content, /^Now: 9:15 PM\.\n\nThe owner said: hello$/);
});
