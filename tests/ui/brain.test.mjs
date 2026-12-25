// The portable brain: what the Brain card shows, and that it stays lazy.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { latestPerModel, NAVIGATE_EVENT, passwordProblem, restoredText, scoreText, sizeText, tuneText, verdictLine } from "../../src/lib/brain.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (f) => readFileSync(join(root, f), "utf8");
const score = (percent, o = {}) => ({ benchPassed: 20, benchCounted: 28, voicePassed: 5, voiceCounted: 6, errors: 0, percent, seconds: 10, ...o });
const tune = (thinking, style, temperature = null) => ({ settings: { thinking, temperature }, style });
const plan = (o) => ({ id: "p", from: { model: { providerId: "lmstudio", model: "old-4b" }, tune: tune("off", "plain") }, to: { providerId: "lmstudio", model: "new-8b" }, old: score(70), tries: [], best: null, verdict: "untested", offer: false, at: 0, ...o });

test("sizes, scores and settings in plain words", () => {
  assert.equal(sizeText(0, 0), "Empty");
  assert.equal(sizeText(1, 12), "1 item · about 12 tokens");
  assert.equal(sizeText(12, 3400), "12 items · about 3,400 tokens");
  assert.equal(scoreText(score(71.43)), "71.4% · benchmark 20/28 · voice 5/6");
  assert.equal(scoreText(score(50, { voiceCounted: 0, errors: 2 })), "50.0% · benchmark 20/28 · 2 no answer");
  assert.equal(scoreText(null), "–");
  assert.equal(tuneText(tune("off", "strict", 0.2)), "thinking off · temperature 0.2 · strict prompt");
  assert.equal(tuneText(tune("", "weird")), "thinking: model default · plain prompt");
});

test("the switch verdict says better, same or worse, and who stays", () => {
  const t = (p) => ({ tune: tune("off", "plain"), score: score(p), error: null });
  assert.match(verdictLine(plan({ tries: [t(75)], best: 0, verdict: "better", offer: true })), /new-8b is better by 5\.0 points \(1 setting tried\)\. You can switch\./);
  assert.match(verdictLine(plan({ tries: [t(70)], best: 0, verdict: "same", offer: true })), /scores the same/);
  assert.match(verdictLine(plan({ tries: [t(60), t(65)], best: 1, verdict: "worse" })), /worse by 5\.0 points even after tuning \(2 settings tried\)\. Omnex stays on old-4b\./);
  assert.match(verdictLine(plan({ tries: [{ tune: tune("off", "plain"), score: null, error: "x" }] })), /didn't finish/);
  assert.match(verdictLine(plan({ old: null, from: null, tries: [t(40)], best: 0, verdict: "better", offer: true })), /Nothing to compare with yet/);
});

test("the newest result per model, and password rules", () => {
  const r = (model, at) => ({ id: `${model}${at}`, at, providerId: "lmstudio", model, kind: "test", tune: tune("off", "plain"), score: score(1) });
  assert.deepEqual(latestPerModel([r("a", 1), r("b", 5), r("a", 9)]).map((x) => x.id), ["a9", "b5"]);
  assert.equal(passwordProblem("short"), "Use a password of at least 8 characters.");
  assert.equal(passwordProblem("long enough", "long enougH"), "The two passwords don't match.");
  assert.equal(passwordProblem("long enough", "long enough"), null);
  assert.equal(passwordProblem("long enough"), null, "import needs no repeat");
});

test("import results in plain words", () => {
  const none = { memories: 0, voiceCommands: 0, voiceOff: 0, settings: 0, personas: 0, rules: 0, skills: 0, tests: 0, skipped: 0 };
  assert.match(restoredText(none), /Nothing new/);
  assert.equal(restoredText({ ...none, memories: 3, voiceCommands: 2, voiceOff: 1 }), "Imported 3 memories, 2 voice commands. 1 voice command opens something from the old computer, so it is switched off until you check it.");
});

test("the Brain card stays lazy and opens from anywhere", () => {
  const page = read("src/pages/LocalModelsPage.tsx");
  assert.match(page, /const BrainCard = lazy\(\(\) => import\("\.\.\/components\/brain\/BrainCard"\)\)/);
  assert.doesNotMatch(page, /import .*BrainPanel/, "the panel is never imported by the page");
  assert.match(read("src/components/brain/BrainCard.tsx"), /lazy\(\(\) => import\("\.\/BrainPanel"\)\)/);
  assert.match(read("src/lib/api.ts"), new RegExp(`export const NAVIGATE = "${NAVIGATE_EVENT}"`), "openBrain uses the app's navigate event");
  for (const f of ["src/components/brain/BrainPanel.tsx", "src/components/brain/BrainFiles.tsx"]) {
    assert.doesNotMatch(read(f), /window\.confirm|[^.\w]confirm\(/, `${f} asks with askYes`);
  }
});
