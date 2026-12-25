// Voice Studio: script import (TXT "NAME: line", CSV, game dialogue JSON) and character → voice mapping.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { autoMap, characterNames, parseCsv, parseDialogueJson, parseScript, parseTxt, splitNarration, unmappedCharacters, MAX_LINES } from "../../src/lib/voice/studio/script.ts";

test("TXT: NAME: line, directions in brackets or parentheses, comments and blank lines skipped", () => {
  const r = parseTxt([
    "# Act 1",
    "",
    "SHOPKEEPER: Welcome, traveler!",
    "Hero (whispering): Is it safe here?",
    "shopkeeper: [laughing] Safe as houses.",
    "The wind howls outside.",
  ].join("\n"));
  assert.equal(r.lines.length, 4);
  assert.deepEqual(r.lines.map((l) => l.character), ["Shopkeeper", "Hero", "Shopkeeper", "Narrator"]);
  assert.equal(r.lines[0].text, "Welcome, traveler!");
  assert.equal(r.lines[1].direction, "whispering");
  assert.equal(r.lines[2].direction, "laughing");
  assert.equal(r.lines[2].text, "Safe as houses.");
  assert.equal(r.lines[3].text, "The wind howls outside.");
  // Every line gets a stable, unique id.
  assert.equal(new Set(r.lines.map((l) => l.id)).size, 4);
});

test("TXT: a time like 10:30 or a URL is not a speaker name", () => {
  const r = parseTxt("Meet me at 10:30 by the gate.\nSee https://example.com for more.");
  assert.deepEqual(r.lines.map((l) => l.character), ["Narrator", "Narrator"]);
  assert.equal(r.lines[0].text, "Meet me at 10:30 by the gate.");
});

test("CSV: header names are recognized, quotes and commas inside quotes work", () => {
  const csv = 'id,Character,Line,Emotion\nshop_01,Shopkeeper,"Hello, friend. ""Buy something?""",happy\nhero_01,Hero,Maybe later.,\n';
  const r = parseCsv(csv);
  assert.equal(r.lines.length, 2);
  assert.equal(r.lines[0].key, "shop_01");
  assert.equal(r.lines[0].character, "Shopkeeper");
  assert.equal(r.lines[0].text, 'Hello, friend. "Buy something?"');
  assert.equal(r.lines[0].direction, "happy");
  assert.equal(r.lines[1].direction, undefined);
});

test("CSV: without a header, the first column is the speaker and the second the line", () => {
  const r = parseCsv("Guard,Halt!\nGuard,Who goes there?\n");
  assert.equal(r.lines.length, 2);
  assert.equal(r.lines[1].text, "Who goes there?");
  assert.equal(r.lines[0].character, "Guard");
});

test("CSV: rows with no text are skipped and reported", () => {
  const r = parseCsv("speaker,text\nGuard,\nGuard,Halt!\n");
  assert.equal(r.lines.length, 1);
  assert.ok(r.warnings.some((w) => /row 2/i.test(w)), r.warnings.join("|"));
});

test("JSON: arrays, {lines: []}, {dialogue: []}, nested conversations and id → entry maps", () => {
  const a = parseDialogueJson(JSON.stringify([{ speaker: "Guard", text: "Halt!", id: "g1", emotion: "angry" }]));
  assert.equal(a.lines[0].character, "Guard");
  assert.equal(a.lines[0].key, "g1");
  assert.equal(a.lines[0].direction, "angry");
  const b = parseDialogueJson(JSON.stringify({ lines: [{ character: "Hero", line: "Hi" }] }));
  assert.equal(b.lines[0].text, "Hi");
  const c = parseDialogueJson(JSON.stringify({ dialogue: [{ name: "Witch", dialogue: "Cackle." }] }));
  assert.equal(c.lines[0].character, "Witch");
  const d = parseDialogueJson(JSON.stringify({ conversations: [{ id: "intro", lines: [{ speaker: "Bob", text: "Yo" }] }] }));
  assert.equal(d.lines[0].text, "Yo");
  assert.equal(d.lines[0].key, "intro_1");
  const e = parseDialogueJson(JSON.stringify({ greet_1: { speaker: "Innkeeper", text: "Rooms are ten gold." } }));
  assert.equal(e.lines[0].key, "greet_1");
  assert.equal(e.lines[0].character, "Innkeeper");
});

test("JSON: broken JSON gives a plain error, never a crash", () => {
  const r = parseDialogueJson("{ nope");
  assert.equal(r.lines.length, 0);
  assert.ok(r.warnings[0].length > 0);
});

test("parseScript picks the parser from the file name, else sniffs the text", () => {
  assert.equal(parseScript("lines.csv", "speaker,text\nA,b").lines[0].character, "A");
  assert.equal(parseScript("d.json", '[{"speaker":"A","text":"b"}]').lines[0].text, "b");
  assert.equal(parseScript("script.txt", "A: b").lines[0].character, "A");
  assert.equal(parseScript("", '[{"speaker":"A","text":"b"}]').lines[0].character, "A");
  assert.equal(parseScript("", "A: b").lines[0].character, "A");
});

test("big scripts are capped and long lines are trimmed", () => {
  const many = Array.from({ length: MAX_LINES + 50 }, (_, i) => `A: line ${i}`).join("\n");
  const r = parseTxt(many);
  assert.equal(r.lines.length, MAX_LINES);
  assert.ok(r.warnings.some((w) => /only the first/i.test(w)));
  const long = parseTxt("A: " + "x".repeat(5000));
  assert.ok(long.lines[0].text.length <= 2000);
});

test("long narration splits into paragraph-sized parts that keep sentences whole", () => {
  const text = Array.from({ length: 40 }, (_, i) => `This is sentence number ${i + 1}.`).join(" ");
  const parts = splitNarration(text, 200);
  assert.ok(parts.length > 3);
  for (const p of parts) {
    assert.ok(p.length <= 200, p);
    assert.ok(/\.$/.test(p), p);
  }
  assert.equal(parts.join(" "), text);
});

const VOICES = [
  { key: "orpheus:atlas", id: "char:atlas", name: "Atlas", styles: ["assistant"], gender: "male" },
  { key: "orpheus:ambrose", id: "char:ambrose", name: "Ambrose", styles: ["storyteller", "narrator"], gender: "male" },
  { key: "orpheus:clara", id: "char:clara", name: "Clara", styles: ["warm"], gender: "female" },
];

test("character mapping: same name first, then role words (narrator → storyteller), else left for you", () => {
  const names = characterNames(parseTxt("Atlas: hi\nNarrator: Once upon a time\nGoblin: grr\nATLAS: again").lines);
  assert.deepEqual(names, ["Atlas", "Narrator", "Goblin"]);
  const map = autoMap(names, VOICES, {});
  assert.equal(map.Atlas, "orpheus:atlas");
  assert.equal(map.Narrator, "orpheus:ambrose");
  assert.equal(map.Goblin, undefined);
  assert.deepEqual(unmappedCharacters(names, map), ["Goblin"]);
});

test("character mapping keeps your earlier picks and drops voices that no longer exist", () => {
  const map = autoMap(["Atlas", "Hero"], VOICES, { Atlas: "orpheus:clara", Hero: "orpheus:gone" });
  assert.equal(map.Atlas, "orpheus:clara");
  assert.equal(map.Hero, undefined);
});

test("Omnex notes and documents become plain text to voice", async () => {
  const { plainFromDoc } = await import("../../src/lib/voice/studio/script.ts");
  assert.equal(plainFromDoc("<h1>Title</h1><p>Hello &amp; <b>welcome</b>.</p>"), "Title\nHello & welcome .");
  assert.equal(plainFromDoc(JSON.stringify({ blocks: [{ type: "p", text: "One." }, { type: "p", children: [{ text: "Two." }] }] })), "One.\nTwo.");
  assert.equal(plainFromDoc("# Heading\n**Bold** text"), "Heading\nBold text");
});
