// Fast Brain step 1, Task 5: the reply voice switch; the default keeps Argus's cloned voice (owner decides).
// Run: node --test tests/ui/replyVoice.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReplyVoice, replyMode, replyVoiceFor } from "../../src/lib/voice/v3/replyVoice.ts";

test("the three settings for both kinds", () => {
  assert.equal(replyVoiceFor("set-line", "clone"), "clone");
  assert.equal(replyVoiceFor("answer", "clone"), "clone");
  assert.equal(replyVoiceFor("set-line", "fast"), "kokoro");
  assert.equal(replyVoiceFor("answer", "fast"), "kokoro");
  assert.equal(replyVoiceFor("set-line", "auto"), "clone");
  assert.equal(replyVoiceFor("answer", "auto"), "kokoro");
});

test("default is the cloned voice; only a cloned-voice reply moves, and only with Kokoro ready", () => {
  assert.equal(parseReplyVoice(undefined), "clone");
  assert.equal(parseReplyVoice("weird"), "clone");
  assert.equal(replyMode("server", true, true, "clone"), "server");
  assert.equal(replyMode("server", true, true, "auto"), "natural");
  assert.equal(replyMode("server", false, true, "auto"), "server");
  assert.equal(replyMode("server", true, false, "fast"), "server", "Kokoro not ready: unchanged");
  assert.equal(replyMode("cloud", true, true, "fast"), "cloud");
});
