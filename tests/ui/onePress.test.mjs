// One-press local AI setup: the panel's plain helpers (sizes, spec lines, the checklist, budget, the progress bar
// with its ETA) and the spoken commands. The picking and fit math are Rust (src-tauri/src/onepress/tests.rs).
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetChoices, choicesFor, duration, gb, hasWork, overBudget, progress, rowLine, runSummary, specLines, summary, toggle } from "../../src/lib/onepress/view.ts";
import { onePressStep, ONEPRESS_ACTIONS } from "../../src/lib/voice/v3/onePressActions.ts";
import { resolve } from "../../src/lib/voice/v3/resolve.ts";
import { emptyBrain } from "../../src/lib/voice/v3/learning.ts";
import { emptyStore } from "../../src/lib/voice/learned.ts";

const choice = (over = {}) => ({ id: "ollama:qwen3:1.7b", name: "Qwen3 1.7B", runtime: "ollama", reference: "qwen3:1.7b", sizeMb: 1400, quant: "Q4_K_M", license: "Apache-2.0", quality: 6, score: 7.8, fit: { fits: true, place: "card", gpuPct: 100, cardMb: 2632, tokS: 130.9, ms: null, measured: false, text: "Fits fully on your 8 GB card: ~131 tok/s" }, speedClass: "instant", strengths: ["Fast"], weaknesses: ["Small"], installed: true, discovered: false, reusedFrom: null, ...over });
const item = (over = {}) => ({ feature: "quick", label: "Quick brain", enabled: true, action: "keep", pick: choice(), ranked: [], current: "ollama:qwen3:1.7b", currentName: "Qwen3 1.7B", downloadMb: 0, dest: "", extra: [], writes: [], note: "", ...over });
const plan = (items, over = {}) => ({ items, totalMb: items.filter((i) => i.enabled).reduce((n, i) => n + i.downloadMb, 0), budgetMb: 240_000, drive: "G:\\", dests: [{ key: "ollama", what: "Ollama models", folder: "G:\\Apps\\Ollama\\models", drive: "G:\\", freeMb: 400_000, needMb: 0, ok: true }], deletable: [], card: "", notes: [], ...over });

test("sizes read like the Rust side (binary units)", () => {
  assert.equal(gb(0), "0 MB");
  assert.equal(gb(274), "274 MB");
  assert.equal(gb(1400), "1.4 GB");
  assert.equal(gb(115_000), "112 GB");
});

test("spec lines name the card, its backend and memory others hold", () => {
  const lines = specLines({ cpu: "AMD Ryzen 7 5800X", cores: 16, ramMb: 65_459, gpu: "AMD Radeon RX 6600", gpuBrand: "amd", vramMb: 8176, vramOthersMb: 3000, backend: "Vulkan", unified: false, os: "Windows 10", drives: [{ mount: "G:\\", freeMb: 400_000, totalMb: 900_000, removable: false }, { mount: "E:\\", freeMb: 9, totalMb: 9, removable: true }], ollamaDir: "G:\\Apps\\Ollama\\models", ollamaUp: true, notes: [] });
  const v = Object.fromEntries(lines.map((l) => [l.label, l.value]));
  assert.equal(v.Processor, "AMD Ryzen 7 5800X (16 threads)");
  assert.equal(v.Memory, "64 GB");
  assert.match(v.Graphics, /RX 6600 · 8\.0 GB · Vulkan · 2\.9 GB used by other programs now/);
  assert.equal(v.Drives, "G:\\ 391 GB free", "removable drives are left out");
  assert.equal(v["Ollama models"], "G:\\Apps\\Ollama\\models");
  const mac = specLines({ cpu: "Apple M2 Pro", cores: 12, ramMb: 32_768, gpu: "", gpuBrand: "apple", vramMb: 0, vramOthersMb: 0, backend: "Metal", unified: true, os: "macOS", drives: [], ollamaDir: "", ollamaUp: false, notes: [] });
  assert.match(mac.find((l) => l.label === "Graphics").value, /Apple silicon · shares 32 GB · Metal/);
});

test("checklist rows say what happens and what is replaced", () => {
  assert.equal(rowLine(item()), "Keep");
  assert.equal(rowLine(item({ action: "install", downloadMb: 19_000, current: "ollama:qwen3:8b", currentName: "Qwen3 8B", pick: choice({ id: "ollama:qwen3-coder:30b" }) })), "Download 19 GB · replaces Qwen3 8B");
  assert.equal(rowLine(item({ action: "reuse", current: null })), "Reuse");
  assert.deepEqual(toggle([], "knowledge"), ["knowledge"]);
  assert.deepEqual(toggle(["knowledge"], "quick"), ["quick", "knowledge"], "kept in feature order");
  assert.deepEqual(toggle(["quick", "knowledge"], "quick"), ["knowledge"]);
});

test("plan summary, budget and when the button has work", () => {
  const p = plan([item(), item({ feature: "knowledge", label: "Offline knowledge", action: "install", downloadMb: 115_000, current: null, pick: choice({ id: "library:x", runtime: "library" }) })]);
  assert.equal(summary(p), "2 of 2 features · 1 to change · 112 GB to download · budget 234 GB");
  assert.equal(overBudget(p), false);
  assert.equal(overBudget({ ...p, budgetMb: 10_000 }), true);
  assert.equal(overBudget({ ...p, dests: [{ ...p.dests[0], ok: false }] }), true);
  assert.equal(hasWork(p), true);
  assert.equal(hasWork(plan([item()])), false, "all kept with nothing to write");
  assert.equal(hasWork(plan([item({ writes: [{ kind: "slot", key: "thinking", value: "ollama:qwen3:1.7b", about: "Voice control" }] })])), true, "a kept model can still wire up a feature");
  const off = plan([item({ enabled: false, action: "install", downloadMb: 5000 })]);
  assert.equal(hasWork(off), false, "unticked does nothing");
  assert.deepEqual(budgetChoices(60 * 1024), [10, 25, 50, 60]);
});

test("deletions are only sent when the plan offers them", () => {
  const p = plan([item()], { deletable: [{ tag: "qwen3:8b", sizeMb: 5200, was: "Smart brain" }] });
  assert.deepEqual(choicesFor(["image"], 100, "G:\\", ["qwen3:8b", "llama3:8b"], p), { off: ["image"], budgetGb: 100, drive: "G:\\", delete: ["qwen3:8b"] });
  assert.deepEqual(choicesFor([], null, null, ["qwen3:8b"], null).delete, []);
});

test("the run shows a text progress bar with time left", () => {
  const run = { at: 0, doneAt: 0, status: "running", totalMb: 0, from: "button", tests: [], steps: [
    { feature: "quick", model: "Qwen3 1.7B", status: "done", line: "Ready" },
    { feature: "smart", model: "Qwen 4", status: "done", line: "Ready" },
    { feature: "hearing", model: "Parakeet", status: "working", line: "Setting up" },
    { feature: "knowledge", model: "Wikipedia", status: "waiting", line: "Waiting" },
  ] };
  const pr = progress(run, 120_000);
  assert.equal(pr.bar, "[##########----------] 50%");
  assert.equal(pr.eta, "about 2 min left");
  assert.equal(progress({ ...run, steps: run.steps.map((s) => ({ ...s, status: "waiting" })) }, 1000).eta, "working out the time left");
  assert.equal(duration(3_900_000), "1 h 5 min");
  const done = { ...run, status: "partly", steps: [...run.steps.slice(0, 2), { ...run.steps[2], status: "swapped" }, { ...run.steps[3], status: "failed" }, { feature: null, model: "qwen3:8b", status: "done", line: "Deleted" }] };
  assert.equal(runSummary(done), "Partly done: 2 set up, 1 swapped after the real test, 1 needs a look.");
  assert.equal(progress(done, 0).pct, 100);
});

test("voice: set up my local AI / find the best models for my PC", () => {
  for (const t of ["set up my local AI", "Set up my local AI.", "setup the local AI", "please set up all my local models", "find the best models for my PC", "find me the best, smartest and fastest models for this computer", "what are the best models for my pc", "check for better local models"]) {
    assert.deepEqual(onePressStep(t), { action: "local_ai_setup", args: {} }, t);
  }
  for (const t of ["set up my camera", "find the best pizza near me", "open local AI center", "best models"]) assert.equal(onePressStep(t), null, t);
  for (const ex of ONEPRESS_ACTIONS[0].examples) {
    const d = resolve(ex, { brain: emptyBrain(), memory: {}, macros: [], learned: emptyStore() });
    assert.equal(d.kind, "run", ex);
    assert.equal(d.steps[0].action, "local_ai_setup", ex);
  }
});
