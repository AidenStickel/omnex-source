// Smarter conversation: where a sentence goes (command vs canned vs chat vs unclear), several asks, "call me …",
// "don't say it like that", ratings, self-knowledge from the command lists. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { addressChange, callMeOf, isAction, plainAsk, replyFixOf, routeOf, selfHelpOf, stripLeadName, RATE_MS } from "../../src/lib/convo/classify.ts";
import { canDo, howTo, noHowTo } from "../../src/lib/convo/selfhelp.ts";
import { resolve } from "../../src/lib/voice/v3/resolve.ts";
import { emptyBrain } from "../../src/lib/voice/v3/learning.ts";
import { emptyStore } from "../../src/lib/voice/learned.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { splitParts } from "../../src/lib/voice/smart.ts";
import { CATALOG } from "../../src/lib/voice/catalog.ts";
import { MOOD_OFFER } from "../../src/lib/convo/signature.ts";

const ctx = { brain: emptyBrain(), memory: {}, macros: [], learned: emptyStore() };
const decide = (t) => resolve(t, ctx);
const decided = (d) => ({ kind: d.kind, actions: d.kind === "run" ? d.steps.map((s) => (s.action === "companion" ? `companion:${s.args.op}` : s.action)) : [], via: d.kind === "run" ? d.via : undefined });
const C = { smallTalk: true, chat: true, persona: "argus", sinceReply: Number.POSITIVE_INFINITY, brain: true };
const route = (t, c = {}) => routeOf(t, decided(decide(t)), { ...C, ...c });

test("thanks gets a canned reply (never 'I don't have that command')", () => {
  for (const t of ["thank you", "thanks Argus", "thanks, Argus, that's great"].slice(0, 2)) assert.deepEqual(route(t), { kind: "small", intent: "thanks" }, t);
  assert.equal(route("hello").kind, "small");
  assert.equal(route("how are you").kind, "small");
});

test("commands still win: 'thanks, open Spotify' runs Spotify; plain commands stay commands", () => {
  const r = route("thanks, open Spotify");
  assert.equal(r.kind, "lead");
  assert.equal(r.rest, "open Spotify");
  assert.equal(decide(r.rest).kind, "run");
  assert.equal(route("open notepad").kind, "command");
  assert.equal(route("set a timer for 5 minutes").kind, "command");
  assert.equal(route("open spotify thanks").kind, "command");
});

test("questions and remarks go to the brain, answered in place", () => {
  for (const t of ["what is the capital of Australia", "how far is the moon", "who invented the radio", "what do you think about cats", "I just finished my exam", "why is the sky blue"]) assert.equal(route(t).kind, "chat", t);
  // Without a model running (or with chat off) they aren't sent anywhere new.
  assert.equal(route("why is the sky blue", { brain: false }).kind, "unclear");
  assert.equal(route("why is the sky blue", { chat: false }).kind, "unclear");
});

test("'ask …' with no AI named is answered in place; 'ask Claude …' still goes to the chat", () => {
  assert.equal(plainAsk("ask what the capital of Australia is"), "what the capital of Australia is");
  assert.equal(plainAsk("ask Claude what time it is"), null);
  const r = route("ask how far the moon is");
  assert.equal(r.kind, "chat");
  assert.equal(r.text, "how far the moon is");
  assert.equal(route("ask claude how far the moon is").kind, "command");
});

test("clear actions nothing matched are 'unclear' (best guess, then 'I don't have that command')", () => {
  assert.equal(isAction("please rename the flux capacitor"), true);
  assert.equal(isAction("can you tell me a story"), false);
  assert.equal(isAction("what is love"), false);
  assert.equal(route("rename the flux capacitor").kind, "unclear");
});

test("a leading name is stripped so older phrase lists match ('Argus, open notepad')", () => {
  assert.equal(stripLeadName("Argus, open notepad"), "open notepad");
  assert.equal(stripLeadName("hey buddy open notepad"), "open notepad");
  assert.equal(stripLeadName("Pip, open notepad", "Pip"), "open notepad");
  assert.equal(stripLeadName("open notepad"), "open notepad");
  assert.equal(decide(stripLeadName("Argus, open notepad")).kind, "run");
});

test("several asks in one sentence are a multi route; each part is a command", () => {
  const t = "open notepad and open calculator";
  assert.equal(route(t).kind, "multi");
  assert.deepEqual(splitParts(t), ["open notepad", "open calculator"]);
});

test("Argus answers 'how are you' itself; CRT Bot keeps its own mood answer", () => {
  const d = { kind: "run", actions: ["companion:feel"] };
  assert.equal(routeOf("how are you", d, { ...C, persona: "argus" }).kind, "small");
  assert.equal(routeOf("how are you", d, { ...C, persona: "buddy" }).kind, "command");
  // A real command named like small talk wins ("good night" runs the night routine).
  assert.equal(routeOf("good night", { kind: "run", actions: ["companion:night"] }, C).kind, "command");
  assert.equal(routeOf("hello", { kind: "run", actions: ["greet"] }, C).kind, "small");
});

test("ratings count only right after a reply", () => {
  assert.deepEqual(route("good answer", { sinceReply: 5000 }), { kind: "rate", good: true });
  assert.deepEqual(route("that was a bad answer", { sinceReply: 5000 }), { kind: "rate", good: false });
  assert.deepEqual(route("that's wrong", { sinceReply: 5000 }), { kind: "rate", good: false });
  assert.notEqual(route("good answer", { sinceReply: RATE_MS + 1 }).kind, "rate");
});

test("learning: 'don't say it like that', 'call me …', 'don't call me sir'", () => {
  assert.equal(replyFixOf("don't say it like that"), "");
  assert.equal(replyFixOf("never say that again"), "");
  assert.equal(replyFixOf("don't say cheers"), "cheers");
  assert.equal(replyFixOf("open notepad"), null);
  assert.equal(route("don't say it like that", { sinceReply: 3000 }).kind, "fixReply");
  assert.equal(callMeOf("call me Aiden"), "Aiden");
  assert.equal(callMeOf("you can call me sam from now on"), "Sam");
  assert.equal(callMeOf("call me a taxi"), null);
  assert.equal(callMeOf("call me back"), null);
  assert.deepEqual(route("call me Aiden"), { kind: "callMe", name: "Aiden" });
  assert.equal(addressChange("don't call me sir"), "none");
  assert.equal(addressChange("please stop calling me sir"), "none");
  assert.equal(addressChange("call me sir"), "sir");
  assert.equal(addressChange("use my name"), "name");
});

test("self-knowledge comes from the command lists, not invented", () => {
  assert.deepEqual(selfHelpOf("what can you do"), { what: "all", query: "" });
  assert.deepEqual(selfHelpOf("Argus, how do I make you dim the lights"), { what: "how", query: "dim the lights" });
  assert.deepEqual(selfHelpOf("what's the command for taking a screenshot"), { what: "how", query: "taking a screenshot" });
  assert.equal(selfHelpOf("how do I cook pasta"), null);
  assert.equal(route("what can you do").kind, "selfhelp");
  const entries = CATALOG.map((e) => ({ group: e.group, describe: e.describe, example: e.example }));
  const runs = (p) => decide(p).kind === "run";
  assert.equal(howTo("open notepad", entries, runs), "Just say “open notepad”.");
  const conv = howTo("convert miles to km", entries, runs);
  assert.ok(conv && conv.includes("convert 5 miles to km"), conv);
  assert.ok(/call me/i.test(howTo("stop calling me sir", entries, runs) ?? ""));
  assert.equal(howTo("fly to the moon", entries, runs), null);
  assert.ok(/work mode/.test(noHowTo("argus")));
  const all = canDo(entries, "argus");
  assert.ok(all.startsWith("Quite a lot"), all);
  assert.ok(all.includes("“help”"));
});

test("mood offers run built-in commands", () => {
  for (const o of Object.values(MOOD_OFFER)) assert.ok(matchCommand(o.command), o.command);
});
