// Smarter conversation: settings, the model per sentence, knowledge lookups, the system prompt, follow-up context,
// learning (ratings, avoided replies), the nightly tune, the weekly report and the signature touches.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONVO_DEFAULTS, decodeTalk, encodeTalk, talkKey, TALK_DEFAULTS } from "../../src/lib/argus/talk/settings.ts";
import { chatRoute, chatSystem, chatTokens, isKnowledge, isLive, lookupQuery, snippetsBlock } from "../../src/lib/convo/chatBrain.ts";
import { ConvoMemory, CONVO_WINDOW_MS, historyBlock, leansBack } from "../../src/lib/convo/context.ts";
import { addRating, avoidLine, badKinds, noteMiss, questionKind, tuneChat, weeklyReport } from "../../src/lib/convo/learn.ts";
import { emptyChat, parseChat } from "../../src/lib/convo/brainShape.ts";
import { emptyBrain, parseBrain } from "../../src/lib/voice/v3/learning.ts";
import { greetDue, moodFromFace, offerOk, statusQuip, styleAck, timeGreeting, GREET_GAP_MS } from "../../src/lib/convo/signature.ts";
import { runJob } from "../../src/lib/voice/v3/autopilot.ts";

const DAY = 86_400_000;

test("settings: the owner's defaults, choices checked, encode/decode round trip", () => {
  const d = decodeTalk({});
  assert.deepEqual({ ...CONVO_DEFAULTS }, Object.fromEntries(Object.keys(CONVO_DEFAULTS).map((k) => [k, d[k]])));
  assert.equal(d.askBack, "sometimes");
  assert.equal(d.wit, "lots", "JARVIS answer 11 (2026-12-27): lots of dry wit by default");
  assert.equal(d.multi, "all");
  assert.equal(d.knowledge, "offline", "end-goal answer 6: offline by default, web opt-in");
  assert.equal(d.address, "sir");
  assert.ok(d.smallTalk && d.chat && d.signature && d.mood && d.rateReplies);
  const s = decodeTalk({ [talkKey("askBack")]: "always", [talkKey("wit")]: "lots", [talkKey("multi")]: "each", [talkKey("knowledge")]: "web", [talkKey("address")]: "name", [talkKey("callName")]: "Sam", [talkKey("smallTalk")]: "0" });
  assert.equal(s.askBack, "sometimes");
  assert.equal(s.wit, "lots");
  assert.equal(s.multi, "each");
  assert.equal(s.knowledge, "web");
  assert.equal(s.address, "name");
  assert.equal(s.callName, "Sam");
  assert.equal(s.smallTalk, false);
  assert.equal(encodeTalk(false), "0");
  // The older Talk defaults are untouched.
  assert.equal(TALK_DEFAULTS.quickModel, "qwen3:4b");
  assert.equal(TALK_DEFAULTS.hardModel, "qwen4:35b-a3b");
});

test("model per sentence: simple chat quick, thinking hard, tuned kinds hard", () => {
  assert.equal(chatRoute("that's cool, I like cats"), "quick");
  assert.equal(chatRoute("why do cats purr"), "hard");
  assert.equal(chatRoute("explain how a rainbow forms step by step"), "hard");
  assert.equal(chatRoute("what's your favorite color"), "quick");
  assert.equal(chatRoute("what's your favorite color", ["what"]), "hard");
  assert.equal(chatRoute("tell me a fun fact", [], true), "hard");
  assert.equal(chatTokens("quick"), 120);
  assert.ok(chatTokens("hard", true) > chatTokens("hard"));
  assert.equal(chatTokens("hard", false, true), 60);
});

test("knowledge questions are looked up; questions about us aren't", () => {
  for (const t of ["how far is the moon", "who invented the radio", "what is the capital of Australia", "when was the Eiffel Tower built", "what's the latest news on the Mars mission"]) assert.ok(isKnowledge(t), t);
  for (const t of ["what do you think about cats", "how are you", "what is my name", "I like pizza", "what time is it"]) assert.ok(!isKnowledge(t), t);
  assert.ok(isLive("what's the score of the game tonight"));
  assert.ok(!isLive("who invented the radio"));
  assert.equal(lookupQuery("Hey Argus, can you tell me who invented the radio?"), "who invented the radio");
  const b = snippetsBlock([{ title: "Radio", snippet: "Marconi  is often credited.", url: "x" }, { title: "Tesla", snippet: "Also patents." }]);
  assert.ok(b.startsWith("[1] Radio: Marconi is often credited."));
  assert.ok(!b.includes("x"));
});

test("system prompt: persona, sir, wit, asking back, mood, facts, history, length; under the limit", () => {
  const s = chatSystem({ persona: "argus", me: "Argus", address: "sir", wit: "light", askBack: "sometimes", history: "Owner: hi\nArgus: Hello, sir.", facts: "[1] Moon: 384,400 km", factsFrom: "web", mood: "tired" });
  assert.ok(s.includes("British butler"));
  assert.ok(s.includes("“sir”"));
  assert.ok(s.includes("one or two short sentences"));
  assert.ok(s.includes("never more than one"));
  assert.ok(s.includes("seems tired"));
  assert.ok(s.includes("384,400"));
  assert.ok(s.includes("Owner: hi"));
  assert.ok(chatSystem({ persona: "argus", style: "professional", me: "Argus", address: "sir", wit: "lots", askBack: "often" }).includes("No jokes."));
  assert.ok(chatSystem({ persona: "argus", me: "Argus", address: "sir", wit: "light", askBack: "never", more: true }).includes("six sentences"));
  const buddy = chatSystem({ persona: "buddy", me: "CRT Bot", address: "sir", name: "Sam", wit: "lots", askBack: "often" });
  assert.ok(buddy.includes("desk robot") && buddy.includes("Sam") && !buddy.includes("“sir”"));
  const long = chatSystem({ persona: "neutral", me: "Omnex", address: "none", wit: "neutral", askBack: "never", history: "x".repeat(5000), facts: "y".repeat(5000) });
  assert.ok(long.length <= 3900);
});

test("follow-up context: the last few minutes only; 'tell me more' finds the last question", () => {
  const m = new ConvoMemory();
  m.add({ who: "owner", text: "how far is the moon", at: 1000 });
  m.add({ who: "me", text: "About 384,000 km, sir.", at: 2000, route: "hard", model: "qwen4" });
  m.add({ who: "owner", text: "tell me more", at: 3000, intent: "more" });
  assert.equal(m.lastAsked(3500).text, "how far is the moon");
  assert.equal(m.lastReply(3500).text, "About 384,000 km, sir.");
  assert.equal(m.recent(3000 + CONVO_WINDOW_MS + 1).length, 0);
  const h = historyBlock([{ who: "owner", text: "hi", at: 1 }, { who: "me", text: "Hello.", at: 2 }], "Argus");
  assert.equal(h, "Owner: hi\nArgus: Hello.");
  assert.ok(historyBlock(Array.from({ length: 50 }, (_, i) => ({ who: "owner", text: `line ${i} ${"z".repeat(80)}`, at: i })), "A", 300).length <= 300);
  assert.ok(leansBack("what about tomorrow"));
  assert.ok(leansBack("do that again"));
  assert.ok(!leansBack("how far is the moon"));
});

test("learning lives in the one brain: ratings, avoided replies, misses survive a save", () => {
  let b = emptyBrain();
  b = addRating(b, { at: 5, q: "why do cats purr", reply: "No idea.", model: "qwen3:1.7b", route: "quick", good: false });
  b = avoidLine(b, "Think nothing of it, sir. I certainly shan't.");
  b = avoidLine(b, "think nothing of it, sir. i certainly shan't.");
  b = noteMiss(b, "frobnicate the wiggles");
  const back = parseBrain(JSON.stringify(b));
  assert.equal(back.chat.ratings.length, 1);
  assert.equal(back.chat.ratings[0].kind, "why");
  assert.equal(back.chat.avoid.length, 1);
  assert.equal(back.chat.misses[0].text, "frobnicate the wiggles");
  // Older brains without the conversation part load fine.
  assert.deepEqual(parseBrain(JSON.stringify({ corrections: [] })).chat, emptyChat());
  assert.deepEqual(parseChat({ ratings: [{ bad: 1 }], avoid: [3, "ok"] }).avoid, ["ok"]);
});

test("question kinds and the nightly tune (bad ratings on the quick model move a kind to the strong one)", () => {
  assert.equal(questionKind("Why is the sky blue"), "why");
  assert.equal(questionKind("is it raining"), "yesno");
  assert.equal(questionKind("I like trains"), "chat");
  const now = 40 * DAY;
  let b = emptyBrain();
  for (let i = 0; i < 3; i++) b = addRating(b, { at: now - DAY, q: `why thing ${i}`, reply: "x", model: "q", route: "quick", good: false });
  b = addRating(b, { at: now - DAY, q: "why else", reply: "x", model: "q", route: "quick", good: true });
  b = addRating(b, { at: now - DAY, q: "how come", reply: "x", model: "q", route: "quick", good: false });
  b = addRating(b, { at: now - 35 * DAY, q: "what old", reply: "x", model: "q", route: "quick", good: false });
  b = addRating(b, { at: now - 35 * DAY, q: "what old 2", reply: "x", model: "q", route: "quick", good: false });
  assert.deepEqual(badKinds(b.chat.ratings, now), ["why"]);
  const r = tuneChat(b, now);
  assert.deepEqual(r.brain.chat.preferHard, ["why"]);
  assert.ok(r.note.includes("“why” questions"));
  assert.equal(tuneChat(r.brain, now).note, null);
});

test("weekly report: misunderstood phrases, most often first", () => {
  const now = 20 * DAY;
  let b = emptyBrain();
  b = { ...b, mistakes: [{ id: 1, at: now - DAY, heard: "open the wobble", ran: "", failed: "notFound" }, { id: 2, at: now - 2 * DAY, heard: "Open the wobble", ran: "", failed: "unsure" }, { id: 3, at: now - 9 * DAY, heard: "old one", ran: "", failed: "notFound" }] };
  b = noteMiss(b, "frobnicate", now - DAY);
  const r = weeklyReport(b, now);
  assert.ok(r.startsWith("This week I misunderstood “open the wobble” (2×), “frobnicate”"), r);
  assert.ok(!r.includes("old one"));
  assert.equal(weeklyReport(emptyBrain(), now), null);
});

test("autopilot runs the conversation tune nightly and the report weekly", async () => {
  const calls = [];
  const deps = { practice: async () => "p", retrain: async () => "r", chatTune: async () => (calls.push("tune"), "tuned"), chatReport: async () => (calls.push("report"), "report"), log: () => {} };
  const n = await runJob("nightly", deps);
  assert.ok(n.includes("tuned"));
  const w = await runJob("weekly", deps);
  assert.ok(w.includes("report"));
  assert.deepEqual(calls, ["tune", "tune", "report"]);
});

test("signature touches: greeting once every few hours, styled acks, status quips, gentle mood", () => {
  const base = { argus: true, on: true, proactivity: "matters", awayMs: 30 * 60_000, lastGreet: 0, now: 10 * GREET_GAP_MS, quiet: false, fullscreen: false };
  assert.ok(greetDue(base));
  assert.ok(!greetDue({ ...base, proactivity: "asked" }));
  assert.ok(!greetDue({ ...base, lastGreet: base.now - 60_000 }));
  assert.ok(!greetDue({ ...base, awayMs: 60_000 }));
  assert.ok(!greetDue({ ...base, argus: false }));
  assert.equal(timeGreeting(15, { address: "sir" }, 0), "Good afternoon, sir.");
  assert.ok(/midnight oil|late/.test(timeGreeting(1, { address: "sir" }, 0)));
  assert.equal(styleAck("Done.", "argus", { address: "sir" }, 0), "Consider it done, sir.");
  assert.equal(styleAck("Done.", "buddy", { address: "sir" }, 0), "Done.");
  assert.equal(styleAck("Opened Notes.", "argus", { address: "sir" }, 0), "Opened Notes.");
  assert.equal(styleAck("Done.", "argus", { address: "sir" }, 0, true), "Done.");
  assert.equal(statusQuip(null, { address: "sir" }), "All systems nominal, sir.");
  assert.ok(statusQuip({ cpu: 12, gpuTemp: 55 }, { address: "none" }).startsWith("All systems nominal. Processor at 12 percent"));
  assert.ok(statusQuip({ cpu: 95 }, { address: "sir" }).includes("warm"));
  assert.ok(offerOk({ on: true, proactivity: "matters", lastOffer: 0, now: 10 * DAY, mood: "tired" }));
  assert.ok(!offerOk({ on: true, proactivity: "asked", lastOffer: 0, now: 10 * DAY, mood: "tired" }));
  assert.ok(!offerOk({ on: true, proactivity: "very", lastOffer: 10 * DAY - 60_000, now: 10 * DAY, mood: "tired" }));
  assert.ok(!offerOk({ on: true, proactivity: "very", lastOffer: 0, now: 10 * DAY, mood: "happy" }));
  assert.equal(moodFromFace("sad"), "sad");
  assert.equal(moodFromFace("nod"), "");
});
