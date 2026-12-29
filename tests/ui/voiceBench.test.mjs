// Voice extras: benchmarks with the owner's own history — hearing (recordings, else past phrases), thinking
// (past hard phrases through each local AI), voice (the same sentences through each speaking voice) — and the
// winner rule. Fakes only. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { hearingCases, pickWinner, runBench, scoreThinking, thinkingItems, winnerNote } from "../../src/lib/voice/v3/bench.ts";
import { emptyBrain, logRun, markWrong } from "../../src/lib/voice/v3/learning.ts";

const row = (model, passed, total, ms, current = false) => ({ model, name: model.toUpperCase(), passed, total, ms, current });

test("hearing cases prefer the owner's recordings, then past phrases, no repeats, no failures", () => {
  let b = emptyBrain();
  b = logRun(b, "open notes", "Open Notes", 1, { via: "built-in" }).brain;
  b = logRun(b, "Open Notes", "Open Notes", 2, { via: "built-in" }).brain;
  b = logRun(b, "play the music", "Play", 3, { via: "built-in", clip: "20261225-1" }).brain;
  b = logRun(b, "tai pillow", "", 4, { failed: "notFound" }).brain;
  const c = hearingCases(b);
  assert.deepEqual(c, [{ text: "play the music", clip: "20261225-1" }, { text: "open notes" }]);
});

test("thinking items: phrases the AI or meaning-match answered, fixes, and practice wordings", () => {
  let b = emptyBrain();
  b = logRun(b, "resume the tunes", "Play the music", 1, { via: "local AI" }).brain;
  b = logRun(b, "open notes", "Open Notes", 2, { via: "built-in" }).brain;
  const r = logRun(b, "tai pillow", "", 3, { failed: "notFound" });
  b = markWrong(r.brain, r.id, "pause the music", 3);
  const items = thinkingItems(b, [{ phrase: "keep it going", steps: [{ action: "media", args: { op: "play" } }], source: "quiz" }]);
  assert.deepEqual(items.map((i) => i.said), ["tai pillow", "resume the tunes", "keep it going"]);
  assert.ok(items.every((i) => i.expect.length));
});

test("a thinking answer is right when its steps match", () => {
  const ok = JSON.stringify({ actions: [{ action: "media", args: { op: "pause" } }] });
  const expect = thinkingItems((() => { const r = logRun(emptyBrain(), "x", "", 1, { failed: "notFound" }); return markWrong(r.brain, r.id, "pause the music", 1); })(), [])[0].expect;
  assert.equal(scoreThinking(ok, expect), true);
  assert.equal(scoreThinking("no idea", expect), false);
});

test("the winner: clearly better (10+ points) or as good and much faster; none when the current is best", () => {
  assert.equal(pickWinner([row("a", 17, 20, 500, true), row("b", 18, 20, 600)]), null, "5 points isn't clearly better");
  assert.equal(pickWinner([row("a", 7, 10, 500, true), row("b", 9, 10, 600)])?.row.model, "b");
  assert.equal(pickWinner([row("a", 9, 10, 1000, true), row("b", 9, 10, 600)])?.row.model, "b", "as good, 40% faster");
  assert.equal(pickWinner([row("a", 10, 10, 300, true), row("b", 9, 10, 100)]), null);
  assert.equal(pickWinner([row("a", 5, 10, 300, true), { ...row("b", 0, 0, 0), error: "didn't run" }]), null);
  assert.equal(pickWinner([row("b", 9, 10, 100)]), null, "nothing to compare with");
  const w = pickWinner([row("a", 7, 10, 500, true), row("b", 9, 10, 600)]);
  assert.equal(winnerNote("hearing", w), "Benchmark: B hears your commands better (90% vs 70%). It is tested again before it is used.");
});

test("runBench: thinking runs every installed local AI on the same phrases and waits at the gate", async () => {
  let b = emptyBrain();
  const r = logRun(b, "tai pillow", "", 3, { failed: "notFound" });
  b = markWrong(r.brain, r.id, "pause the music", 3);
  const gates = [];
  const rows = await runBench("thinking", {
    brain: b, quiz: [],
    thinkingModels: async () => [{ id: "m1", name: "Small", key: "lmstudio::small", current: true }, { id: "m2", name: "Big", key: "lmstudio::big", current: false }],
    understand: async (key) => (key.endsWith("big") ? JSON.stringify({ actions: [{ action: "media", args: { op: "pause" } }] }) : "{}"),
    gate: async () => void gates.push(1),
    now: (() => { let t = 0; return () => (t += 100); })(),
  });
  assert.deepEqual(rows.map((x) => [x.model, x.passed, x.total, x.current]), [["m1", 0, 1, true], ["m2", 1, 1, false]]);
  assert.equal(gates.length, 4, "checked before each model and each prompt (review 4)");
  assert.equal(pickWinner(rows)?.row.model, "m2");
});

test("runBench: voice times each speaking voice; hearing goes to the backend with the cases", async () => {
  const v = await runBench("voice", { brain: emptyBrain(), quiz: [], voiceModels: async () => [{ id: "kokoro", name: "Kokoro", current: true }], voiceBench: async () => ({ model: "kokoro", passed: 10, total: 10, ms: 300, skipped: false, notes: [] }) });
  assert.deepEqual(v[0], { model: "kokoro", name: "Kokoro", passed: 10, total: 10, ms: 300, current: true, error: null, skipped: false });
  let sent = null;
  const b = logRun(emptyBrain(), "open notes", "Open Notes", 1, { via: "built-in" }).brain;
  await runBench("hearing", { brain: b, quiz: [], hearing: async (cases) => ((sent = cases), []) });
  assert.deepEqual(sent, [{ text: "open notes" }]);
});
