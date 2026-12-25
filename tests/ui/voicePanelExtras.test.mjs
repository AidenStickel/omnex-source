// Voice extras: quiet hours and Mute replies (text only, no spoken replies), and "You could also say …" tips.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { inHours, muteFor, mutedUntil, parseQuiet, quietNow, setQuiet, unmute } from "../../src/lib/voice/v3/quiet.ts";
import { applyLadderSettings } from "../../src/lib/voice/v3/ladderPrefs.ts";
import { markTip, tipFor } from "../../src/lib/voice/v3/tips.ts";

const at = (h, m = 0) => new Date(2026, 11, 25, h, m).getTime();

test("quiet hours cross midnight; a broken setting is never quiet", () => {
  const q = parseQuiet('{"on":true,"from":"22:00","to":"07:00"}');
  assert.deepEqual(q, { on: true, from: "22:00", to: "07:00" });
  assert.equal(inHours(q, at(23)), true);
  assert.equal(inHours(q, at(3)), true);
  assert.equal(inHours(q, at(7)), false);
  assert.equal(inHours(q, at(12)), false);
  const day = parseQuiet('{"on":true,"from":"13:00","to":"14:00"}');
  assert.equal(inHours(day, at(13, 30)), true);
  assert.equal(inHours(day, at(14, 1)), false);
  assert.equal(inHours(parseQuiet("junk"), at(23)), false);
  assert.equal(inHours(parseQuiet('{"on":true,"from":"9pm","to":"7"}'), at(23)), false);
  assert.equal(inHours({ ...q, on: false }, at(23)), false);
});

test("quiet hours come from settings and silence replies", () => {
  applyLadderSettings({ "device.voice.quietHours": '{"on":true,"from":"22:00","to":"07:00"}' });
  assert.equal(quietNow(at(23)), true);
  assert.equal(quietNow(at(12)), false);
  setQuiet(parseQuiet(""));
  assert.equal(quietNow(at(23)), false);
});

test("Mute replies for 1 hour, then they speak again", () => {
  muteFor(3_600_000, at(12));
  assert.equal(mutedUntil(), at(13));
  assert.equal(quietNow(at(12, 59)), true);
  assert.equal(quietNow(at(13, 1)), false);
  muteFor(3_600_000, at(12));
  unmute();
  assert.equal(quietNow(at(12, 30)), false);
});

const PLAY = [{ action: "media", args: { op: "play" } }];
const EX = [{ phrase: "play", steps: PLAY }, { phrase: "play the music", steps: PLAY }, { phrase: "open notes", steps: [{ action: "open_page", args: { page: "notes" } }] }];

test("a tip only when a known wording is at least 2 words shorter, once per command per day", () => {
  const now = at(12);
  const tip = tipFor("could you please resume the music", PLAY, EX, {}, now);
  assert.equal(tip, "You could also say “play”.");
  assert.equal(tipFor("play the music", PLAY, EX, {}, now), "You could also say “play”.", "2 words shorter");
  assert.equal(tipFor("play it", PLAY, EX, {}, now), null, "only 1 word shorter");
  const shown = markTip({}, PLAY, now);
  assert.equal(tipFor("could you please resume the music", PLAY, EX, shown, now), null, "once a day");
  assert.equal(tipFor("could you please resume the music", PLAY, EX, shown, now + 86_400_000), "You could also say “play”.", "the next day again");
  assert.equal(tipFor("open my notes please now", [{ action: "open_page", args: { page: "notes" } }], EX, {}, now), "You could also say “open notes”.");
  assert.equal(tipFor("anything", [], EX, {}, now), null);
});
