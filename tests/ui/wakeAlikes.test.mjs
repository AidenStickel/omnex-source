// "Hey Omnex" that the speech engine writes as something else (owner, 2026-12-25: the wake word didn't work).
// Measured: Parakeet writes a lone "Hey Omnex" as "Hey I'm next." for every Windows voice and speed, while
// whisper.cpp's text ("Hey OmNex") came along as the second opinion. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { soundAlikes, strictWake, wakeText } from "../../src/lib/voice/v3/wake.ts";

test("Parakeet's spellings of “Hey Omnex” wake it", () => {
  for (const t of ["Hey I'm next.", "Hey, I'm next", "Hey I am next", "Hey im next", "Hey on next", "Hey, Omni X.", "Hey omnix", "Hey omnicks", "Hey OmNex"]) assert.equal(strictWake(t, "Hey Omnex", 4).matched, true, t);
});

test("a command after the misheard name still runs", () => {
  const m = strictWake("Hey I'm next, open notes.", "Hey Omnex", 4);
  assert.equal(m.matched, true);
  assert.equal(m.rest, "open notes.");
});

test("sound-alikes only apply to Omnex, at the start, and not in ordinary talk", () => {
  assert.equal(soundAlikes("hey i'm next", "Hey Jarvis"), "hey i'm next", "another wake phrase: unchanged");
  assert.equal(strictWake("so I'm next in line at the shop today", "Hey Omnex", 4).matched, false);
  assert.equal(strictWake("Hey there", "Hey Omnex", 4).matched, false);
  assert.equal(strictWake("Hey Omnex", "Hey Omnex", 4).matched, true);
});

test("the wake check reads both engines' text", () => {
  assert.equal(wakeText({ text: "Hey I'm Nick.", alt: "Hey OmNex" }, "Hey Omnex", 4), "Hey OmNex", "whisper heard it: use that");
  assert.equal(wakeText({ text: "Hey Omnex open notes", alt: "Hey on next open nodes" }, "Hey Omnex", 4), "Hey Omnex open notes", "both match: Parakeet's text");
  assert.equal(wakeText({ text: "turn it up", alt: null }, "Hey Omnex", 4), "turn it up");
  assert.match(fs.readFileSync(new URL("../../src/lib/voice/controller.ts", import.meta.url), "utf8"), /wakeText\(h, this\.prefs\.wakePhrase/);
});
