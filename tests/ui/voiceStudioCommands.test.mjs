// Voice Studio from chat and voice: "read this in the storyteller voice", "make 5 lines for my shopkeeper".
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCommand, needsConfirm, describeStep, ACTIONS } from "../../src/lib/voice/commands.ts";
import { STUDIO_CATALOG, linesPrompt, parseLinesAnswer, studioRequest, findVoiceByWords } from "../../src/lib/voice/studioCommands.ts";

const expect = (said, args) => {
  const s = matchCommand(said);
  assert.ok(s, `no match for "${said}"`);
  assert.equal(s.action, "voice_studio", `"${said}" → ${s.action}`);
  for (const [k, v] of Object.entries(args)) assert.equal(s.args[k], v, `"${said}" ${k}: ${JSON.stringify(s.args)}`);
  return s;
};

test("read the last answer in a named voice", () => {
  expect("read this in the storyteller voice", { op: "read", voice: "storyteller" });
  expect("Read that with the Atlas voice.", { op: "read", voice: "atlas" });
  expect("read it as the narrator", { op: "read", voice: "narrator" });
  expect("read the last answer in my main voice", { op: "read", voice: "main" });
});

test("write voice lines for a character with the local AI", () => {
  expect("make 5 lines for my shopkeeper", { op: "lines", count: "5", character: "shopkeeper" });
  expect("write three voice lines for the guard about the dragon", { op: "lines", count: "3", character: "guard", about: "the dragon" });
  expect("generate 10 lines for the innkeeper", { op: "lines", count: "10" });
  // Too many at once is capped, and nonsense counts don't match.
  expect("make 500 lines for my shopkeeper", { count: "50" });
  assert.notEqual(matchCommand("make some lines for my shopkeeper")?.action, "voice_studio");
});

test("design a voice, voice the whole script, export to the game", () => {
  expect("make a new voice that sounds like a gruff old pirate", { op: "design", description: "a gruff old pirate" });
  expect("design a voice for a tiny goblin", { op: "design", description: "a tiny goblin" });
  expect("voice all the lines", { op: "batch" });
  expect("export the voice lines to godot", { op: "export", target: "godot" });
  expect("export my voice lines", { op: "export", target: "folder" });
  // Opening the page stays the ordinary page command.
  assert.equal(matchCommand("open the voice studio")?.args.page, "voice");
});

test("every studio command is safe to run without asking (nothing is sent or deleted)", () => {
  for (const e of STUDIO_CATALOG) {
    const s = matchCommand(e.example);
    assert.ok(s, e.example);
    assert.equal(needsConfirm(s), false, e.example);
    assert.ok(describeStep(s).length > 3);
  }
  assert.ok(ACTIONS.some((a) => a.id === "voice_studio"));
});

test("the studio reads a request into a plain object", () => {
  assert.deepEqual(studioRequest({ op: "lines", count: "5", character: "shopkeeper" }), { op: "lines", count: 5, character: "shopkeeper", about: "" });
  assert.deepEqual(studioRequest({ op: "read", voice: "storyteller" }), { op: "read", voice: "storyteller" });
  assert.equal(studioRequest({ op: "nope" }), null);
});

test("voices are found by name or by style words", () => {
  const voices = [
    { key: "orpheus:atlas", name: "Atlas", styles: ["assistant"] },
    { key: "orpheus:ambrose", name: "Ambrose", styles: ["storyteller", "warm"] },
    { key: "orpheus:clone:omnex-justin", name: "Omnex Justin", styles: ["main"] },
  ];
  assert.equal(findVoiceByWords(voices, "storyteller")?.key, "orpheus:ambrose");
  assert.equal(findVoiceByWords(voices, "ATLAS")?.key, "orpheus:atlas");
  assert.equal(findVoiceByWords(voices, "narrator")?.key, "orpheus:ambrose");
  assert.equal(findVoiceByWords(voices, "zzz"), null);
});

test("the local AI writes lines; its answer becomes script lines for that character", () => {
  const p = linesPrompt({ count: 5, character: "Shopkeeper", about: "selling potions", style: "fantasy game" });
  assert.ok(p.user.includes("5") && p.user.includes("Shopkeeper") && p.user.includes("selling potions"));
  assert.ok(p.system.includes("<laugh>"), "it may use emotion tags");
  const lines = parseLinesAnswer('Here you go:\n1. "Welcome, traveler!"\n2) Potions, fresh potions! <laugh>\n- Mind the shelves.\n\nShopkeeper: Anything else?\n', "Shopkeeper", 5);
  assert.deepEqual(lines, ["Welcome, traveler!", "Potions, fresh potions! <laugh>", "Mind the shelves.", "Anything else?"]);
  assert.equal(parseLinesAnswer("1. a\n2. b\n3. c", "X", 2).length, 2, "never more than asked");
  assert.deepEqual(parseLinesAnswer("<think>hmm</think>\n1. Hello", "X", 3), ["Hello"]);
});
