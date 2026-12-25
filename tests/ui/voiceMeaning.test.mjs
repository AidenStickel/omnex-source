// Voice meaning ladder, rung 5: meaning-match (embeddings of every command's example phrases) and the owner's
// own small model. Fake embeddings only; never the live LM Studio. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { MeaningIndex, examplesFrom, stepsKey } from "../../src/lib/voice/v3/meaning.ts";
import { emptyBrain, addPhrasing } from "../../src/lib/voice/v3/learning.ts";
import { emptyStore } from "../../src/lib/voice/learned.ts";
import { fakeVec, fakeEmbed } from "./fakeEmbed.mjs";

const play = [{ action: "media", args: { op: "play" } }];
const pause = [{ action: "media", args: { op: "pause" } }];
const up = [{ action: "volume", args: { op: "up" } }];
const EX = [
  { phrase: "play the music", steps: play, source: "builtin" },
  { phrase: "resume the music", steps: play, source: "builtin" },
  { phrase: "pause the music", steps: pause, source: "builtin" },
  { phrase: "turn the volume up", steps: up, source: "builtin" },
];

test("the best match, its score, and the best score of a different meaning", async () => {
  const ix = new MeaningIndex();
  await ix.build(EX, fakeEmbed());
  const m = ix.match(fakeVec("resume the music please"));
  assert.ok(m);
  assert.deepEqual(m.best.steps, play);
  assert.ok(m.score > 0.7, String(m.score));
  // "second" is the closest *other* meaning (not another wording of the same command).
  assert.ok(m.second < m.score);
  assert.equal(stepsKey(m.secondEx.steps) === stepsKey(play), false);
  assert.equal(ix.size, 4);
  assert.equal(new MeaningIndex().match(fakeVec("x")), null);
});

test("rebuilding with the same examples embeds nothing; new examples embed only themselves", async () => {
  const ix = new MeaningIndex();
  const seen = [];
  const embed = async (t) => (seen.push(...t), t.map((x) => fakeVec(x)));
  await ix.build(EX, embed);
  assert.equal(seen.length, 4);
  assert.equal(ix.needsBuild(EX), false);
  await ix.build(EX, embed);
  assert.equal(seen.length, 4);
  const more = [...EX, { phrase: "louder", steps: up, source: "learned" }];
  assert.equal(ix.needsBuild(more), true);
  await ix.build(more, embed);
  assert.deepEqual(seen.slice(4), ["louder"]);
});

test("3,000 examples at 768 numbers each stay under the 4 MB store limit and round-trip", async () => {
  const ex = Array.from({ length: 3000 }, (_, i) => ({ phrase: `wording number ${i} for the command ${i % 50}`, steps: [{ action: "open_app", args: { name: `app ${i % 50}` } }], source: "quiz" }));
  const ix = new MeaningIndex();
  await ix.build(ex, fakeEmbed(768));
  const s = ix.toStore();
  assert.ok(s.length < 4 * 1024 * 1024, `${s.length} bytes`);
  JSON.parse(s);
  const back = MeaningIndex.fromStore(s);
  assert.equal(back.size, 3000);
  assert.equal(back.needsBuild(ex), false);
  const q = fakeVec("wording number 17 for the command 17", 768);
  assert.deepEqual(back.match(q).best.steps, ix.match(q).best.steps);
  assert.ok(Math.abs(back.match(q).score - ix.match(q).score) < 1e-9);
  assert.equal(MeaningIndex.fromStore("not json").size, 0);
  assert.equal(MeaningIndex.fromStore("").size, 0);
});

test("examples come from built-ins, custom commands, learned commands, phrasings and app names", () => {
  let brain = addPhrasing(addPhrasing(emptyBrain(), "fire up the tunes", play), "fire up the tunes", play);
  brain = addPhrasing(brain, "only once", up);
  const ex = examplesFrom({ brain, macros: [{ phrase: "work mode", commands: ["open notepad"] }], learned: emptyStore(), apps: ["Spotify"] });
  const by = (src) => ex.filter((e) => e.source === src);
  assert.ok(by("builtin").length > 100, `${by("builtin").length} built-in examples`);
  assert.ok(by("builtin").every((e) => e.steps.length && !e.steps.some((s) => s.missing)));
  assert.ok(by("custom").some((e) => e.phrase === "work mode"));
  assert.ok(by("learned").some((e) => e.phrase === "fire up the tunes"));
  assert.ok(!ex.some((e) => e.phrase === "only once"), "a phrasing seen once isn't an example yet");
  assert.ok(by("app").some((e) => e.phrase === "open spotify" && e.steps[0].args.name === "spotify"));
  // No phrase twice.
  assert.equal(new Set(ex.map((e) => e.phrase)).size, ex.length);
});
