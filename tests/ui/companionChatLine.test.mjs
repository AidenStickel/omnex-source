// Companion Part 1d: the small line under each answer, "AI · time · tokens · cost", and how long each answer took.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { aiLabel, cost, duration, msgLine, speed, tokens, trackTimes, trimTimes } from "../../src/lib/companion/chat/line.ts";

const msg = (o) => ({ id: "a1", role: "assistant", status: "complete", providerId: "claude-cli", model: "claude-sonnet-4-5", createdAt: 0, inputTokens: 1200, outputTokens: 300, costUsd: 0.0042, ...o });

test("the line: AI · time · tokens · cost", () => {
  assert.equal(msgLine(msg(), 4200), "Claude (sonnet-4-5) · 4.2 s · 1.5k tokens · $0.004");
  assert.equal(msgLine(msg({ providerId: "lmstudio", model: "qwen/qwen3-8b", costUsd: null }), 950), "Home AI (qwen3-8b) · 0.9 s · 1.5k tokens · free");
  assert.equal(msgLine(msg({ providerId: "openai", model: "gpt-5", costUsd: 0.12, inputTokens: 40, outputTokens: 60 }), 125_000), "ChatGPT (5) · 2 min 5 s · 100 tokens · $0.12");
  // Plan sign-ins report no cost: left out. No tokens: left out. Unknown time: the time of day.
  const l = msgLine(msg({ costUsd: null, inputTokens: null, outputTokens: null }), null);
  assert.match(l, /^Claude \(sonnet-4-5\) · \d{1,2}:\d{2}/);
  assert.equal(l.split(" · ").length, 2);
});

test("the parts", () => {
  assert.equal(aiLabel("deepseek", "deepseek-chat"), "DeepSeek (deepseek-chat)");
  assert.equal(aiLabel(null, null), "AI");
  assert.equal(aiLabel("gemini", "gemini-2.5-pro"), "Gemini (gemini-2.5-pro)");
  assert.equal(duration(60_000), "1 min");
  assert.equal(duration(-5), "0.0 s");
  assert.equal(tokens(980), "980 tokens");
  assert.equal(tokens(12_400), "12k tokens");
  assert.equal(cost(0, false), "$0");
  assert.equal(cost(1.5, false), "$1.50");
  assert.equal(cost(null, false), "");
  assert.equal(cost(0.5, true), "free");
  assert.equal(speed(msg(), 3000), 100);
  assert.equal(speed(msg(), null), null);
});

test("timing: from the question to the end of the answer", () => {
  const user = { id: "u1", role: "user", status: "complete", providerId: null, model: null, createdAt: 10_000, inputTokens: null, outputTokens: null, costUsd: null };
  let t = {};
  t = trackTimes(t, [user, msg({ status: "streaming", createdAt: 11_000 })], 11_500);
  assert.deepEqual(t, { a1: { s: 11_500 } });
  const same = trackTimes(t, [user, msg({ status: "streaming" })], 12_000);
  assert.equal(same, t, "nothing changed: same object");
  t = trackTimes(t, [user, msg({ status: "complete" })], 14_200);
  assert.deepEqual(t, { a1: { ms: 4200 } });
  assert.equal(trackTimes(t, [user, msg()], 99_000), t, "finished answers keep their time");
  // An answer seen only after it finished (an old chat) gets no time.
  assert.deepEqual(trackTimes({}, [user, msg({ id: "old" })], 5), {});
  const many = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`m${i}`, { ms: i }]));
  const kept = trimTimes(many);
  assert.equal(Object.keys(kept).length, 200);
  assert.ok("m249" in kept && !("m0" in kept));
});
