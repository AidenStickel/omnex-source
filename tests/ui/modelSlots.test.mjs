// Model slots: voice phrases, picking a model by its spoken name, faster/better picks, progress text, and
// that the Models section loads lazily and asks with askYes. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { matchCommand, actionDef, describeStep } from "../../src/lib/voice/commands.ts";
import { MODEL_CATALOG } from "../../src/lib/voice/modelSlotCommands.ts";
import { betterModel, beforeAfter, fasterModel, parseSlot, progressText, resolveModel, tokens } from "../../src/lib/voice/modelSlots.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(resolve(root, p), "utf8");

const rec = (id, name, reference, o = {}) => ({
  model: { id, name, reference, installed: true, ratings: { accuracy: 8, speed: 8, quality: 8, overall: 8 }, ...(o.model ?? {}) },
  fit: { color: o.color ?? "green", label: "", place: "gpu" },
  estMs: o.estMs ?? 1000,
  measured: false,
  score: o.score ?? 7,
  reason: "",
  current: !!o.current,
});

const thinking = [
  rec("lmstudio:qwen3.5-4b", "Qwen3.5 4B", "qwen3.5-4b", { current: true, estMs: 900, score: 8.1 }),
  rec("lmstudio:qwen3-30b-a3b", "Qwen3 30B-A3B", "qwen/qwen3-30b-a3b", { color: "yellow", estMs: 3000, score: 7.4 }),
  rec("lmstudio:qwen3-8b", "Qwen3 8B", "qwen/qwen3-8b", { estMs: 1700, score: 8.3 }),
  rec("ollama:qwen3:0.6b", "Qwen3 0.6B (router)", "qwen3:0.6b", { estMs: 200, score: 6 }),
  rec("lmstudio:huge", "Huge 70B", "huge", { color: "red", estMs: 100, score: 1 }),
];

test("slot words people say map to the seven slots", () => {
  for (const [said, want] of [["thinking", "thinking"], ["the brain", "thinking"], ["hearing", "hearing"], ["speech to text", "hearing"], ["main voice", "speaking"], ["voice", null], ["wake word", "wake"], ["live words", "liveWords"], ["live captions", "liveWords"], ["fast voice", "fastVoice"], ["eyes", "eyes"], ["vision model", "eyes"], ["banana", null]]) {
    assert.equal(parseSlot(said), want, said);
  }
});

test("a spoken model name finds the model", () => {
  assert.deepEqual(tokens("Qwen 30 B"), ["qwen", "30b"]);
  assert.equal(resolveModel("qwen 30b", thinking)?.model.id, "lmstudio:qwen3-30b-a3b");
  assert.equal(resolveModel("qwen3 8b", thinking)?.model.id, "lmstudio:qwen3-8b");
  assert.equal(resolveModel("qwen3 5 4b", thinking)?.model.id, "lmstudio:qwen3.5-4b", "“qwen3.5” arrives as “qwen3 5”");
  assert.equal(resolveModel("the router", thinking)?.model.id, "ollama:qwen3:0.6b");
  assert.equal(resolveModel("mistral", thinking), null);
});

test("faster and better picks skip models that are too big", () => {
  assert.equal(fasterModel(thinking)?.model.id, "ollama:qwen3:0.6b", "the red 70B is never picked");
  assert.equal(betterModel(thinking)?.model.id, "lmstudio:qwen3-8b");
  assert.equal(betterModel(thinking.map((r) => (r.current ? { ...r, score: 9 } : r))), null, "nothing beats the current one");
});

test("voice phrases become model_slots steps", () => {
  const cases = [
    ["switch thinking to qwen 30b", { op: "switch", slot: "thinking", model: "qwen 30b" }],
    ["Switch thinking to Qwen 30B", { op: "switch", slot: "thinking", model: "qwen 30b" }],
    ["change the hearing model to whisper turbo", { op: "switch", slot: "hearing", model: "whisper turbo" }],
    ["use kokoro george for the fast voice", { op: "switch", slot: "fastVoice", model: "kokoro george" }],
    ["use the faster hearing model", { op: "faster", slot: "hearing" }],
    ["use the better thinking model", { op: "better", slot: "thinking" }],
    ["use the fast preset", { op: "preset", name: "fast" }],
    ["switch to the gaming preset", { op: "preset", name: "gaming" }],
    ["go back to the old hearing model", { op: "rollback", slot: "hearing" }],
    ["show my voice models", { op: "open" }],
    ["which models are you using", { op: "status" }],
  ];
  for (const [said, args] of cases) {
    const st = matchCommand(said);
    assert.equal(st?.action, "model_slots", said);
    assert.deepEqual(st.args, args, said);
  }
  assert.notEqual(matchCommand("switch to dark mode")?.action, "model_slots", "other commands are untouched");
  assert.notEqual(matchCommand("use the banana for the sandwich")?.action, "model_slots");
  assert.ok(actionDef("model_slots"), "the action is listed for the AI and help");
  assert.match(describeStep({ action: "model_slots", args: { op: "switch", slot: "thinking", model: "qwen 30b" } }), /Test qwen 30b and switch thinking/);
});

test("every model phrase example matches its own entry", () => {
  for (const e of MODEL_CATALOG) assert.equal(matchCommand(e.example)?.action, "model_slots", e.example);
});

test("progress shows a text bar and the time left; before/after reads plainly", () => {
  assert.equal(progressText(0), "[----------] 0%");
  assert.equal(progressText(55, 30), "[######----] 55% · about 30 s left");
  assert.equal(progressText(80, 600), "[########--] 80% · about 10 min left");
  assert.equal(progressText(100, 0), "[##########] 100% · almost done");
  const t = (passed, ms) => ({ model: "m", passed, total: 20, ms, skipped: false, notes: [] });
  assert.equal(beforeAfter({ before: t(16, 900), after: t(19, 1400) }), "Before: 16/20 right, 900 ms → After: 19/20 right, 1.4 s");
  assert.equal(beforeAfter({ after: { ...t(0, 0), skipped: true } }), "Test: not tested");
});

test("the Models section and quick switcher load lazily and ask with askYes", () => {
  const panel = read("src/components/VoiceControl.tsx");
  assert.match(panel, /lazy\(\(\) => import\("\.\/voice\/ModelQuickSwitch"\)\)/);
  assert.doesNotMatch(panel, /from "\.\/voice\/ModelSlots"/);
  assert.match(read("src/components/voice/ModelSlots.tsx"), /export default function ModelSlots/);
  assert.match(read("src/components/voice/ModelSlots.tsx"), /lazy\(\(\) => import\("\.\/ModelSlotPopup"\)\)/);
  assert.match(read("src/lib/voice/registry.ts"), /await import\("\.\/modelSlotsRun"\)/, "voice loads the runner on first use");
  const actions = read("src/components/voice/modelSlotActions.ts");
  assert.match(actions, /askYes\(o\.offer\.question\)/, "downloads ask first with size and destination");
  for (const f of ["src/components/voice/ModelSlots.tsx", "src/components/voice/ModelSlotPopup.tsx", "src/components/voice/ModelQuickSwitch.tsx", "src/components/voice/modelSlotActions.ts"]) {
    assert.doesNotMatch(read(f), /window\.confirm|[^.\w]confirm\(/, f);
  }
});
