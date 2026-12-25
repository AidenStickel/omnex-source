// N208 Build itself (Omnex Next): the page's labels, Keep and Undo rules, the page check a Next copy runs on itself,
// and how the page is reached. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { actions, isNewIdea, limitsLine, onFor, selfCheckTour, slotLine, STATE_LABEL, todayLine, tourPages } from "../../src/lib/selfbuild.ts";
import { HUBS, hubOf, palettePages } from "../../src/lib/hubs.ts";

const row = (state, o = {}) => ({ id: "bug:x", kind: "bug", lane: "fix", title: "Fix x", why: "", score: 1, size: 2, state, branch: "", commitId: "abc1234", proof: "", pictures: [], ai: "cloud", minutes: 0, cost: 0, tries: 1, goal: "", createdAt: 0, updatedAt: 0, ...o });

test("the header says how long it has been on and what happened today", () => {
  const now = 10 * 86_400_000;
  assert.equal(onFor(now - 2 * 86_400_000 - 5, now), "On for 2 days");
  assert.equal(onFor(now - 3 * 3_600_000, now), "On for 3 hours");
  assert.equal(onFor(now - 60_000, now), "On for 1 minute");
  assert.equal(onFor(0, now), "");
  assert.equal(todayLine(3, 1), "Today: 3 kept in Next, 1 thrown away");
});

test("Keep works on changes ready for you; Undo also takes a kept change back", () => {
  assert.deepEqual(actions(row("waiting")), { keep: true, undo: true });
  assert.deepEqual(actions(row("next")), { keep: true, undo: true });
  assert.deepEqual(actions(row("kept")), { keep: false, undo: true });
  for (const s of ["found", "working", "thrown", "undone"]) assert.deepEqual(actions(row(s)), { keep: false, undo: false }, s);
  assert.ok(isNewIdea(row("waiting", { kind: "idea", lane: "new" })));
  assert.ok(!isNewIdea(row("waiting")));
  assert.equal(STATE_LABEL.waiting, "Ready for you");
});

test("slots and limits read in plain words", () => {
  const slots = { live: null, a: null, b: null, building: null, updates: 0, failedUpdates: 0, lastError: "" };
  assert.match(slotLine(slots), /hasn't been built yet/);
  assert.match(slotLine({ ...slots, live: "a" }), /runs from slot A\. A new build goes into slot B; slot A stays as the last good version/);
  const cfg = { reserve: 40, claudePerDay: 12, jobMinutes: 60, freeGb: 30 };
  assert.equal(limitsLine(cfg), "Limits: 40% of my plan kept for me · 12 Claude jobs a day · 60 minutes a job · 30 GB free");
});

test("a Next copy opens every page once and reports each page's own errors", async () => {
  const pages = tourPages(HUBS);
  assert.ok(pages.includes("overview") && pages.includes("selfbuild") && pages.includes("slack"), "hubs and their tabs");
  assert.equal(new Set(pages).size, pages.length, "each page once");
  const opened = [];
  const reports = [];
  let errors = ["left over from before"];
  const bad = await selfCheckTour({
    pages: ["chat", "notes", "code"],
    go: (p) => {
      opened.push(p);
      if (p === "notes") errors.push("TypeError: x is undefined");
    },
    wait: async () => {},
    takeErrors: () => errors.splice(0, errors.length),
    report: async (p, e) => void reports.push([p, e]),
  });
  assert.deepEqual(opened, ["chat", "notes", "code"]);
  assert.deepEqual(reports, [["chat", []], ["notes", ["TypeError: x is undefined"]], ["code", []]]);
  assert.equal(bad, 1);
});

test("Build itself is a tab of Improve in the menu, the palette and the app", () => {
  const improve = HUBS.find((h) => h.id === "improve");
  assert.ok(improve && !improve.advanced);
  assert.deepEqual(improve.tabs.map((t) => t.id), ["improve", "selfbuild"]);
  assert.equal(hubOf("selfbuild")?.id, "improve");
  assert.ok(palettePages(false, false).some((p) => p.id === "selfbuild"));
  const app = fs.readFileSync(new URL("../../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /page === "selfbuild" && <SelfBuildPage/);
  assert.match(app, /invoke\("selfbuild_resume"\)/, "it picks up again when Omnex opens");
  assert.match(app, /invoke\("selfcheck_ready"\)/);
  const lib = fs.readFileSync(new URL("../../src-tauri/src/lib.rs", import.meta.url), "utf8") + fs.readFileSync(new URL("../../src-tauri/src/handlers.rs", import.meta.url), "utf8"); // commands are listed in handlers.rs
  for (const c of ["selfbuild_status", "selfbuild_toggle", "selfbuild_resume", "selfbuild_setup", "selfbuild_keep", "selfbuild_undo", "selfbuild_open_next", "selfcheck_page"]) {
    assert.ok(lib.includes(`selfbuild::app::${c}`), c);
  }
  const page = fs.readFileSync(new URL("../../src/pages/SelfBuildPage.tsx", import.meta.url), "utf8");
  for (const label of ["Build itself", "Ready for you", "Keep", "Undo", "Open Next", "Make the Next copy"]) assert.ok(page.includes(label), label);
});

test("the phone has a Build itself card with Stop, Keep and Undo", () => {
  const mobile = fs.readFileSync(new URL("../../src-tauri/src/mobile.rs", import.meta.url), "utf8");
  assert.match(mobile, /"selfBuild" =>/);
  assert.match(mobile, /"selfBuild": crate::selfbuild::app::phone_card/);
  const card = fs.readFileSync(new URL("../../mobile/lib/selfbuild.dart", import.meta.url), "utf8");
  for (const a of ["'on'", "'off'", "'keep'", "'undo'"]) assert.ok(card.includes(a), a);
  assert.match(fs.readFileSync(new URL("../../mobile/lib/home.dart", import.meta.url), "utf8"), /SelfBuildCard/);
});
