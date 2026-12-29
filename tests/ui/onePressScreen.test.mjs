// One-press local AI setup on the real panel (fake Rust side): pressing the button scans at once and shows this
// PC, the plan with every feature ticked, the strengths and fit text; unticking re-plans without the network; an
// old model is deleted only when its box is ticked; "Install and set up" sends the choices and shows the progress
// bar; the monthly check's upgrade waits for a yes.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

const fit = (text, tokS = null) => ({ fits: true, place: "card", gpuPct: 100, cardMb: 0, tokS, ms: null, measured: false, text });
const choice = (id, name, over = {}) => ({ id, name, runtime: "ollama", reference: id.replace("ollama:", ""), sizeMb: 1400, quant: "Q4_K_M", license: "Apache-2.0", quality: 8, score: 8, fit: fit("Fits fully on your 8 GB card: ~131 tok/s", 131), speedClass: "instant", strengths: ["Very fast"], weaknesses: ["Misses trickier questions"], installed: true, discovered: false, reusedFrom: null, ...over });
const LABELS = { quick: "Quick brain", smart: "Smart brain", coding: "Coding", hearing: "Hearing (speech to text)", voice: "Speaking voice", vision: "Vision (pictures and screen)", embed: "Memory search", image: "Image generation", knowledge: "Offline knowledge" };

function planFor(off) {
  const items = Object.entries(LABELS).map(([feature, label]) => {
    const base = { feature, label, enabled: !off.includes(feature), action: "keep", pick: choice("ollama:qwen3:1.7b", "Qwen3 1.7B"), ranked: [], current: "ollama:qwen3:1.7b", currentName: "Qwen3 1.7B", downloadMb: 0, dest: "", extra: [], writes: [], note: "" };
    if (feature === "smart") return { ...base, action: "switch", current: "ollama:qwen3:8b", currentName: "Qwen3 8B", pick: choice("ollama:qwen4:35b-a3b", "Qwen 4 35B-A3B", { fit: fit("Runs partly in RAM (7% on the card): ~14 tok/s", 14), strengths: ["Smartest local model Omnex knows"] }), writes: [{ kind: "setting", key: "argus.hardModel", value: "qwen4:35b-a3b", about: "Argus Talk: hard questions" }] };
    if (feature === "knowledge") return { ...base, action: "install", current: null, currentName: null, downloadMb: 115_000, dest: "library", pick: choice("library:wikipedia_en_all|maxi", "Wikipedia (English, with pictures)", { runtime: "library", installed: false, fit: fit("Offline: only needs disk space") }) };
    return base;
  });
  const totalMb = items.filter((i) => i.enabled).reduce((n, i) => n + i.downloadMb, 0);
  return { items, totalMb, budgetMb: 240_000, drive: "G:\\", dests: [{ key: "ollama", what: "Ollama models (Ollama's own folder, never moved)", folder: "G:\\Apps\\Ollama\\models", drive: "G:\\", freeMb: 400_000, needMb: 0, ok: true }, { key: "library", what: "Offline Library", folder: "G:\\OmnexLibrary", drive: "G:\\", freeMb: 400_000, needMb: totalMb, ok: true }], deletable: [{ tag: "qwen3:8b", sizeMb: 5200, was: "Smart brain" }], card: "AMD Radeon RX 6600 with 8.0 GB (Vulkan)", notes: [] };
}

const specs = { cpu: "AMD Ryzen 7 5800X", cores: 16, ramMb: 65_459, gpu: "AMD Radeon RX 6600", gpuBrand: "amd", vramMb: 8176, vramOthersMb: 3000, backend: "Vulkan", unified: false, os: "Windows 10", drives: [{ mount: "G:\\", freeMb: 400_000, totalMb: 900_000, removable: false }, { mount: "N:\\", freeMb: 200_000, totalMb: 900_000, removable: false }], ollamaDir: "G:\\Apps\\Ollama\\models", ollamaUp: true, notes: [] };

function fake({ pending = [] } = {}) {
  const state = { run: null, pending };
  const answer = (args) => ({ specs, plan: planFor(args?.off ?? []), online: { status: "ok", checked: ["qwen3"], found: ["qwen5:30b-a3b"], notes: ["New on Hugging Face: Qwen/Qwen3.6-27B (not on Ollama's list yet, not rated)."], at: 1 }, curatedVersion: 1, curatedUpdated: "2026-12-27", settings: { budgetGb: null, drive: null, monthly: true }, monthly: { lastCheck: 0, pending: state.pending, pendingAt: 0 }, run: state.run });
  return {
    state,
    answers: {
      onepress_call: ({ op, args }) => {
        if (op === "scan" || op === "plan") return answer(args);
        if (op === "status") return { run: state.run, running: state.run?.status === "running" };
        if (op === "history") return [];
        if (op === "install") {
          state.run = { at: Date.now() - 60_000, doneAt: 0, status: "running", totalMb: 115_000, from: "button", tests: [], steps: [{ feature: "smart", model: "Qwen 4 35B-A3B", status: "done", line: "Settings changed (14 tok/s and 10/10 logic)." }, { feature: "knowledge", model: "Wikipedia", status: "working", line: "Setting up Wikipedia…" }] };
          return { started: true };
        }
        if (op === "upgrade") {
          state.pending = [];
          return args.yes ? { started: true } : { snoozed: true };
        }
        if (op === "settings") return args.settings;
        throw `unexpected op ${op}`;
      },
    },
  };
}

test("one press: scan, plan, untick, delete only when ticked, install with progress", async () => {
  const f = fake();
  const { default: OnePressPanel } = await load("src/components/onepress/OnePressPanel.tsx");
  const s = await render(h(OnePressPanel, { onClose: () => {} }), f.answers);
  await settleUntil(() => /The plan/.test(s.text()));
  const scans = s.calls.filter((c) => c.cmd === "onepress_call" && c.args.op === "scan");
  assert.equal(scans.length, 1, "the press scans at once");
  assert.equal(scans[0].args.args.online, true, "the online check runs on the press");
  const t = s.text();
  assert.match(t, /AMD Ryzen 7 5800X \(16 threads\)/);
  assert.match(t, /RX 6600 · 8\.0 GB · Vulkan/);
  assert.match(t, /1 newer model found/);
  assert.match(t, /Qwen3\.6-27B/);
  assert.match(t, /9 of 9 features/);
  assert.match(t, /Runs partly in RAM \(7% on the card\): ~14 tok\/s/);
  assert.match(t, /Switch · replaces Qwen3 8B/);
  assert.match(t, /Smartest local model Omnex knows/);
  assert.match(t, /G:\\Apps\\Ollama\\models/);
  // Untick the Library: a re-plan (no network) and 8 of 9.
  await s.click(s.host.querySelector('input[aria-label="Set up Offline knowledge"]'));
  await settleUntil(() => /8 of 9 features/.test(s.text()));
  const plans = s.calls.filter((c) => c.cmd === "onepress_call" && c.args.op === "plan");
  assert.deepEqual(plans.at(-1).args.args.off, ["knowledge"]);
  // The old model stays unless its own box is ticked.
  await s.click("Install and set up");
  await settleUntil(() => s.calls.some((c) => c.args?.op === "install"));
  const first = s.calls.find((c) => c.args?.op === "install").args.args;
  assert.deepEqual(first.delete, [], "nothing deleted without a yes");
  assert.deepEqual(first.off, ["knowledge"]);
  await settleUntil(() => /\[#+-*\] 50%/.test(s.text()));
  assert.match(s.text(), /Downloads bar/);
  assert.match(s.text(), /Settings changed \(14 tok\/s and 10\/10 logic\)/);
  assert.ok(s.button("Setting up…").disabled, "one run at a time");
  await s.unmount();
});

test("ticking an old model sends it for deletion", async () => {
  const f = fake();
  const { default: OnePressPanel } = await load("src/components/onepress/OnePressPanel.tsx");
  const s = await render(h(OnePressPanel, { onClose: () => {} }), f.answers);
  await settleUntil(() => /Old models/.test(s.text()));
  const box = [...s.host.querySelectorAll("label")].find((l) => /Delete qwen3:8b/.test(l.textContent)).querySelector("input");
  await s.click(box);
  await s.click("Install and set up");
  await settleUntil(() => s.calls.some((c) => c.args?.op === "install"));
  assert.deepEqual(s.calls.find((c) => c.args?.op === "install").args.args.delete, ["qwen3:8b"]);
  await s.unmount();
});

test("the monthly upgrade waits for a yes", async () => {
  const f = fake({ pending: [{ feature: "smart", from: "ollama:qwen4:35b-a3b", to: "ollama:qwen5:30b-a3b", toName: "qwen5 30B-A3B", betterPct: 12, text: "Smart brain: Qwen 4 35B-A3B → qwen5 30B-A3B (+12% score, ~18 tok/s)" }] });
  const { default: OnePressPanel } = await load("src/components/onepress/OnePressPanel.tsx");
  const s = await render(h(OnePressPanel, { onClose: () => {} }), f.answers);
  await settleUntil(() => /Better models are available/.test(s.text()));
  assert.match(s.text(), /\+12% score/);
  assert.equal(s.calls.filter((c) => c.args?.op === "upgrade").length, 0, "nothing upgrades by itself");
  await s.click("Upgrade");
  await settleUntil(() => s.calls.some((c) => c.args?.op === "upgrade"));
  assert.equal(s.calls.find((c) => c.args?.op === "upgrade").args.args.yes, true);
  await settleUntil(() => !/Better models are available/.test(s.text()));
  await s.unmount();
});
