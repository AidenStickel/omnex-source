// Voice extras: the brain view in the Memory sheet — the closest meanings for a phrase, the commands it mixes
// up most, and what the small model scored. Fake embeddings only. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { MeaningIndex } from "../../src/lib/voice/v3/meaning.ts";
import { confusions, modelInfo } from "../../src/lib/voice/v3/brainView.ts";
import { emptyBrain, logRun, markWrong } from "../../src/lib/voice/v3/learning.ts";
import { fakeEmbed } from "./fakeEmbed.mjs";

const S = (action, op) => [{ action, args: op ? { op } : {} }];

test("the top 5 closest meanings, one row per meaning, best first", async () => {
  const ix = new MeaningIndex();
  const ex = [
    { phrase: "play the music", steps: S("media", "play"), source: "builtin" },
    { phrase: "play music", steps: S("media", "play"), source: "quiz" },
    { phrase: "pause the music", steps: S("media", "pause"), source: "builtin" },
    { phrase: "next song", steps: S("media", "next"), source: "builtin" },
    { phrase: "volume up", steps: S("volume", "up"), source: "builtin" },
    { phrase: "open notes", steps: S("open_page"), source: "builtin" },
    { phrase: "lock the computer", steps: S("power", "lock"), source: "builtin" },
  ];
  await ix.build(ex, fakeEmbed());
  const [v] = await fakeEmbed()(["play the music please"]);
  const top = ix.top(v, 5);
  assert.equal(top.length, 5);
  assert.equal(top[0].ex.phrase, "play the music");
  assert.equal(new Set(top.map((t) => JSON.stringify(t.ex.steps))).size, 5, "one row per meaning");
  for (let i = 1; i < top.length; i++) assert.ok(top[i - 1].score >= top[i].score);
  assert.deepEqual(new MeaningIndex().top(v, 5), []);
});

test("the confusion list counts what ran against what it should have been", () => {
  let b = emptyBrain();
  for (let i = 0; i < 3; i++) {
    const r = logRun(b, `stop it ${i}`, "Pause the music", i);
    b = markWrong(r.brain, r.id, "stop the timer", i);
  }
  const r = logRun(b, "open no bad", "Open the app notepad", 9);
  b = markWrong(r.brain, r.id, "open notes", 9);
  const f = logRun(b, "mumble", "", 10, { failed: "notFound" });
  b = markWrong(f.brain, f.id, "open notes", 10);
  const c = confusions(b, 5);
  assert.deepEqual(c[0], { ran: "Pause the music", meant: "stop the timer", n: 3 });
  assert.equal(c.length, 2, "failures that ran nothing aren't mix-ups");
});

test("the small model's held-out score and last retrain", () => {
  assert.deepEqual(modelInfo(JSON.stringify({ v: 1, model: "x", heldOut: 0.91, nn: 0.85, at: 5 })), { heldOut: 91, nn: 85, at: 5, used: true, vetoed: false });
  assert.deepEqual(modelInfo(JSON.stringify({ v: 1, model: "x", heldOut: 0.8, nn: 0.85, at: 5, vetoed: true })), { heldOut: 80, nn: 85, at: 5, used: false, vetoed: true });
  assert.equal(modelInfo(""), null);
  assert.equal(modelInfo("junk"), null);
});
