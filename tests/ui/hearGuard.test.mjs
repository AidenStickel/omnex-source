// Hearing guards (2026-12-27): whisper's inventions on silence, letter soup, Omnex's own sentences, the limiter.
import test from "node:test";
import assert from "node:assert/strict";
import { chattable, EchoMemory, isGarbled, isPhantom, softClipCurve, speechStats } from "../../src/lib/voice/v3/hearGuard.ts";
import { routeOf } from "../../src/lib/convo/classify.ts";
import { resolve } from "../../src/lib/voice/v3/resolve.ts";
import { emptyBrain } from "../../src/lib/voice/v3/learning.ts";
import { emptyStore } from "../../src/lib/voice/learned.ts";

const tone = (sec, amp, rate = 16000) => Float32Array.from({ length: Math.round(sec * rate) }, (_, i) => amp * Math.sin((2 * Math.PI * 220 * i) / rate));

test("speech stats: silence has no voiced time, a tone has its length", () => {
  assert.equal(speechStats(new Float32Array(16000), 16000).voicedMs, 0);
  const s = speechStats(tone(0.5, 0.2), 16000);
  assert.ok(s.voicedMs >= 480 && s.voicedMs <= 500, String(s.voicedMs));
});

test("phantoms: whisper's silence phrases are dropped; a real spoken 'thank you' is kept", () => {
  const silent = { voicedMs: 0, peak: 0.001 };
  const spoken = { voicedMs: 520, peak: 0.2 };
  assert.ok(isPhantom("Thank you.", silent));
  assert.ok(isPhantom("You", silent));
  assert.ok(isPhantom("Thanks for watching!", spoken), "never something said to Omnex");
  assert.ok(isPhantom("", spoken));
  assert.ok(!isPhantom("Thank you.", spoken));
  assert.ok(!isPhantom("Hey Argus, move to second monitor.", silent), "only the known phrases");
  assert.ok(!isPhantom("Thank you.", null), "no audio facts: keep it");
});

test("garbled: letter soup is caught, real short commands are not", () => {
  assert.ok(isGarbled("OX-O-D-2"));
  assert.ok(isGarbled("k t 4r zx"));
  assert.ok(!isGarbled("go to tv"));
  assert.ok(!isGarbled("Go to monitor 1"));
  assert.ok(!isGarbled("What is the capital of Australia?"));
  assert.ok(!isGarbled("open up"));
});

test("chattable: two real words or more", () => {
  assert.ok(!chattable("and"));
  assert.ok(!chattable("OX-O-D-2"));
  assert.ok(chattable("tell me a joke"));
});

test("echo memory: an earlier sentence of a long answer is still caught; short replies and later words are not", () => {
  const m = new EchoMemory(8000);
  m.add("The Moon is about three hundred eighty four thousand kilometers away.", 0);
  m.add("That is roughly thirty Earths lined up.", 2000);
  assert.ok(m.has("the moon is about three hundred eighty four thousand kilometers", 5000));
  assert.ok(!m.has("yes", 5000), "under 3 words");
  assert.ok(!m.has("the moon is about three hundred eighty four thousand kilometers", 9000), "expired");
  assert.ok(!m.has("open spotify and play some music", 3000));
});

test("limiter curve: unchanged under 0.7, never above 1, a 1.5 peak bends under 1", () => {
  const c = softClipCurve(1025);
  const at = (x) => c[Math.round(((x / 2 + 1) / 2) * 1024)];
  assert.ok(Math.abs(at(0.5) - 0.5) < 0.01);
  assert.ok(Math.max(...c) <= 1 && Math.min(...c) >= -1);
  assert.ok(at(1.5) < 1 && at(1.5) > 0.9);
});

test("router: a stray word or letter soup is not sent to the chat brain; a real sentence is", () => {
  const ctx = { brain: emptyBrain(), memory: {}, macros: [], learned: emptyStore() };
  const decided = (d) => ({ kind: d.kind, actions: d.kind === "run" ? d.steps.map((s) => (s.action === "companion" ? `companion:${s.args.op}` : s.action)) : [], via: d.kind === "run" ? d.via : undefined });
  const C = { smallTalk: true, chat: true, persona: "argus", sinceReply: Number.POSITIVE_INFINITY, brain: true };
  const route = (t) => routeOf(t, decided(resolve(t, ctx)), C);
  assert.notEqual(route("and").kind, "chat");
  assert.notEqual(route("zx qv").kind, "chat");
  assert.equal(route("tell me something interesting about owls").kind, "chat");
});

test("spoken sums and amounts are words, not letter soup", () => {
  for (const t of ["what's 7.5 times 8", "what's 18% of 64", "what's 23 times 47", "set volume to 40", "volume 40", "6 times 7"]) assert.equal(isGarbled(t), false, t);
  for (const t of ["OX-O-D-2", "k t 4 r", "x2 b9 3 q", "7 b 4 k", "1 2 3 4 you", "k 4 7 the", "12 34 you", "a 1 b 2 the"]) assert.equal(isGarbled(t), true, t);
});
