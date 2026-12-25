// Installs page, Launcher look (Concept 2): categories, search and filters, sorting, bundles, the
// category sheet, the downloads queue, progress text, badges and platforms. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { INSTALLS } from "../../src/lib/installCatalog.ts";
import {
  applyFilters, badgesOf, bundlePlan, bytesFromLine, categoryItems, etaText, fmtBytes, forThisComputer, HOME, homeSubtitle,
  modelsFor, mySetup, NO_FILTERS, nextToStart, overallPct, platformOf, progressText, purposeOf, queueReducer, queueSummary,
  runningSummary, searchGroups, servicesInCategory, sizeBand, sortItems, sortRecommended, stateOf, textBar, tileCounts, toastFor,
  toggle, toItem, viewReducer,
} from "../../src/lib/installsLauncher.ts";

/** A catalog item with only what the test cares about. */
const raw = (o) => ({ name: o.id, icon: o.id, level: "optional", tagline: "", about: "", unlocks: [], steps: [], category: "local", ...o });
const st = (id, o = {}) => ({ id, installed: false, running: null, version: null, path: null, detail: null, applies: true, ...o });

const ITEMS = [
  toItem(raw({ id: "llama", name: "llama.cpp", category: "voice", kind: "app", recommendedRank: 15, sizeBytes: 31e6, openSource: true, free: true, platforms: ["windows"], license: "MIT" })),
  toItem(raw({ id: "orpheus", name: "Orpheus 3B voices", category: "voice", kind: "model", forTool: "llama", recommendedRank: 20, sizeBytes: 2.09e9, openSource: true, free: true, platforms: ["windows", "mac"], license: "Apache-2.0" })),
  toItem(raw({ id: "whisper", name: "whisper.cpp", category: "voice", kind: "app", recommendedRank: 10, sizeBytes: 9e6, openSource: true, free: true, platforms: ["windows"], license: "MIT", tagline: "Turns speech into text" })),
  toItem(raw({ id: "lab", name: "Voice lab", category: "voice", kind: "service", service: true, recommendedRank: 5, platforms: ["windows"] })),
  toItem(raw({ id: "ollama", name: "Ollama", category: "ai", kind: "app", service: true, recommendedRank: 10, sizeBytes: 4e9, openSource: true, free: true, platforms: ["windows", "mac"] })),
  toItem(raw({ id: "copilot", name: "Copilot CLI", category: "dev", kind: "app", recommendedRank: 60, costsMoney: true, needsAccount: true, free: false, openSource: false, platforms: ["windows", "mac"] })),
  toItem(raw({ id: "xcode", name: "Xcode", category: "dev", kind: "app", recommendedRank: 70, platforms: ["mac"] })),
  toItem(raw({ id: "rustdesk", name: "RustDesk", category: "media", kind: "app", recommendedRank: 20, sizeBytes: 26e6, openSource: true, free: true, platforms: ["windows"] })),
];
const STATUS = {
  llama: st("llama", { installed: true }),
  orpheus: st("orpheus", { installed: true }),
  whisper: st("whisper", { installed: true, update: "1.8.2" }),
  lab: st("lab", { installed: true, running: true }),
  ollama: st("ollama", { installed: true, running: false }),
};

test("the adapter fills missing fields: purpose from the older categories, rank from the level, badges from known ids", () => {
  assert.equal(purposeOf({ id: "voice-kokoro", category: "local" }), "voice");
  assert.equal(purposeOf({ id: "ollama", category: "local" }), "ai");
  assert.equal(purposeOf({ id: "claude-cli", category: "coding" }), "ai");
  assert.equal(purposeOf({ id: "git", category: "coding" }), "dev");
  assert.equal(purposeOf({ id: "godot", category: "games" }), "dev");
  assert.equal(purposeOf({ id: "docker", category: "sync" }), "media");
  assert.equal(purposeOf({ id: "ffmpeg", category: "design" }), "media");
  assert.equal(purposeOf({ id: "x", category: "voice" }), "voice");
  const old = toItem(raw({ id: "copilot-cli", level: "optional", category: "devtools" }));
  assert.equal(old.costsMoney, true);
  assert.equal(old.needsAccount, true);
  assert.equal(old.rank, 50);
  assert.equal(old.kind, "app");
  assert.equal(old.sizeBytes, null);
  assert.deepEqual(toItem(raw({ id: "xcode", category: "games" })).platforms, ["mac"]);
  assert.equal(toItem(raw({ id: "docker", level: "required", category: "sync" })).recommended, true);
});

test("every real catalog item adapts to one of the four purposes", () => {
  const items = INSTALLS.map(toItem);
  assert.ok(items.length > 10);
  for (const i of items) assert.ok(["ai", "voice", "dev", "media"].includes(i.category), i.id);
});

test("category tiles count their items and how many are installed; model files count in AI & models too", () => {
  assert.deepEqual(tileCounts(ITEMS, "voice", STATUS), { n: 4, installed: 4 });
  assert.deepEqual(tileCounts(ITEMS, "ai", STATUS), { n: 2, installed: 2 });
  assert.deepEqual(categoryItems(ITEMS, "ai").map((i) => i.id).sort(), ["ollama", "orpheus"]);
  assert.deepEqual(tileCounts(ITEMS, "dev", STATUS), { n: 2, installed: 0 });
});

test("a model file is listed twice: under its tool (Models for this) and in AI & models", () => {
  assert.deepEqual(modelsFor("llama", ITEMS).map((i) => i.id), ["orpheus"]);
  assert.ok(categoryItems(ITEMS, "ai").some((i) => i.id === "orpheus"));
  assert.ok(categoryItems(ITEMS, "voice").some((i) => i.id === "orpheus"));
  assert.deepEqual(modelsFor("whisper", ITEMS), []);
});

test("search matches every word across names and purposes; filters for installed, free & open source and size", () => {
  assert.deepEqual(applyFilters(ITEMS, { ...NO_FILTERS, q: "speech text" }, STATUS).map((i) => i.id), ["whisper"]);
  assert.deepEqual(applyFilters(ITEMS, { ...NO_FILTERS, q: "WHISPER" }, STATUS).map((i) => i.id), ["whisper"]);
  assert.equal(applyFilters(ITEMS, { ...NO_FILTERS, q: "zzz" }, STATUS).length, 0);
  assert.deepEqual(applyFilters(ITEMS, { ...NO_FILTERS, show: "not" }, STATUS).map((i) => i.id), ["copilot", "xcode", "rustdesk"]);
  assert.equal(applyFilters(ITEMS, { ...NO_FILTERS, show: "installed" }, STATUS).length, 5);
  assert.ok(!applyFilters(ITEMS, { ...NO_FILTERS, freeOnly: true }, STATUS).some((i) => i.id === "copilot"));
  assert.deepEqual(applyFilters(ITEMS, { ...NO_FILTERS, size: "large" }, STATUS).map((i) => i.id), ["orpheus", "ollama"]);
  assert.deepEqual(applyFilters(ITEMS, { ...NO_FILTERS, size: "small" }, STATUS).map((i) => i.id), ["llama", "whisper", "rustdesk"]);
  assert.equal(sizeBand(null), null);
  assert.equal(sizeBand(100e6), "medium");
});

test("home search groups results by category, Recommended first", () => {
  const g = searchGroups(ITEMS, { ...NO_FILTERS, q: "" }, STATUS);
  assert.deepEqual(g.map((x) => x.id), ["ai", "voice", "dev", "media"]);
  assert.deepEqual(g.find((x) => x.id === "voice").items.map((i) => i.id), ["lab", "whisper", "llama", "orpheus"]);
});

test("home search puts name matches before items that only mention the word", () => {
  const g = searchGroups(ITEMS, { ...NO_FILTERS, q: "llama" }, STATUS);
  const mention = toItem(raw({ id: "m", name: "Mentions", category: "voice", recommendedRank: 1, about: "runs in llama.cpp" }));
  const g2 = searchGroups([...ITEMS, mention], { ...NO_FILTERS, q: "llama" }, STATUS);
  assert.deepEqual(g.find((x) => x.id === "voice").items.map((i) => i.id), ["llama"]);
  assert.deepEqual(g2.find((x) => x.id === "voice").items.map((i) => i.id), ["llama", "m"]);
});

test("Recommended first sorts by rank then name; other sorts by name and size", () => {
  assert.deepEqual(sortRecommended([{ rank: 20, name: "b" }, { rank: 5, name: "z" }, { rank: 20, name: "a" }]).map((x) => x.name), ["z", "a", "b"]);
  assert.deepEqual(sortItems(ITEMS.slice(0, 3), "name").map((i) => i.id), ["llama", "orpheus", "whisper"]);
  assert.deepEqual(sortItems(ITEMS.slice(0, 3), "size").map((i) => i.id), ["orpheus", "llama", "whisper"]);
});

test("each item shows its state: running, stopped, update, installed or not", () => {
  const by = (id) => ITEMS.find((i) => i.id === id);
  assert.equal(stateOf(by("lab"), STATUS.lab), "running");
  assert.equal(stateOf(by("ollama"), STATUS.ollama), "stopped");
  assert.equal(stateOf(by("whisper"), STATUS.whisper), "update");
  assert.equal(stateOf(by("llama"), STATUS.llama), "installed");
  assert.equal(stateOf(by("copilot"), st("copilot")), "not");
  assert.equal(stateOf(by("copilot"), undefined), "checking");
  assert.equal(stateOf(by("copilot"), st("copilot", { installed: null })), "unknown");
});

test("paid and account badges show, and Recommended for low ranks", () => {
  const b = badgesOf(ITEMS.find((i) => i.id === "copilot")).map((x) => x.text);
  assert.deepEqual(b, ["Costs money", "Needs account"]);
  assert.deepEqual(badgesOf(ITEMS.find((i) => i.id === "whisper")).map((x) => x.text), ["Recommended"]);
});

test("only items for this computer: the catalog's platforms and detection's applies", () => {
  assert.equal(platformOf("Mozilla/5.0 (Macintosh; Intel Mac OS X)"), "mac");
  assert.equal(platformOf("Mozilla/5.0 (Windows NT 10.0; Win64)"), "windows");
  assert.equal(platformOf("Mozilla/5.0 (Linux; Android 14)"), "android");
  assert.deepEqual(forThisComputer(ITEMS, "mac").map((i) => i.id), ["orpheus", "ollama", "copilot", "xcode"]);
  assert.ok(!forThisComputer(ITEMS, "windows").some((i) => i.id === "xcode"));
  assert.ok(!forThisComputer(ITEMS, "windows", { rustdesk: st("rustdesk", { applies: false }) }).some((i) => i.id === "rustdesk"));
});

test("bundles: untick an item, installed items are skipped, the total size follows", () => {
  const b = { id: "v", name: "Voice", about: "", items: ["whisper", "orpheus", "rustdesk", "copilot", "missing"] };
  const status = { whisper: st("whisper", { installed: true }) };
  let plan = bundlePlan(b, ITEMS, status, new Set());
  assert.equal(plan.rows.length, 4);
  assert.equal(plan.have, 1);
  assert.deepEqual(plan.toInstall.map((i) => i.id), ["orpheus", "rustdesk", "copilot"]);
  assert.equal(plan.totalBytes, 2.09e9 + 26e6);
  assert.equal(plan.unknownSize, 1);
  plan = bundlePlan(b, ITEMS, status, toggle(new Set(), "orpheus"));
  assert.deepEqual(plan.toInstall.map((i) => i.id), ["rustdesk", "copilot"]);
  assert.equal(plan.totalBytes, 26e6);
  assert.equal(plan.rows.find((r) => r.item.id === "whisper").ticked, false);
  plan = bundlePlan(b, ITEMS, status, new Set(), (i) => i.id !== "copilot");
  assert.deepEqual(plan.toInstall.map((i) => i.id), ["orpheus", "rustdesk"]);
  assert.deepEqual([...toggle(toggle(new Set(), "a"), "a")], []);
});

test("the category sheet opens, Back closes it, Esc closes the top layer first", () => {
  let v = viewReducer(HOME, { t: "open", tile: "voice" });
  assert.equal(v.sheet, "voice");
  assert.deepEqual(viewReducer(v, { t: "back" }), HOME);
  v = viewReducer(v, { t: "overlay", o: "queue" });
  v = viewReducer(v, { t: "overlay", o: "confirm" });
  v = viewReducer(v, { t: "esc" });
  assert.deepEqual(v, { sheet: "voice", overlays: ["queue"] });
  v = viewReducer(v, { t: "esc" });
  assert.deepEqual(v, { sheet: "voice", overlays: [] });
  v = viewReducer(v, { t: "esc" });
  assert.deepEqual(v, HOME);
  assert.deepEqual(viewReducer(HOME, { t: "esc" }), HOME);
  assert.deepEqual(viewReducer({ sheet: "ai", overlays: ["bundle"] }, { t: "close", o: "bundle" }), { sheet: "ai", overlays: [] });
});

test("progress text shows bytes, speed and time left; the text bar shows the percent", () => {
  assert.equal(etaText(40), "about 40 s left");
  assert.equal(etaText(150), "about 3 min left");
  assert.equal(etaText(3900), "about 1 h 5 min left");
  assert.equal(etaText(null), "working out time left");
  assert.equal(fmtBytes(2.3e9), "2.3 GB");
  assert.equal(fmtBytes(24e6), "24 MB");
  assert.equal(textBar(61, 10), "██████░░░░ 61%");
  assert.equal(textBar(150, 4), "████ 100%");
  assert.deepEqual(bytesFromLine("Downloaded 1400 of 2300 MB"), { done: 1.4e9, total: 2.3e9 });
  assert.equal(bytesFromLine("Unpacking…"), null);
  const j = { state: "running", pct: 61, line: "", doneBytes: 1.4e9, totalBytes: 2.3e9, speed: 24e6 };
  assert.equal(progressText(j), "1.4 GB of 2.3 GB · 24 MB/s · about 38 s left");
  assert.equal(progressText({ ...j, state: "paused" }), "Paused at 61%");
  assert.equal(progressText({ ...j, state: "queued" }), "Waiting in the queue");
});

test("the queue runs one at a time; pause, resume and cancel change only that job", () => {
  let q = queueReducer([], { t: "add", base: "G:\\Apps", items: [{ id: "a", name: "A", sizeBytes: 100e6 }, { id: "b", name: "B", sizeBytes: 100e6 }] });
  assert.equal(nextToStart(q).id, "a");
  q = queueReducer(q, { t: "start", id: "a", now: 0 });
  assert.equal(nextToStart(q), null);
  q = queueReducer(q, { t: "progress", id: "a", stage: "download", pct: 10, line: "Downloaded 10 of 100 MB", now: 1000 });
  assert.equal(q[0].doneBytes, 10e6);
  assert.equal(q[0].speed, 10e6);
  // Adding the same item again while it's active does nothing.
  assert.equal(queueReducer(q, { t: "add", base: "x", items: [{ id: "a", name: "A", sizeBytes: 1 }] }).length, 2);
  q = queueReducer(q, { t: "pause", id: "a" });
  assert.equal(q[0].state, "paused");
  assert.equal(nextToStart(q).id, "b");
  assert.deepEqual(queueSummary(q), { current: q[0], waiting: 1, paused: 1, active: 2 });
  q = queueReducer(q, { t: "fail", id: "a", error: "Paused" });
  assert.equal(q[0].state, "paused", "the stopped call after a pause isn't a failure");
  q = queueReducer(q, { t: "resume", id: "a" });
  assert.equal(q[0].state, "queued");
  q = queueReducer(q, { t: "cancel", id: "b" });
  assert.equal(q[1].state, "cancelled");
  assert.equal(nextToStart(q).id, "a");
  q = queueReducer(q, { t: "clear" });
  assert.deepEqual(q.map((j) => j.id), ["a"]);
});

test("Verified ✓ SHA-256 shows only after the checksum check passed", () => {
  let q = queueReducer([], { t: "add", base: "G:\\Apps", items: [{ id: "a", name: "A", sizeBytes: 80e6 }] });
  q = queueReducer(q, { t: "start", id: "a", now: 0 });
  q = queueReducer(q, { t: "progress", id: "a", stage: "download", pct: 80, line: "Downloaded 64 of 80 MB", now: 1000 });
  assert.equal(q[0].verified, false);
  q = queueReducer(q, { t: "progress", id: "a", stage: "verify", pct: 90, line: "Checking a.onnx against the official SHA-256…", now: 2000 });
  assert.equal(q[0].state, "verifying");
  assert.equal(q[0].verified, false);
  q = queueReducer(q, { t: "progress", id: "a", stage: "done", pct: 100, line: "Installed and checked against the official SHA-256.", now: 3000 });
  assert.equal(q[0].verified, true);
  q = queueReducer(q, { t: "done", id: "a" });
  const t = toastFor(q[0], 80e6);
  assert.equal(t.title, "A installed");
  assert.equal(t.sub, "Verified ✓ SHA-256 matches · 80 MB");
  // A winget install (no checksum step) finishes without the badge.
  let w = queueReducer([], { t: "add", base: "G:\\Apps", items: [{ id: "w", name: "W", sizeBytes: null }] });
  w = queueReducer(queueReducer(w, { t: "start", id: "w", now: 0 }), { t: "done", id: "w" });
  assert.equal(w[0].verified, false);
  w = queueReducer(queueReducer([], { t: "add", base: "G:\\Apps", items: [{ id: "f", name: "F", sizeBytes: 1 }] }), { t: "start", id: "f", now: 0 });
  w = queueReducer(w, { t: "fail", id: "f", error: "SHA-256 didn't match" });
  assert.deepEqual([toastFor(w[0], 1).tone, toastFor(w[0], 1).title], ["error", "F didn't install"]);
});

test("one progress bar for a bundle: bytes done over bytes total", () => {
  const jobs = [
    { state: "done", pct: 100, doneBytes: 100, totalBytes: 100 },
    { state: "running", pct: 50, doneBytes: 150, totalBytes: 300 },
  ];
  assert.equal(overallPct(jobs), 62.5);
  assert.equal(overallPct([{ state: "done", pct: 100, doneBytes: 0, totalBytes: null }, { state: "queued", pct: 0, doneBytes: 0, totalBytes: null }]), 50);
  assert.equal(overallPct([]), 0);
});

test("running services: counts, ports and memory when known; the Voice bar lists only voice servers", () => {
  const svc = [
    { key: "a", name: "A", item: "lab", port: 8091, running: true, canStart: true, canStop: true, memoryBytes: 640e6 },
    { key: "w", name: "W", item: "whisper", port: 8081, running: true, canStart: false, canStop: false },
    { key: "l", name: "LM", item: "lmstudio", port: 1234, running: true, canStart: false, canStop: false },
    { key: "c", name: "C", item: "lab", port: 8092, running: false, canStart: true, canStop: false },
  ];
  assert.deepEqual(runningSummary(svc), { count: 3, ports: [1234, 8081, 8091], memory: 640e6 });
  assert.deepEqual(servicesInCategory(svc, ITEMS, "voice").map((s) => s.key), ["a", "w", "c"]);
  assert.equal(runningSummary([]).memory, null);
  assert.equal(homeSubtitle(ITEMS, STATUS, svc), "8 items for this computer · 5 installed · 1 update · 3 services running");
});

test("My setup shows installed apps, running and updatable ones first, no model files", () => {
  assert.deepEqual(mySetup(ITEMS, STATUS).map((i) => i.id), ["lab", "whisper", "ollama", "llama"]);
});
