// Argus voice 2.1: how text is read aloud. The score over tests/fixtures/speakable.json (what a careful British
// butler would say) must stay at 98% or more, also after the voice server's own preparation. "added_later" holds
// sentences written after the rules (33 of those 40 were right the first time). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { speakableText, speechReady, spokenForm } from "../../src/lib/voice/speakable.ts";
import { sayText } from "../../src/lib/voice/sayText.ts";
import { cardinal, ordinal, year } from "../../src/lib/voice/sayNumbers.ts";
import { serverPrep } from "../fixtures/serverPrep.mjs";

const fx = JSON.parse(fs.readFileSync(new URL("../fixtures/speakable.json", import.meta.url), "utf8"));
const cases = Object.values(fx).filter(Array.isArray).flat();
const key = (s) => s.toLowerCase().replace(/[.,;:!?"]/g, " ").replace(/\s+/g, " ").trim();

test("the reading score is 98% or more, with and without the server's preparation", async () => {
  await speechReady;
  assert.ok(cases.length >= 200, `${cases.length} cases`);
  for (const [name, read] of [["app", (s) => speakableText(s, 4000)], ["server", (s) => serverPrep(speakableText(s, 4000))]]) {
    const wrong = cases.filter(([i, want]) => key(read(i)) !== key(want)).map(([i]) => `${i} -> ${read(i)}`);
    const score = 1 - wrong.length / cases.length;
    assert.ok(score >= 0.98, `${name}: ${(100 * score).toFixed(1)}%\n${wrong.join("\n")}`);
  }
});

test("the server's preparation changes nothing Omnex already prepared", async () => {
  await speechReady;
  for (const [i] of cases) {
    const ours = speakableText(i, 4000);
    assert.equal(key(serverPrep(ours)), key(ours), i);
    assert.doesNotMatch(ours.replace(/\(code is on screen\)/, ""), /[0-9#*_|~<>{}]/, i);
  }
});

test("ordinary words and punctuation are left alone", () => {
  for (const s of ["It's a lovely day.", "Do it and/or leave it.", "Read/write access.", "I AM SURE.", "Pick option A or B.", "A well-known fact - really.", "No. I won't."])
    assert.equal(sayText(s, []), s);
});

test("words in the pronunciation list are not rewritten, so the server still finds them", () => {
  assert.equal(sayText("SQL and GB at 5 pm", ["SQL", "GB"]), "SQL and GB at five p m");
  assert.equal(sayText("Ask Dr. Who about R2D2.", ["R2D2", "Dr."]), "Ask Dr. Who about R2D2.");
});

test("the length cap still holds", async () => {
  await speechReady;
  assert.equal(speakableText("9 ".repeat(500), 600).length <= 600, true);
  assert.equal(speakableText("", 600), "");
});

test("numbers in words", () => {
  assert.equal(cardinal(1234567), "one million two hundred and thirty four thousand five hundred and sixty seven");
  assert.equal(cardinal(2_000_005), "two million and five");
  assert.equal(ordinal(12), "twelfth");
  assert.equal(year(2005), "two thousand and five");
});

test("what the mic hears back as digits reads like what was said", async () => {
  await speechReady;
  assert.equal(spokenForm("It's 3:45 PM."), speakableText("It's 3:45 PM.", 600));
});
