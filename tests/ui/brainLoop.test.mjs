// Argus JARVIS brain, Task 2: the think → act → check loop, with a FAKE model (scripted turns).
// Run: node --test tests/ui/brainLoop.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { runBrain, textCalls, MAX_STEPS } from "../../src/lib/argus/brain/loop.ts";
import { allAbilities } from "../../src/lib/argus/brain/generated.ts";
import { CORE, pickAbilities, PICK_MAX } from "../../src/lib/argus/brain/pick.ts";
import { HANDOFF, HANDOFF_SAY } from "../../src/lib/voice/v3/twoBrains.ts";

const all = allAbilities();
const call = (name, args = {}) => ({ function: { name, arguments: args } });

function rig(script, o = {}) {
  const steps = [], asked = [], reqs = [], tokens = [];
  const model = async (req) => {
    reqs.push({ brain: req.brain, n: req.messages.length, tools: req.tools.length, last: req.messages[req.messages.length - 1] });
    const s = script[Math.min(reqs.length - 1, script.length - 1)];
    const r = typeof s === "function" ? s(req, reqs.length) : s;
    if (r.stream && req.onToken) for (const t of r.stream) req.onToken(t);
    return { content: r.content ?? (r.stream ? r.stream.join("") : ""), toolCalls: r.calls ?? [] };
  };
  const ctx = {
    abilities: pickAbilities(o.said ?? "", all), all, system: "sys", sir: ", sir", smart: o.smart ?? true, stepMs: 500,
    confirm: async (q) => (asked.push(q), o.yes ?? false),
    onToken: (t) => tokens.push(t),
    run: { step: async (st) => (steps.push(st), { ok: o.stepOk ?? true, say: o.stepOk === false ? "That app isn't installed." : "Done." }), phrase: async (t) => ({ ok: true, say: `said ${t}` }), call: async () => [], now: () => 0 },
  };
  return { model, ctx, steps, asked, reqs, tokens };
}
async function events(said, r) {
  const out = [];
  for await (const e of runBrain(said, r.ctx, r.model)) out.push(e);
  return out;
}
const last = (ev) => ev[ev.length - 1];

test("a sentence that needs two abilities runs both, in order", async () => {
  const r = rig([{ calls: [call("change_volume", { direction: "down" }), call("open_app", { name: "RovePlay" })] }, { content: "Music down, and RovePlay is opening, sir." }], { said: "turn the music down and open RovePlay" });
  const ev = await events("turn the music down and open RovePlay", r);
  assert.deepEqual(r.steps, [{ action: "volume", args: { op: "down" } }, { action: "open_app", args: { name: "RovePlay" } }]);
  assert.deepEqual(ev.filter((e) => e.kind === "step").map((e) => `${e.n}:${e.name}:${e.state}`), ["1:change_volume:start", "1:change_volume:done", "2:open_app:start", "2:open_app:done"]);
  assert.equal(last(ev).kind, "done");
  assert.equal(last(ev).text, "Music down, and RovePlay is opening, sir.");
  assert.equal(r.reqs[1].last.role, "tool", "results go back to the model");
  assert.equal(r.reqs[1].last.tool_name, "open_app");
});

test("an invented ability is rejected, retried once, then Argus asks instead of guessing", async () => {
  const r = rig([{ calls: [call("order_pizza", { size: "large" })] }, { calls: [call("make_pizza")] }]);
  const ev = await events("order me a pizza", r);
  assert.equal(r.reqs.length, 2, "one retry");
  assert.match(r.reqs[1].last.content, /no ability called "order_pizza"/);
  assert.equal(r.steps.length, 0, "nothing ran");
  assert.equal(last(ev).asking, true);
  assert.match(last(ev).text, /put it another way/);
});

test("bad arguments are rejected and fixed on the retry", async () => {
  const r = rig([{ calls: [call("set_volume", { level: "loud" })] }, { calls: [call("set_volume", { level: "30" })] }, { content: "Volume at thirty, sir." }]);
  const ev = await events("volume to 30", r);
  assert.match(r.reqs[1].last.content, /must be a number/);
  assert.deepEqual(r.steps, [{ action: "volume", args: { op: "set", level: "30" } }]);
  assert.equal(last(ev).text, "Volume at thirty, sir.");
});

test("a risky ability asks and waits: no yes, nothing runs; yes, it runs", async () => {
  const no = rig([{ calls: [call("lock_pc")] }, { content: "x" }], { yes: false });
  const ev = await events("lock it up", no);
  assert.deepEqual(no.asked, ["Shall I lock the computer, sir?"]);
  assert.equal(no.steps.length, 0);
  assert.ok(ev.some((e) => e.kind === "ask"));
  assert.equal(last(ev).text, "Very well, sir. Nothing done.");
  const yes = rig([{ calls: [call("lock_pc")] }, { content: "Locked, sir." }], { yes: true });
  await events("lock it up", yes);
  assert.deepEqual(yes.steps, [{ action: "power", args: { op: "lock" } }]);
  const del = rig([{ calls: [call("chat_delete")] }, { content: "x" }], { yes: false });
  await events("delete this chat", del);
  assert.equal(del.asked.length, 1, "a confirm action asks even when the model wasn't offered it");
});

test("at most 8 steps, then Argus stops and says so", async () => {
  const r = rig([(req, n) => ({ calls: [call("set_timer", { duration: `${n} minutes` })] })]);
  const ev = await events("set lots of timers", r);
  assert.equal(r.steps.length, MAX_STEPS);
  assert.match(last(ev).text, /stopped after 8 steps/);
});

test("the final answer streams out while it's written; the handover never does", async () => {
  const r = rig([{ stream: ["Paris", " is the capital", ", sir."] }]);
  const ev = await events("capital of france", r);
  assert.equal(r.tokens.join(""), "Paris is the capital, sir.");
  assert.equal(last(ev).spoken, true);
  const h = rig([{ stream: ["[[SM", "ART]]"] }, { stream: ["It is ", "a long story."] }]);
  const ev2 = await events("explain the war", h);
  assert.equal(h.tokens.join(""), "It is a long story.", "the [[SMART]] marker is never spoken");
  assert.ok(ev2.some((e) => e.kind === "say" && e.text === HANDOFF_SAY));
  assert.deepEqual(h.reqs.map((q) => q.brain), ["fast", "smart"]);
  assert.ok(HANDOFF.startsWith("[["));
});

test("two failed steps hand the rest to the smart brain; a model error tries the smart brain once", async () => {
  const r = rig([{ calls: [call("open_app", { name: "a" }), call("open_app", { name: "b" })] }, { content: "Neither is installed, sir." }], { stepOk: false });
  await events("open a and b", r);
  assert.deepEqual(r.reqs.map((q) => q.brain), ["fast", "smart"]);
  const err = rig([() => { throw new Error("unloaded"); }]);
  const ev = await events("hello", err);
  assert.deepEqual(err.reqs.map((q) => q.brain), ["fast", "smart"]);
  assert.equal(last(ev).kind, "error");
});

test("an honest no with nothing done is marked as a wish; a tool call written as text still runs", async () => {
  const r = rig([{ content: "I can't order food yet, sir, but I can open a pizza site for you." }]);
  const ev = await events("order me a pizza", r);
  assert.equal(last(ev).unmet, true);
  assert.deepEqual(textCalls('<tool_call>{"name":"open_app","arguments":{"name":"spotify"}}</tool_call>'), [call("open_app", { name: "spotify" })]);
  const t = rig([{ content: '<tool_call>{"name":"open_app","arguments":{"name":"spotify"}}</tool_call>' }, { content: "Spotify is open, sir." }]);
  const ev2 = await events("open spotify", t);
  assert.deepEqual(t.steps, [{ action: "open_app", args: { name: "spotify" } }]);
  assert.equal(t.tokens.length, 0, "a tool call written as text is never spoken");
  assert.equal(last(ev2).text, "Spotify is open, sir.");
});

test("pickAbilities: the core set always, the best matches first, at most 30", () => {
  const p = pickAbilities("put omnex in dark mode", all);
  assert.ok(p.length <= PICK_MAX);
  for (const c of CORE) assert.ok(p.some((a) => a.name === c), `core ${c}`);
  assert.equal(p[0].name, "set_theme", "the clearest match leads");
  const w = pickAbilities("look it up", all, { without: new Set(["web_search"]) });
  assert.ok(!w.some((a) => a.name === "web_search"));
});
