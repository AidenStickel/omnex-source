// Pill Tabs phase 2 (P2-D) on the real screens (fake Rust side): the Library hub's one search, filter pills,
// Continue cards and table (a row opens its page, a note opens itself); the AI hub's one-press hero opens the
// panel, Your models lists the jobs from the last run, and "Who answers" saves Local first. Run: node --test tests/ui
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render } from "../screens/harness.mjs";

const h = React.createElement;
globalThis.CustomEvent = window.CustomEvent;
globalThis.Event = window.Event;
after(close);
beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });

const now = Date.now();
const H = 3600e3;
const projects = [{ id: "p1", name: "Argus Control", description: "Protocols first", instructions: "", defaultModel: null, offlineOnly: false, docsCloudAllowed: false, createdAt: 0, updatedAt: now - 4 * H, conversationCount: 14, memoryCount: 6 }];
const libAnswers = {
  notes_list: [{ id: "n1", title: "Wake word fixes", body: "Threshold is now 0.62.", items: [], pinned: false, device: "PC", createdAt: 0, updatedAt: now - 20 * 60e3, files: [] }],
  doc_list: [{ id: "d1", title: "Voice Studio plan", format: "rich", updatedAt: now - 30 * H }],
  library_shelf: { folder: "G:\\Library", free: 1, owned: [{ file: "wikipedia_en_all_maxi_2026-10.zim", bytes: 1 }], jobs: [] },
};
const type = async (el, text) => React.act(async () => {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, text);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
});

test("library hub: search, filter pills, Continue cards and a table that opens each item", async () => {
  localStorage.setItem("omnex.pdf.recent", JSON.stringify([{ path: "C:\\Docs\\Guide.pdf", name: "Guide.pdf", page: 21, pages: 60, at: now - 2 * H }]));
  const { LibraryHome } = await load("src/components/libai/LibraryHome.tsx");
  const opened = [];
  const went = [];
  const nav = (e) => went.push(e.detail);
  window.addEventListener("omnex:navigate", nav);
  const s = await render(h(LibraryHome, { projects, onProject: (id) => opened.push(id) }), libAnswers);
  const rows = () => [...s.host.querySelectorAll(".la-tbl .la-tr:not(.la-th)")].map((r) => r.querySelector("b").textContent);
  assert.deepEqual([...s.host.querySelectorAll(".la-cc b")].map((b) => b.textContent), ["Wake word fixes", "Guide.pdf", "Argus Control"]);
  assert.match(s.text(), /PDF · page 21 of 60/);
  assert.ok(s.host.querySelector('.la-cc [role="meter"][aria-valuenow="35"]'), "the PDF card shows how far it was read");
  assert.deepEqual(rows(), ["Wake word fixes", "Guide.pdf", "Argus Control", "Voice Studio plan", "Wikipedia en all maxi"]);

  await s.click("Notes");
  assert.deepEqual(rows(), ["Wake word fixes"]);
  assert.equal(s.host.querySelector(".la-cont"), null, "Continue hides while a filter is on");
  await s.click("All");
  await type(s.host.querySelector('input[aria-label="Search the Library"]'), "voice studio");
  assert.deepEqual(rows(), ["Voice Studio plan"]);
  await type(s.host.querySelector('input[aria-label="Search the Library"]'), "nothing like this");
  assert.match(s.text(), /Nothing matches/);
  await type(s.host.querySelector('input[aria-label="Search the Library"]'), "");

  await s.click(s.host.querySelector(".la-tbl .la-tr:not(.la-th)"));
  assert.equal(sessionStorage.getItem("omnex.openNote"), "n1", "the note opens itself on the Notes page");
  await s.click([...s.host.querySelectorAll(".la-tr")].find((r) => r.textContent.includes("Voice Studio plan")));
  assert.equal(sessionStorage.getItem("omnex.openDoc"), "d1");
  await s.click([...s.host.querySelectorAll(".la-cc")].find((r) => r.textContent.includes("Argus Control")));
  assert.deepEqual(opened, ["p1"], "a project opens in the projects list below");
  assert.deepEqual(went, ["notes", "documents"]);
  window.removeEventListener("omnex:navigate", nav);
  await s.unmount();
});

const run = {
  at: now - 26 * 24 * H, doneAt: now - 26 * 24 * H, status: "done", totalMb: 0, from: "button",
  steps: [{ feature: "smart", model: "Qwen 4 35B-A3B", status: "done", line: "14 tok/s" }, { feature: "quick", model: "Qwen3 1.7B", status: "done", line: "" }],
  tests: [{ model: "qwen4:35b-a3b", tokS: 14.2, logic: 10, total: 10, misses: [], error: null, at: 1 }],
};
const models = [
  { id: "qwen4:35b-a3b", label: "Qwen 4 35B-A3B", bytes: 21.8 * 1024 ** 3, quantization: "Q4", parameters: "35B", instances: ["x"], gpuBytes: 6e9, context: null, modelType: "llm" },
  { id: "qwen3:1.7b", label: "Qwen3 1.7B", bytes: 1.4 * 1024 ** 3, quantization: "Q4", parameters: "1.7B", instances: [], gpuBytes: null, context: null, modelType: "llm" },
];

test("ai hub: one-press hero, Your models with jobs and tests, Who answers saves Local first", async () => {
  const { AiHome } = await load("src/components/libai/AiHome.tsx");
  const pressed = [];
  const saved = {};
  const s = await render(h(AiHome, { models, hardware: { cpu: "AMD Ryzen 7 5800X", cores: 16, totalRam: 64 * 1024 ** 3 }, onOnePress: (f) => pressed.push(f), onTune: () => pressed.push("tune") }), {
    onepress_call: ({ op }) => (op === "status" ? { run: null, running: false } : op === "history" ? [run] : null),
    usage_meter: [{ providerId: "ollama", label: "Ollama", kind: "local", requestsToday: 0, tokensToday: 0, requestsMonth: 1, tokensMonth: 82, costMonth: 0, limit: null }, { providerId: "anthropic", label: "Claude", kind: "cloud", requestsToday: 0, tokensToday: 0, requestsMonth: 5, tokensMonth: 18, costMonth: 0, limit: null }],
    provider_status_list: [{ id: "anthropic", label: "Claude", kind: "cloud", endpoint: "", defaultEndpoint: "", needsKey: true, hasKey: true, available: true, detail: "", blockedByOffline: false }],
    settings_get_all: { "localFirst.enabled": "0" },
    settings_set: ({ key, value }) => { saved[key] = value; },
  });
  assert.match(s.text(), /Best models for this PC/);
  assert.match(s.text(), /CPUAMD Ryzen 7 5800X/);
  assert.match(s.text(), /RAM64 GB/);
  assert.equal(s.host.querySelectorAll(".la-flow .done").length, 5, "the last run finished every step");
  assert.deepEqual([...s.host.querySelectorAll(".la-bm b")].map((b) => b.textContent), ["Qwen 4 35B-A3B", "Qwen3 1.7B"]);
  const mrows = [...s.host.querySelectorAll(".la-mr:not(.la-th)")].map((r) => r.textContent);
  assert.match(mrows[0], /Smart brain.*14\.2 tok\/s.*10\/10.*Loaded/);
  assert.match(mrows[1], /Quick brain.*On disk/);
  assert.match(s.text(), /82%on this PC this month/);
  assert.match(s.text(), /ClaudeReady · 5 this month/);

  await s.click("Find the best models for this PC");
  await s.click("Test and tune");
  assert.deepEqual(pressed, ["button", "tune"]);
  const local = s.button("Local first");
  assert.equal(local.getAttribute("aria-checked"), "false");
  await s.click(local);
  assert.equal(saved["localFirst.enabled"], "1");
  assert.equal(s.button("Local first").getAttribute("aria-checked"), "true");
  await s.unmount();
});
