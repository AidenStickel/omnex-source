// 5.15 (N190): the Improve page's labels, the Undo rule and how the page is reached. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { proofText, undoBlocker, areaLine, tallyText, gainText } from "../../src/lib/improve.ts";
import { HUBS, hubOf, palettePages } from "../../src/lib/hubs.ts";

const tally = (o = {}) => ({ tests: 0, fixed: 0, broke: 0, same: 0, nowMs: 0, newMs: 0, ...o });
const change = (id, track, state, o = {}) => ({
  id, track, state, title: id, before: "a", after: "b", why: "", createdAt: 0, proof: { practice: tally(), hidden: tally() }, ...o,
});

test("proof shows practice and the hidden check, with the speed change", () => {
  const p = { practice: tally({ tests: 25, fixed: 7, same: 18, nowMs: 1000, newMs: 800 }), hidden: tally({ tests: 10, fixed: 2, same: 8 }) };
  assert.equal(proofText(p), "Practice (25 tests): 7 better, 0 worse, 18 same, 20% faster · Hidden check (10): 2 better, 0 worse, 8 same");
  assert.equal(proofText({ practice: tally(), hidden: tally() }), "Not tested.");
  assert.equal(tallyText(tally({ tests: 3, broke: 1, same: 2, nowMs: 1000, newMs: 1500 })), "0 better, 1 worse, 2 same, 50% slower");
});

test("Undo works on the newest change in use in each area, like improve.rs", () => {
  // Newest first, as Rust sends it.
  const list = [change("s2", "settings", "live"), change("k1", "knowledge", "live"), change("s1", "settings", "live"), change("s0", "settings", "dropped")];
  assert.equal(undoBlocker(list, list[0]), "");
  assert.equal(undoBlocker(list, list[1]), "", "another area doesn't block");
  assert.match(undoBlocker(list, list[2]), /s2/);
  assert.notEqual(undoBlocker(list, list[3]), "", "a dropped change has nothing to undo");
  assert.notEqual(undoBlocker(list, change("w", "code", "waiting")), "");
});

test("area tiles say what's missing in plain words", () => {
  const a = { id: "settings", label: "Speed and settings", on: true, connected: true, whyNot: "", tried: 12, kept: 2, waiting: 0, resting: false };
  assert.equal(areaLine(a), "12 tried · 2 kept");
  assert.equal(areaLine({ ...a, waiting: 3, resting: true }), "12 tried · 2 kept · 3 waiting · resting");
  assert.equal(areaLine({ ...a, on: false }), "Off");
  assert.equal(areaLine({ ...a, connected: false, whyNot: "Not connected yet. It comes in a later update." }), "Not connected yet. It comes in a later update.");
});

test("N191: the settings tile shows the measured gain in plain words", () => {
  assert.equal(gainText({ kept: 1, speedPercent: 12.4, score: 0 }), "+12% speed, same score");
  assert.equal(gainText({ kept: 2, speedPercent: -8, score: 3 }), "8% slower, 3 more right");
  assert.equal(gainText({ kept: 1, speedPercent: 0.2, score: -1 }), "same speed, 1 fewer right");
  assert.equal(gainText(null), "");
  assert.equal(gainText({ kept: 0, speedPercent: 0, score: 0 }), "", "nothing in use, nothing to show");
  const page = fs.readFileSync(new URL("../../src/pages/ImprovePage.tsx", import.meta.url), "utf8");
  assert.match(page, /gainText\(a\.gain\)/, "each tile shows its gain");
});

test("Improve has its own place in the menu, the command palette and the app", () => {
  assert.ok(HUBS.some((h) => h.id === "improve" && !h.advanced));
  assert.equal(hubOf("improve")?.id, "improve");
  assert.ok(palettePages(false, false).some((p) => p.id === "improve"));
  const app = fs.readFileSync(new URL("../../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /page === "improve" && <ImprovePage/);
  assert.match(app, /invoke\("improve_resume"\)/, "the loop picks up again when Omnex opens");
  const lib = fs.readFileSync(new URL("../../src-tauri/src/lib.rs", import.meta.url), "utf8") + fs.readFileSync(new URL("../../src-tauri/src/handlers.rs", import.meta.url), "utf8"); // commands are listed in handlers.rs
  for (const c of ["improve_status", "improve_start", "improve_stop", "improve_resume", "improve_change_undo", "improve_change_decide", "improve_area_set", "improve_reserve_set"]) {
    assert.ok(lib.includes(`improve::${c}`), c);
  }
});
