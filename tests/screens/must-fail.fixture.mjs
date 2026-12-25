// N201: a deliberately wrong screen test. tests/ui/checks.test.mjs runs it and expects it to FAIL, which
// proves a broken change turns the checks red (and that a failing screen test still lets the run end).
// It is not named *.test.mjs, so `node --test tests/ui` never runs it by itself.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render } from "./harness.mjs";

after(close);

test("a broken change: OK on a waiting change is expected to send ok:false", async () => {
  const { ImprovePage } = await load("src/pages/ImprovePage.tsx");
  const tally = { tests: 1, fixed: 1, broke: 0, same: 0, nowMs: 0, newMs: 0 };
  const w = { id: "w1", track: "code", title: "Waiting", before: "", after: "", state: "waiting", why: "", createdAt: 1, proof: { practice: tally, hidden: tally } };
  const st = { running: false, working: "", since: 0, rounds: 0, tests: 0, reserve: 30, areas: [], waiting: [w], changes: [] };
  const s = await render(React.createElement(ImprovePage), { improve_status: st, improve_change_decide: null });
  await s.click("OK");
  // The page really sends ok:true, so this line fails and leaves the screen drawn (close() must clean up).
  assert.deepEqual(s.sent("improve_change_decide")[0].args, { id: "w1", ok: false });
});
