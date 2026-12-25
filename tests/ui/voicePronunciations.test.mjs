// Pronunciation list for the local speech server: word -> how to say it (voice lab voices/pronunciations.json).
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyPronunciations, checkEntry, fromEntries, MAX_ENTRIES, toEntries } from "../../src/lib/voice/pronunciations.ts";

test("entries come out sorted by word, case-insensitively", () => {
  assert.deepEqual(toEntries({ RovePlay: "rove play", omnex: "OM-nex", Kokoro: "koh-koh-roh" }), [
    { word: "Kokoro", say: "koh-koh-roh" },
    { word: "omnex", say: "OM-nex" },
    { word: "RovePlay", say: "rove play" },
  ]);
  assert.deepEqual(toEntries(null), []);
  assert.deepEqual(toEntries({ bad: 3 }), [], "only text values count");
});

test("saving trims, drops empty rows and keeps the last of two spellings of one word", () => {
  const r = fromEntries([
    { word: " Omnex ", say: " OM-nex " },
    { word: "", say: "nothing" },
    { word: "Tauri", say: "" },
    { word: "omnex", say: "om necks" },
  ]);
  assert.deepEqual(r.words, { omnex: "om necks" });
  assert.deepEqual(r.errors, []);
});

test("a row that is too long or uses odd characters is refused with a reason", () => {
  assert.match(checkEntry("x".repeat(61), "y") ?? "", /60/);
  assert.match(checkEntry("Omnex", "y".repeat(121)) ?? "", /120/);
  assert.match(checkEntry("a<b", "ab") ?? "", /letters/);
  assert.equal(checkEntry("GitHub", "git hub"), null);
  assert.equal(checkEntry("e.g.", "for example"), null, "dots in abbreviations are fine");
  const r = fromEntries([{ word: "x".repeat(70), say: "y" }, { word: "ok", say: "okay" }]);
  assert.deepEqual(r.words, { ok: "okay" });
  assert.equal(r.errors.length, 1);
  assert.equal(MAX_ENTRIES, 2000);
});

test("the preview replaces whole words only, any case, longest first", () => {
  const words = { Omnex: "OM-nex", "Omnex Pro": "OM-nex pro", Rove: "roav" };
  assert.equal(applyPronunciations("omnex and Omnex Pro and RovePlay", words), "OM-nex and OM-nex pro and RovePlay");
  assert.equal(applyPronunciations("Omnex's update", words), "OM-nex's update");
  assert.equal(applyPronunciations("e.g. this", { "e.g.": "for example" }), "for example this");
  assert.equal(applyPronunciations("no change", {}), "no change");
});
