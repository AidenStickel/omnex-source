// "Understand any wording": the model step with a mocked model. Rewrite, pick, agreement, escalation to the smart
// model, chat, offline, timeouts, the cache and learning (two uses make a wording instant). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEnv } from "../../scripts/understanding-score.mjs";
import { IntentCache } from "../../src/lib/voice/intent/cache.ts";
import { REWRITE_SYSTEM, ollamaBody, requestKey, stem, understandAny } from "../../src/lib/voice/intent/layer.ts";
import { addPhrasing, emptyBrain, learnFromAi, phrasingFor } from "../../src/lib/voice/v3/learning.ts";
import { resolve } from "../../src/lib/voice/v3/resolve.ts";
import { emptyStore } from "../../src/lib/voice/learned.ts";

const env = await loadEnv();
const L = env.layer.intentLists();
const id = (action, part = "") => L.intents.find((i) => i.action === action && i.key.includes(part)).id;

/** A fake Ollama: `rewrite` and `pick` answer per model; every request is logged. */
function fake({ rewrite = {}, pick = {} }) {
  const calls = [];
  const chat = async (req) => {
    calls.push(req);
    const isRw = req.system === REWRITE_SYSTEM;
    const a = (isRw ? rewrite : pick)[req.model];
    if (a === undefined) return null;
    if (a instanceof Error) throw a;
    return { content: JSON.stringify(a) };
  };
  return { chat, calls };
}
const opts = (chat, extra = {}) => ({ chat, quick: "quick", hard: "hard", cache: null, learn: null, decide: env.decide, timeoutMs: 2000, ...extra });

test("a rewrite that runs and shares a word with what was said: one quick call, no pick", async () => {
  const f = fake({ rewrite: { quick: { kind: "command", command: "pause the music" } } });
  const a = await understandAny("pause this", opts(f.chat));
  assert.equal(a.kind, "run");
  assert.deepEqual(a.steps[0], { action: "media", args: { op: "pause" } });
  assert.match(a.via, /rewrite/);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].model, "quick");
});

test("indirect wording: the rewrite shares no word, so the pick decides; it runs when they agree", async () => {
  const f = fake({ rewrite: { quick: { kind: "command", command: "turn on the lights" } }, pick: { quick: { intent: id("argus_control", "op=rgb_on"), slots: {}, sure: 0.9 } } });
  const a = await understandAny("i can't see anything", opts(f.chat));
  assert.equal(a.kind, "run");
  assert.equal(a.steps[0].args.op, "rgb_on");
  assert.match(a.via, /agree/);
  assert.equal(f.calls.length, 2);
  assert.match(f.calls[1].text, /It may mean: "turn on the lights"/);
  assert.ok(f.calls[1].format.properties.intent.enum.includes(id("argus_control", "op=rgb_on")));
});

test("routing order of models: a lone quick pick escalates to the smart model; without one, no answer", async () => {
  const pause = id("media", "op=pause");
  const f = fake({ rewrite: { quick: { kind: "command", command: "volume down" }, hard: { kind: "command", command: "dim the lights" } }, pick: { quick: { intent: pause, slots: {}, sure: 1 } } });
  const a = await understandAny("it's way too bright", opts(f.chat));
  assert.equal(a.kind, "run");
  assert.deepEqual(a.steps[0], { action: "argus_control", args: { op: "rgb_bright", arg: "dim" } });
  assert.match(a.via, /smart model/);
  assert.deepEqual(f.calls.map((c) => c.model), ["quick", "quick", "hard"]);
  const g = fake({ rewrite: { quick: { kind: "command", command: "volume down" } }, pick: { quick: { intent: pause, slots: {}, sure: 1 } } });
  assert.equal(await understandAny("it's way too bright", opts(g.chat, { hard: "" })), null);
});

test("an invalid pick (an id that wasn't shown) never runs", async () => {
  const f = fake({ rewrite: { quick: { kind: "command", command: "do the thing" } }, pick: { quick: { intent: "format_disk", slots: {}, sure: 1 }, hard: { intent: "rm_rf", slots: {}, sure: 1 } } });
  assert.equal(await understandAny("do the thing for me", opts(f.chat)), null);
});

test("chat stays chat: the router said chat and the rewrite agrees, so no pick and no wait", async () => {
  const f = fake({ rewrite: { quick: { kind: "chat" } } });
  assert.deepEqual(await understandAny("why is the sky blue", opts(f.chat, { chatty: true })), { kind: "chat" });
  assert.equal(f.calls.length, 1);
});

test("offline-safe: Ollama off (errors) or too slow gives no answer, quickly", async () => {
  const off = fake({ rewrite: { quick: new Error("Ollama isn't answering"), hard: new Error("off") }, pick: { quick: new Error("off"), hard: new Error("off") } });
  assert.equal(await understandAny("make it brighter in here", opts(off.chat)), null);
  const slow = async () => new Promise(() => {});
  const t0 = Date.now();
  assert.equal(await understandAny("make it brighter in here", opts(slow, { timeoutMs: 150 })), null);
  assert.ok(Date.now() - t0 < 1000);
});

test("cache + learning: a wording that worked is remembered (no model call) and becomes a learned phrasing", async () => {
  const cache = new IntentCache();
  let brain = emptyBrain();
  const learn = (said, steps) => (brain = learnFromAi(brain, said, steps));
  const f = fake({ rewrite: { quick: { kind: "command", command: "pause the music" } } });
  const said = "hold up pause this";
  assert.equal((await understandAny(said, opts(f.chat, { cache, learn }))).kind, "run");
  assert.equal(f.calls.length, 1);
  const again = await understandAny(said, opts(f.chat, { cache, learn }));
  assert.match(again.via, /remembered/);
  assert.equal(f.calls.length, 1, "no second model call");
  // Twice → a learned phrasing: resolve() runs it at once, with no model step at all.
  assert.ok(phrasingFor(brain, said));
  const d = resolve(said, { brain, memory: {}, macros: [], learned: emptyStore() });
  assert.equal(d.kind, "run");
  assert.equal(d.via, "your phrasing");
  assert.equal(addPhrasing(emptyBrain(), said, d.steps).phrasings.length, 1);
});

test("the cache keeps 200 wordings for 30 minutes and forgets on request", () => {
  const c = new IntentCache(3, 1000);
  c.put("a b", "lights on", 0);
  assert.equal(c.put("A b!", "lights on", 10), 2);
  assert.equal(c.get("a b", 500).phrase, "lights on");
  assert.equal(c.get("a b", 2000), null);
  for (const w of ["one", "two", "three", "four"]) c.put(w, "x", 0);
  assert.equal(c.size, 3);
  c.drop("four");
  assert.equal(c.get("four", 0), null);
});

test("the Ollama body: not streamed, thinking off, temperature 0; keys are stable per model and text", () => {
  const req = { model: "qwen3:1.7b", system: "s", text: "lights", format: { type: "object" }, maxTokens: 32 };
  const b = ollamaBody(req);
  assert.equal(b.stream, false);
  assert.equal(b.think, false);
  assert.equal(b.options.temperature, 0);
  assert.deepEqual(b.format, { type: "object" });
  assert.equal(requestKey(req), requestKey({ ...req }));
  assert.notEqual(requestKey(req), requestKey({ ...req, model: "qwen4:35b-a3b" }));
});

test("the gate and the word matching: requests pass, noise doesn't", () => {
  assert.equal(L.request("make it brighter in here"), true);
  assert.equal(L.request("i need the calculator"), true);
  assert.equal(L.request("the"), false);
  assert.equal(stem("timer"), stem("time"));
  assert.equal(stem("minutes"), stem("minute"));
  assert.equal(stem("brighter"), stem("brighten"));
  assert.ok(L.shortlist("make the lights brighter").some((i) => i.key.includes("arg=brighter")));
});
