// More JARVIS wit (owner's answer 11, 2026-12-27): film-style dry lines for acknowledgements, completions, errors and
// protocols, "lots" of wit by default for Argus, calm and never mean; variety, the address setting ("sir", the name,
// nothing), no line twice in a row, plain lines when serious or neutral. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { WIT_LINES, WIT_ODDS, allWit, fillWit, pickFresh, witLine, witReply } from "../../src/lib/convo/wit.ts";
import { styleAck } from "../../src/lib/convo/signature.ts";
import { replyFor, replyTable, fill, allLines } from "../../src/lib/convo/replies.ts";
import { line } from "../../src/lib/argus/talk/personality.ts";
import { TALK_DEFAULTS, decodeTalk } from "../../src/lib/argus/talk/settings.ts";
import { chatSystem } from "../../src/lib/convo/chatBrain.ts";

const seq = (...v) => {
  let i = 0;
  return () => v[i++ % v.length];
};

test("the film lines are there: 'As you wish', 'Shall I alert the media?', 'I've taken the liberty of…'", () => {
  const every = Object.keys(WIT_LINES).flatMap((k) => allWit(k, { address: "sir", p: "House Party", why: "it timed out" }));
  for (const want of ["As you wish, sir.", "Done, sir. Shall I alert the media?", "I've taken the liberty of seeing to it, sir.", "Initiating House Party protocol, sir."]) assert.ok(every.includes(want), want);
  assert.ok(every.every((l) => !/\{|\}/.test(l)), "every placeholder filled");
  assert.ok(every.every((l) => !/\b(stupid|idiot|dumb|shut up|useless)\b/i.test(l)), "never mean");
  assert.ok(replyTable.happy.argus.witty.some((l) => /alert the media/.test(l)));
  assert.ok(replyTable.praise.argus.witty.some((l) => /taken the liberty/.test(l)));
});

test("wit follows the setting: lots by default for Argus, neutral never, serious stays plain", () => {
  assert.equal(TALK_DEFAULTS.wit, "lots");
  assert.equal(decodeTalk({}).wit, "lots");
  assert.equal(decodeTalk({ "argus.wit": "light" }).wit, "light", "the owner's pick still wins");
  assert.ok(WIT_ODDS.lots > WIT_ODDS.light && WIT_ODDS.neutral === 0);
  const witty = new Set(allWit("done", { address: "sir" }).filter((l) => !WIT_LINES.done.plain.map((p) => fillWit(p, { address: "sir" })).includes(l)));
  for (let i = 0; i < 12; i++) assert.ok(!witty.has(witLine("done", { address: "sir", wit: "neutral", rnd: () => (i % 10) / 10 })), "neutral: plain");
  for (let i = 0; i < 12; i++) assert.ok(!witty.has(witLine("done", { address: "sir", wit: "lots", serious: true, rnd: () => (i % 10) / 10 })), "serious: plain");
  assert.ok(witty.has(witLine("done", { address: "sir", wit: "lots", rnd: () => 0.1 })), "lots: witty when the odds say so");
  assert.match(chatSystem({ persona: "argus", me: "Argus", address: "sir", wit: "lots", askBack: "never" }), /never mean/);
});

test("the address setting: sir, the first name, or nothing", () => {
  assert.equal(fillWit("As you wish{a}.", { address: "sir" }), "As you wish, sir.");
  assert.equal(fillWit("As you wish{a}.", { address: "name", name: "Sam Smith" }), "As you wish, Sam.");
  assert.equal(fillWit("As you wish{a}.", { address: "none" }), "As you wish.");
  assert.ok(!/sir/.test(witLine("protoStart", { address: "none", wit: "lots", p: "Gaming", rnd: () => 0.2 })));
  assert.equal(fillWit("That didn't work{a}: {why}", { address: "sir", why: "" }), "That didn't work, sir.", "no reason: no dangling colon");
});

test("no line twice in a row, and real variety over a run", () => {
  let prev = "";
  const seen = new Set();
  const rnd = seq(0.1, 0.1, 0.1, 0.1, 0.3, 0.9, 0.5);
  for (let i = 0; i < 30; i++) {
    const l = witLine("ack", { address: "sir", wit: "lots", rnd });
    assert.notEqual(l, prev, `repeat at ${i}: ${l}`);
    prev = l;
    seen.add(l);
  }
  assert.ok(seen.size >= 3, [...seen].join(" | "));
  assert.notEqual(pickFresh("t", ["a", "b"], () => 0), pickFresh("t", ["a", "b"], () => 0));
  const o = { persona: "argus", address: "sir", wit: "lots", askBack: "never", hour: 12, rnd: seq(0.1, 0.1) };
  assert.notEqual(replyFor("praise", o), replyFor("praise", o), "small talk keeps its no-repeat");
  assert.notEqual(line("done", "butler", {}, 0.5), line("done", "butler", {}, 0.5), "butler lines don't repeat back to back either");
});

test("Argus's spoken replies: a bare Done and a failure come out in his words; other replies pass through", () => {
  const a = { address: "sir" };
  assert.equal(styleAck("Done.", "argus", a, 0), "Consider it done, sir.", "without a wit level: as before");
  const done = styleAck("Done.", "argus", a, 0.1, false, "lots");
  assert.ok(allWit("done", { address: "sir" }).includes(done), done);
  const err = witReply("That didn't work: the app isn't installed", { address: "sir", wit: "lots", rnd: () => 0.1 });
  assert.match(err, /the app isn't installed\.$/);
  assert.match(err, /sir/);
  assert.equal(styleAck("Opened Notes.", "argus", a, 0.1, false, "lots"), "Opened Notes.");
  assert.equal(styleAck("Done.", "buddy", a, 0.1, false, "lots"), "Done.", "only Argus");
  assert.ok(["Done, sir.", "It's done, sir.", "All set, sir."].includes(styleAck("Done.", "argus", a, 0.1, true, "lots")), "serious: plain");
});

test("every Argus small-talk line still fills cleanly", () => {
  assert.ok(allLines("argus", { address: "sir", hour: 10 }).every((l) => !l.includes("{")));
  assert.ok(Object.values(replyTable).every((by) => (by.argus.witty ?? []).every((l) => fill(l, { persona: "argus", address: "sir", hour: 9 }).length > 3)));
});
