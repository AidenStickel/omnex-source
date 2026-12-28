// Pill Tabs phase 2 (P2-D): the Library hub's one search, filter pills and Continue cards, and the AI hub's
// one-press steps, "Your models" jobs and tests, "Who answers" share and cloud rows. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { continueCards, libFilter, libItems, readRecentPdfs, rememberPdf, whenLabel, zimName, LIB_FILTERS, PDF_RECENT_KEY } from "../../src/lib/libHome.ts";
import { cloudRows, flowAt, localShare, modelRows, FLOW } from "../../src/lib/aiHome.ts";

const now = new Date(2026, 11, 28, 15, 0).getTime();
const H = 3600e3, D = 24 * H;
const src = {
  now,
  projects: [{ id: "p1", name: "Argus Control", description: "Protocols first", updatedAt: now - 4 * H, conversationCount: 14, memoryCount: 1 }],
  notes: [
    { id: "n1", title: "Wake word fixes", body: "Threshold is now 0.62.", items: [], device: "PC", updatedAt: now - 20 * 60e3 },
    { id: "n2", title: "", body: "Protocol ideas\nGaming and Night", items: [], device: "", updatedAt: now - 2 * D },
  ],
  docs: [{ id: "d1", title: "Voice Studio plan", format: "rich", updatedAt: now - 3 * D }],
  pdfs: [{ path: "C:\\Docs\\Omnex_Argus_Guide.pdf", name: "Omnex_Argus_Guide.pdf", page: 21, pages: 60, at: now - 5 * H }],
  shelf: { folder: "G:\\Library", owned: [{ file: "wikipedia_en_all_maxi_2026-10.zim", bytes: 1 }] },
};

test("library: one list over projects, notes, documents, PDFs and the offline Library", () => {
  const items = libItems(src);
  assert.deepEqual(items.map((i) => i.kind), ["project", "note", "note", "doc", "pdf", "offline"]);
  assert.equal(items[2].name, "Protocol ideas", "an untitled note is named by its first line");
  assert.equal(items[2].text, "Gaming and Night");
  assert.equal(items[1].sub, "Note · edited 20 min ago");
  assert.equal(items[4].sub, "PDF · page 21 of 60");
  assert.equal(items[4].pct, 35);
  assert.equal(items[4].where, "C:\\Docs");
  assert.equal(items[5].name, "Wikipedia en all maxi");
  assert.equal(zimName("devdocs_en_python_2026-01.zim"), "Devdocs en python");
  assert.deepEqual(LIB_FILTERS.map((f) => f[1]), ["All", "Projects", "Notes", "Documents", "PDFs", "Offline"]);
});

test("library: filter pills and search words narrow the table, newest first", () => {
  const items = libItems(src);
  assert.deepEqual(libFilter(items, "all", "").map((i) => i.id), ["n1", "p1", "C:\\Docs\\Omnex_Argus_Guide.pdf", "n2", "d1", "wikipedia_en_all_maxi_2026-10.zim"]);
  assert.deepEqual(libFilter(items, "note", "").map((i) => i.id), ["n1", "n2"]);
  assert.deepEqual(libFilter(items, "all", "protocol").map((i) => i.id), ["p1", "n2"], "matches names and text");
  assert.deepEqual(libFilter(items, "all", "offline library").map((i) => i.kind), ["offline"], "the type counts as a word");
  assert.deepEqual(libFilter(items, "doc", "nothing-like-this"), []);
});

test("library: Continue shows the newest note, PDF and project", () => {
  const cards = continueCards(libItems(src));
  assert.deepEqual(cards.map((c) => c.kind), ["note", "pdf", "project"]);
  const noPdf = continueCards(libItems({ ...src, pdfs: [] }));
  assert.deepEqual(noPdf.map((c) => c.kind), ["note", "doc", "project"], "a document stands in for a PDF");
  assert.deepEqual(continueCards(libItems({ now, shelf: src.shelf })), [], "offline books have no date, so no card");
});

test("library: dates read like the example; recent PDFs are kept on this device", () => {
  assert.equal(whenLabel(now - H, now), "Today");
  assert.equal(whenLabel(now - D, now), "Yesterday");
  assert.equal(whenLabel(now - 3 * D, now), new Date(now - 3 * D).toLocaleDateString("en-US", { weekday: "short" }));
  assert.equal(whenLabel(new Date(2026, 11, 20).getTime(), now), "Dec 20");
  assert.equal(whenLabel(0, now), "—");
  const a = { path: "a.pdf", name: "a.pdf", page: 1, pages: 2, at: 1 };
  const list = rememberPdf(rememberPdf([], a), { ...a, path: "b.pdf" });
  assert.deepEqual(rememberPdf(list, { ...a, page: 2 }).map((x) => [x.path, x.page]), [["a.pdf", 2], ["b.pdf", 1]]);
  const store = { getItem: (k) => (k === PDF_RECENT_KEY ? JSON.stringify([a, null, { bad: 1 }]) : null) };
  assert.deepEqual(readRecentPdfs(store), [a]);
  assert.deepEqual(readRecentPdfs({ getItem: () => "{" }), []);
});

const run = {
  at: 1, doneAt: 2, status: "done", totalMb: 0, from: "button",
  steps: [{ feature: "smart", model: "Qwen 4 35B-A3B", status: "done", line: "" }, { feature: "quick", model: "qwen3:1.7b", status: "done", line: "" }, { feature: null, model: "Wikipedia", status: "done", line: "" }],
  tests: [{ model: "qwen4:35b-a3b", tokS: 14.23, logic: 10, total: 10, misses: [], error: null, at: 1 }, { model: "qwen3:1.7b", tokS: 131.8, logic: 8, total: 10, misses: [], error: null, at: 1 }],
};
const models = [
  { id: "qwen4:35b-a3b", label: "Qwen 4 35B-A3B", bytes: 21.8 * 1024 ** 3, parameters: "35B", quantization: "Q4", instances: ["x"], gpuBytes: 6e9, modelType: "llm" },
  { id: "qwen3:1.7b", label: "qwen3:1.7b", bytes: 0, parameters: "1.7B", quantization: "Q4", instances: [], gpuBytes: null, modelType: "llm" },
  { id: "nomic-embed-text", label: "nomic-embed-text", bytes: 0, parameters: "137M", quantization: "F16", instances: [], gpuBytes: null, modelType: "embedding" },
];

test("ai: the five one-press steps follow the last run", () => {
  assert.equal(FLOW.length, 5);
  assert.equal(flowAt(null), 0);
  assert.equal(flowAt(run), 5);
  assert.equal(flowAt({ ...run, status: "failed" }), 0);
  assert.equal(flowAt({ ...run, status: "running", tests: [], steps: [{ feature: "smart", model: "m", status: "working", line: "" }] }), 2);
  assert.equal(flowAt({ ...run, status: "running" }), 4, "tests running means the speed test step");
});

test("ai: Your models shows each model's job, speed and logic from the last run", () => {
  const rows = modelRows(models, run);
  assert.deepEqual(rows.map((r) => [r.name, r.job, r.speed, r.logic]), [
    ["Qwen 4 35B-A3B", "Smart brain", "14.2 tok/s", "10/10"],
    ["qwen3:1.7b", "Quick brain", "132 tok/s", "8/10"],
    ["nomic-embed-text", "Memory search", "—", "—"],
  ]);
  assert.equal(rows[0].where, "21.8 GB · 35B · loaded on the GPU");
  assert.equal(rows[1].where, "1.7B · on disk");
  assert.equal(modelRows(models, null)[0].job, "—", "no run yet: no job claimed");
});

test("ai: Who answers is this month's local share; cloud rows show state and share", () => {
  assert.equal(localShare([]), null);
  assert.equal(localShare([{ kind: "local", tokensMonth: 82 }, { kind: "cloud", tokensMonth: 18 }]), 82);
  const rows = cloudRows(
    [
      { id: "gemini", label: "Gemini", kind: "cloud", available: false, detail: "No API key", needsKey: true, hasKey: false },
      { id: "anthropic", label: "Claude", kind: "cloud", available: true, detail: "", needsKey: true, hasKey: true },
      { id: "ollama", label: "Ollama", kind: "local", available: true, detail: "", needsKey: false, hasKey: false },
    ],
    [{ providerId: "anthropic", requestsMonth: 160, tokensMonth: 300 }, { providerId: "gemini", requestsMonth: 2, tokensMonth: 100 }],
  );
  assert.deepEqual(rows.map((r) => [r.name, r.ready, r.line, r.pct]), [["Claude", true, "Ready · 160 this month", 75], ["Gemini", false, "No API key · 2 this month", 25]]);
});
