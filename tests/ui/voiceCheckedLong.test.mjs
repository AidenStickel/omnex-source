// Long main-voice replies (owner, 2026-12-28: cut off early / gibberish at the end). They used to stream, and a
// stream is only checked at its opening; with the quick voice ready they now go sentence by sentence through the
// server's check, the first sentence alone so speech still starts soon.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkedChunks, speakPlan } from "../../src/lib/voice/v3/prerender.ts";

test("with the quick voice ready, long replies are checked instead of streamed", () => {
  assert.equal(speakPlan({ prepared: false, checked: true, stream: true, long: true }), "checked");
  assert.equal(speakPlan({ prepared: false, checked: false, stream: true, long: true }), "stream", "no quick voice: stream as before");
  assert.equal(speakPlan({ prepared: false, checked: false, stream: true, long: false }), "whole");
  assert.equal(speakPlan({ prepared: true, checked: true, stream: true, long: true }), "prepared", "lines made ahead keep playing as made");
});

test("the first sentence goes alone; the rest join like before", () => {
  assert.deepEqual(checkedChunks("Good evening, sir. All systems are fine. Downloads are done."), ["Good evening, sir.", "All systems are fine. Downloads are done."]);
  assert.deepEqual(checkedChunks("Just one."), ["Just one."]);
  assert.deepEqual(checkedChunks(""), []);
});
