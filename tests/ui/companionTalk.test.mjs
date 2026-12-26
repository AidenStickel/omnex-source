// The "How much it talks" slider (owner, 2026-12-26): Silent (bubble only) · Some · Normal · More.
import test from "node:test";
import assert from "node:assert/strict";
import { answersAloud, chatterAloud, commentsAt, TALK_STEPS } from "../../src/lib/companion/talk.ts";
import { decodeCompanion, COMPANION_DEFAULTS } from "../../src/lib/companion/settings.ts";

test("four steps, Normal by default", () => {
  assert.equal(TALK_STEPS.length, 4);
  assert.equal(COMPANION_DEFAULTS.talk, 2);
  assert.equal(decodeCompanion({ "companion.talk": "9" }).talk, 3);
  assert.equal(decodeCompanion({ "companion.talk": "-2" }).talk, 0);
});

test("Silent never speaks; Some speaks only answers; Normal and More speak its own lines too", () => {
  assert.deepEqual([0, 1, 2, 3].map((l) => answersAloud(l)), [false, true, true, true]);
  assert.deepEqual([0, 1, 2, 3].map((l) => chatterAloud(l)), [false, false, true, true]);
});

test("More talking comments one step more often; the others keep the Comments setting", () => {
  assert.equal(commentsAt(1, 3), 2);
  assert.equal(commentsAt(3, 3), 3);
  assert.equal(commentsAt(0, 3), 0, "comments off stays off");
  assert.equal(commentsAt(2, 2), 2);
  assert.equal(commentsAt(2, 0), 2);
});
