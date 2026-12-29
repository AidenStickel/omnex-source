// Smarter conversation (owner's 20 answers, 2026-12-27): small-talk matching and the canned replies per personality.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanSmall, smallTalkLead, smallTalkOf } from "../../src/lib/convo/smalltalk.ts";
import { addressOf, allLines, ASK_CHANCE, fill, momentLine, replyFor, replyTable, timeOfDay, warmLines } from "../../src/lib/convo/replies.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { CATALOG } from "../../src/lib/voice/catalog.ts";

const seq = (...xs) => {
  let i = 0;
  return () => xs[i++ % xs.length];
};

test("thanks in every common form, with or without a name, is thanks", () => {
  const forms = ["thank you", "Thank you!", "thanks", "Thanks Argus", "thanks, Argus.", "thank you Argus", "Argus, thank you", "hey Argus thanks", "thanks buddy", "thanks bot", "thank you so much", "thank you very much", "thanks a lot", "thanks a bunch", "thanks a million", "many thanks", "cheers", "cheers mate", "thx", "ty", "much appreciated", "I appreciate it", "I appreciate that", "appreciate it", "thanks for that", "thanks for the help", "thank you for your help", "thanks for everything", "ok thanks", "okay thank you", "great, thanks", "perfect thanks", "awesome thanks Argus", "oh thanks", "thanks again", "thank you kindly", "that helps", "that's helpful", "very helpful", "Thanks, sir", "thanks man", "thank u"];
  for (const f of forms) assert.equal(smallTalkOf(f), "thanks", f);
});

test("other small talk: praise, hello, bye, good night, how are you, sorry, laughs, moods", () => {
  const cases = {
    praise: ["you're the best", "you are awesome", "good job", "nice work", "well done", "great job Argus", "you rock", "that was perfect", "you're a genius", "good bot"],
    love: ["I love you", "love you buddy"],
    hello: ["hello", "hi", "hey", "hi there", "hello Argus", "hey Argus", "howdy", "yo"],
    morning: ["good morning", "morning Argus"],
    evening: ["good evening"],
    goodnight: ["good night", "goodnight Argus", "night night", "sweet dreams"],
    bye: ["see you later", "see ya", "catch you later", "talk to you later", "gotta go", "bye Argus"],
    howAreYou: ["how are you", "how are you doing", "how's it going", "how are you today", "you okay", "how have you been", "how was your day"],
    whatsUp: ["what's up", "sup", "what's new"],
    whoAreYou: ["who are you", "what's your name", "tell me about yourself"],
    sorry: ["sorry", "my bad", "oops", "sorry about that"],
    laugh: ["lol", "haha", "hahaha", "that's funny", "good one"],
    noWorries: ["no worries", "it's fine", "forget it", "you're welcome"],
    insult: ["you're useless", "you are stupid", "I hate you", "bad bot"],
    present: ["are you there", "can you hear me", "Argus?", "you there"],
    tired: ["I'm tired", "I'm so exhausted", "long day"],
    stressed: ["I'm stressed", "ugh", "this is so frustrating", "rough day"],
    sad: ["I'm sad", "I feel down"],
    happy: ["I'm happy", "what a great day"],
    bored: ["I'm bored", "this is boring"],
    more: ["tell me more", "go on", "elaborate", "keep going"],
    ack: ["ok", "cool", "nice", "got it", "makes sense", "interesting", "sounds good"],
  };
  for (const [intent, list] of Object.entries(cases)) for (const t of list) assert.equal(smallTalkOf(t), intent, t);
});

test("real commands and questions are not small talk", () => {
  for (const t of ["open spotify", "thanks open spotify please now", "what is the capital of France", "turn the lights blue", "set a timer for 5 minutes", "how far is the moon", "play some music", "I think the meeting went well yesterday"]) assert.equal(smallTalkOf(t), null, t);
});

test("small talk at the start hands the rest on: 'thanks, open Spotify'", () => {
  assert.deepEqual(smallTalkLead("thanks, open Spotify"), { intent: "thanks", rest: "open Spotify" });
  assert.deepEqual(smallTalkLead("Thanks Argus, open Spotify"), { intent: "thanks", rest: "open Spotify" });
  assert.deepEqual(smallTalkLead("thank you so much, now play some music"), { intent: "thanks", rest: "now play some music" });
  assert.deepEqual(smallTalkLead("hey, what time is it"), { intent: "hello", rest: "what time is it" });
  assert.equal(smallTalkLead("open Spotify"), null);
  assert.equal(smallTalkLead("thanks"), null);
  // The trailing-thanks form still matches as a command (FILLER_END in commands.ts).
  assert.ok(matchCommand("open spotify thanks"));
});

test("names and fillers are dropped before matching", () => {
  assert.equal(cleanSmall("Oh, thanks Argus!"), "thanks");
  assert.equal(cleanSmall("well thank you buddy"), "thank you");
});

test("'thank you' is no longer the Hello command", () => {
  const hello = CATALOG.find((e) => e.describe === "Hello");
  assert.ok(hello);
  assert.ok(!hello.phrases.join(" ").includes("thank"));
  const st = matchCommand("thank you");
  assert.ok(!st || st.action !== "greet", JSON.stringify(st));
  assert.equal(matchCommand("hello")?.action, "greet");
});

test("every phrase has replies for Argus, CRT Bot and plain voice", () => {
  for (const [intent, by] of Object.entries(replyTable)) for (const p of ["argus", "buddy", "neutral"]) assert.ok(by[p]?.plain?.length, `${intent}/${p}`);
});

const base = { persona: "argus", address: "sir", wit: "light", askBack: "never", hour: 15 };

test("Argus: a dry butler who says sir by default; thanks never gets a hello", () => {
  const r = replyFor("thanks", { ...base, rnd: () => 0.9 });
  assert.ok(/sir/.test(r), r);
  assert.ok(!/^(hi|hello)\b/i.test(r), r);
  const buddy = replyFor("thanks", { ...base, persona: "buddy", rnd: () => 0.1 });
  assert.ok(!/sir/.test(buddy), buddy);
  const plain = replyFor("thanks", { ...base, persona: "neutral", rnd: () => 0.1 });
  assert.ok(["You're welcome.", "No problem.", "Glad to help."].includes(plain), plain);
});

test("form of address: sir, the first name, or nothing; only Argus uses it", () => {
  assert.equal(addressOf({ persona: "argus", address: "sir" }), ", sir");
  assert.equal(addressOf({ persona: "argus", address: "name", name: "Sam Smith" }), ", Sam");
  assert.equal(addressOf({ persona: "argus", address: "name", name: "" }), "");
  assert.equal(addressOf({ persona: "argus", address: "none" }), "");
  assert.equal(addressOf({ persona: "buddy", address: "sir" }), "");
  assert.equal(fill("Good {tod}{a}.", { persona: "argus", address: "none", hour: 9 }), "Good morning.");
});

test("replies don't repeat back to back", () => {
  const o = { ...base, rnd: seq(0.1, 0.1, 0.1, 0.1) };
  const a = replyFor("thanks", o);
  const b = replyFor("thanks", o);
  assert.notEqual(a, b);
});

test("wit: neutral never picks witty lines; serious (at work) is plain with no question", () => {
  const witty = new Set(replyTable.thanks.argus.witty.map((l) => fill(l, { persona: "argus", address: "sir", hour: 12 })));
  for (let i = 0; i < 20; i++) assert.ok(!witty.has(replyFor("thanks", { ...base, wit: "neutral", rnd: () => (i % 10) / 10 })));
  const s = replyFor("howAreYou", { ...base, wit: "lots", askBack: "often", serious: true, rnd: () => 0.01 });
  assert.ok(!s.includes("?"), s);
});

test("asking back: at most one question, never with 'only answers'", () => {
  assert.equal(ASK_CHANCE.never, 0);
  const r = replyFor("howAreYou", { ...base, askBack: "often", rnd: () => 0.01 });
  assert.equal((r.match(/\?/g) ?? []).length, 1, r);
  const n = replyFor("howAreYou", { ...base, askBack: "never", rnd: () => 0.01 });
  assert.ok(!n.includes("?"), n);
});

test("'good morning' at 3 pm gets a gentle note from Argus; lines avoided are skipped", () => {
  assert.ok(/noon|afternoon/i.test(replyFor("morning", { ...base, hour: 15, rnd: () => 0.2 })));
  const avoid = replyTable.thanks.argus.plain.slice(1).map((l) => fill(l, { persona: "argus", address: "sir", hour: 15 }));
  assert.equal(replyFor("thanks", { ...base, wit: "neutral", avoid, rnd: () => 0.5 }), "You're welcome, sir.");
});

test("time of day, the warm-up lines and 'one moment'", () => {
  assert.equal(timeOfDay(8), "morning");
  assert.equal(timeOfDay(13), "afternoon");
  assert.equal(timeOfDay(21), "evening");
  const w = warmLines("argus", { address: "sir", hour: 10 });
  assert.ok(w.includes("You're welcome, sir."));
  assert.ok(allLines("buddy", { address: "sir", hour: 10 }).every((l) => !l.includes("{")));
  assert.equal(momentLine("argus", { address: "sir", hour: 10 }), "One moment, sir.");
  assert.equal(momentLine("neutral", { address: "sir", hour: 10 }), "One moment.");
});
