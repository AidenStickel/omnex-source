// N202: speed budgets. A bigger start-up bundle fails the build, pages load only when opened, and page changes
// are timed for Settings → About. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { BUDGETS, check, measure } from "../../scripts/speed-budgets.mjs";
import { BUDGET_PAGE_MS, pageTimer } from "../../src/lib/speed.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** A small dist folder: index.html loads the entry and one preloaded chunk; a page chunk loads later. */
function fakeDist(sizes) {
  const dir = mkdtempSync(join(tmpdir(), "omnex-dist-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(
    join(dir, "index.html"),
    `<!doctype html><html><head>
    <script type="module" crossorigin src="/assets/index-a1.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/vendor-b2.js">
    <link rel="stylesheet" crossorigin href="/assets/index-c3.css">
    </head><body><div id="root"></div></body></html>`,
  );
  for (const [name, kb] of Object.entries(sizes)) writeFileSync(join(dir, "assets", name), "x".repeat(kb * 1024));
  return dir;
}

test("the start-up bundle counts the entry, its preloaded chunks and its styles, not pages loaded later", () => {
  const dir = fakeDist({ "index-a1.js": 300, "vendor-b2.js": 200, "index-c3.css": 50, "LibraryPage-d4.js": 900 });
  try {
    const m = measure(dir);
    assert.equal(m.startJsKb, 500);
    assert.equal(m.startCssKb, 50);
    assert.deepEqual(m.startFiles.sort(), ["index-a1.js", "index-c3.css", "vendor-b2.js"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a slower build fails the check", () => {
  assert.deepEqual(check({ startJsKb: BUDGETS.startJsKb, startCssKb: BUDGETS.startCssKb }), [], "at the budget passes");
  const slower = check({ startJsKb: BUDGETS.startJsKb + 1, startCssKb: BUDGETS.startCssKb });
  assert.equal(slower.length, 1);
  assert.match(slower[0], /start-up JavaScript/);
  assert.equal(check({ startJsKb: 0, startCssKb: BUDGETS.startCssKb + 1 }).length, 1);
});

test("every build runs the speed check", () => {
  const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  assert.match(pkg.scripts.build, /vite build && node scripts\/speed-budgets\.mjs$/);
});

test("pages load only when opened", () => {
  const app = readFileSync(resolve(root, "src/App.tsx"), "utf8");
  // Drawn at start (Chat stays mounted, Overview is the first page, sign-in can show at start), and pages that
  // Chat or the menu already load at start for a part of them (a lazy import would not split those out).
  const eager = ["ChatPage", "OverviewPage", "LoginPage", "BrowserPage", "ConnectionsPage", "AccountsPage", "HistoryPage", "ChatGptPage", "VoiceStudioPage", "ProfilePage"];
  const pages = [...app.matchAll(/from "\.\/pages\/(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(pages.filter((p) => !eager.includes(p)), [], "only the start pages are imported up front");
  for (const p of ["LibraryPage", "ImprovePage", "InstallsPage", "SettingsPage", "PdfReaderPage", "DocumentsPage", "CodePage", "NotesPage"]) {
    assert.match(app, new RegExp(`import\\("\\./pages/${p}"\\)`), `${p} loads when opened`);
  }
  assert.match(app, /<Suspense/);
});

test("a page change is timed from the click to the drawn page", () => {
  let now = 1000;
  const t = pageTimer(() => now);
  assert.equal(t.done("chat"), null, "nothing started");
  t.start("library");
  now += 42;
  assert.equal(t.done("chat"), null, "a different page is not this change");
  assert.equal(t.done("library"), 42);
  assert.equal(t.done("library"), null, "counted once");
  t.start("improve");
  now += 15_000;
  assert.equal(t.done("improve"), null, "a change that took over 10 s was not a page change (the window was hidden or asleep)");
  assert.equal(BUDGET_PAGE_MS, 100);
});

test("Settings shows start-up, page change and memory against their budgets", async () => {
  const { close, load, React, render } = await import("../screens/harness.mjs");
  try {
    const { ReliabilityCard } = await load("src/components/Reliability.tsx");
    const perf = {
      runs: [{ at: 1, startMs: 1300, memoryMb: 350 }],
      memoryMb: 350,
      budgetStartMs: 1500,
      budgetPageMs: 100,
      budgetMemoryMb: 400,
      startOk: true,
      pages: [{ at: 2, page: "library", ms: 180 }, { at: 1, page: "chat", ms: 40 }],
      pageMs: 180,
      pageSlowestMs: 180,
      pageOk: false,
      memoryOk: true,
    };
    const s = await render(React.createElement(ReliabilityCard), { update_channel_get: "stable", crash_reports: { optIn: false, reports: [] }, perf_status: perf });
    assert.match(s.text(), /Start-up 1\.3 s · budget 1\.5 s/);
    assert.match(s.text(), /Page change 180 ms · budget 100 ms/);
    assert.match(s.text(), /Memory 350 MB · budget 400 MB/);
    const page = [...s.host.querySelectorAll(".badge")].find((b) => b.textContent.startsWith("Page change"));
    assert.ok(page.className.includes("badge-warn"), "over budget is marked");
    await s.unmount();
  } finally {
    await close();
  }
});
