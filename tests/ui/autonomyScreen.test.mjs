// Autonomy on the real screens (fake Rust side): the page shows the worker's state, task and weekly usage; Stop all
// work makes STOP and turns into Resume; Approve / Decline write the answer; Rollback asks first and sends the
// snapshot's folder name; Back up now and Start Omnex Lab run their scripts; a missing script disables its button;
// the Home chip shows only while the worker is busy; the Inbox card lists open approvals. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

const SNAP = "2026-12-28_0300_5.12.1_pre-update";

function fake(over = {}) {
  const state = { stopped: false, answers: {}, runs: [] };
  const ov = () => ({
    root: "G:\\OmnexWork\\auto",
    rootFound: true,
    backupsDir: "G:\\OmnexBackups",
    stopped: state.stopped,
    stopInfo: state.stopped ? { at: new Date().toISOString(), by: "button" } : null,
    status: { state: "building", task: "Fix the mic dropout", since: new Date(Date.now() - 600_000).toISOString(), usageWeeklyPct: 61.4, next: "Tests" },
    reports: [
      { id: "chg-2", at: new Date(Date.now() - 120_000).toISOString(), kind: "change", title: "Mic reconnects after sleep", body: "## What\n- reopen the mic", commit: "abcdef123456", version: "5.12.2" },
      { id: "prob-1", at: new Date(Date.now() - 3_600_000).toISOString(), kind: "problem", title: "Live check failed once", body: "Retried." },
    ],
    approvals: Object.keys(state.answers).includes("ap-1") ? [] : [{ id: "ap-1", at: new Date().toISOString(), kind: "approval", title: "Publish 5.12.2 for Mac and phone", body: "All tests pass.", actions: [{ id: "approve", label: "Approve" }, { id: "decline", label: "Decline" }], answer: null }],
    backups: [
      { name: SNAP, path: `G:\\OmnexBackups\\${SNAP}`, hasManifest: true, version: "5.12.1", commit: "0123456789", at: "2026-12-28T03:00:00Z", reason: "pre-update", sizeBytes: 2.5 * 1024 ** 3, files: 120 },
      { name: "half", path: "G:\\OmnexBackups\\half", hasManifest: false, version: null, commit: null, at: null, reason: null, sizeBytes: null, files: 0 },
    ],
    lab: null,
    scripts: { backup: true, rollback: true, lab: true },
    ...over,
  });
  return {
    state,
    answers: {
      auto_overview: () => ov(),
      auto_status: () => ({ stopped: state.stopped, state: "working", task: "Fix the mic dropout" }),
      auto_stop: ({ by }) => { state.by = by; const n = !state.stopped; state.stopped = true; return n; },
      auto_resume: () => { const h2 = state.stopped; state.stopped = false; return h2; },
      auto_answer: ({ id, answer }) => { state.answers[id] = answer; return null; },
      auto_run: ({ what, snapshot }) => { state.runs.push([what, snapshot]); return 1234; },
      settings_get_all: () => ({}),
      settings_set: () => null,
    },
  };
}

test("Autonomy page: state, usage, stop and resume", async () => {
  const f = fake();
  const { AutonomyPage } = await load("src/pages/AutonomyPage.tsx");
  const s = await render(h(AutonomyPage), f.answers);
  await settleUntil(() => s.text().includes("Fix the mic dropout"));
  const t = s.text();
  for (const want of ["Building", "Fix the mic dropout", "61%", "Pauses at 95%", "Mic reconnects after sleep", "Publish 5.12.2 for Mac and phone", "v5.12.1", "Before an update", "2.5 GB", "Not running"]) assert.ok(t.includes(want), `shows ${want}`);
  await s.click("Stop all work");
  assert.equal(s.sent("auto_stop").length, 1);
  assert.equal(f.state.by, "button");
  await settleUntil(() => s.text().includes("Resume"));
  assert.ok(s.text().includes("Stopped"));
  assert.ok(s.text().includes("Nothing runs until you press Resume"));
  await s.click("Resume");
  assert.equal(s.sent("auto_resume").length, 1);
  await settleUntil(() => s.text().includes("Stop all work"));
  await s.unmount();
});

test("Autonomy page: approvals write answers; rollback asks first; backup and Lab run scripts", async () => {
  const f = fake();
  const { AutonomyPage } = await load("src/pages/AutonomyPage.tsx");
  const s = await render(h(AutonomyPage), f.answers);
  await settleUntil(() => s.text().includes("Publish 5.12.2"));
  await s.click("Approve");
  assert.deepEqual(s.sent("auto_answer").map((c) => c.args), [{ id: "ap-1", answer: "approve" }]);
  await settleUntil(() => s.text().includes("Nothing is waiting for your OK"));

  const rollbacks = s.buttons().filter((b) => b.textContent.trim() === "Rollback");
  assert.equal(rollbacks.length, 2);
  assert.ok(rollbacks[1].disabled, "a backup without a manifest can't be rolled back to");
  await s.click(rollbacks[0]);
  assert.equal(s.sent("auto_run").length, 0, "nothing runs before the confirm");
  assert.ok(s.text().includes("Roll back Omnex to v5.12.1?"));
  await s.click("Cancel");
  assert.ok(!s.text().includes("Roll back Omnex to"));
  await s.click(s.buttons().find((b) => b.textContent.trim() === "Rollback"));
  await s.click("Yes, roll back");
  assert.deepEqual(f.state.runs, [["rollback", SNAP]]);

  await s.click("Back up now");
  await s.click("Start Omnex Lab");
  assert.deepEqual(f.state.runs.slice(1), [["backup", null], ["lab", null]]);
  await s.unmount();
});

test("Autonomy page: missing scripts disable their buttons; a running Lab shows", async () => {
  const f = fake({ scripts: { backup: false, rollback: false, lab: false }, lab: { pid: 77, since: new Date().toISOString(), version: "5.13.0-lab" } });
  const { AutonomyPage } = await load("src/pages/AutonomyPage.tsx");
  const s = await render(h(AutonomyPage), f.answers);
  await settleUntil(() => s.text().includes("Omnex Lab"));
  assert.ok(s.button("Back up now").disabled);
  assert.ok(s.button("Start Omnex Lab").disabled);
  assert.ok(s.buttons().filter((b) => b.textContent.trim() === "Rollback").every((b) => b.disabled));
  assert.ok(s.text().includes("Running v5.13.0-lab"));
  await s.unmount();
});

test("Home Stop chip: shows while working and stops by button", async () => {
  const f = fake();
  const { default: HomeStopChip } = await load("src/components/auto/HomeStopChip.tsx");
  const s = await render(h(HomeStopChip), f.answers);
  await settleUntil(() => s.text().includes("Worker"));
  assert.ok(s.text().includes("Worker: Working · Fix the mic dropout"));
  await s.click("Stop");
  assert.equal(s.sent("auto_stop").length, 1);
  await settleUntil(() => !s.text().includes("Worker"));
  assert.equal(s.text(), "", "the chip hides once stopped");
  await s.unmount();
  const idle = await render(h(HomeStopChip), { ...f.answers, auto_status: () => ({ stopped: false, state: "idle" }) });
  assert.equal(idle.text(), "");
  await idle.unmount();
});

test("Inbox card: open approvals with Approve and Decline", async () => {
  const f = fake();
  const { default: InboxAutoCard } = await load("src/components/auto/AutoApprovals.tsx");
  const s = await render(h(InboxAutoCard), f.answers);
  await settleUntil(() => s.text().includes("needs your OK"));
  assert.ok(s.text().includes("The worker needs your OK (1)"));
  await s.click("Decline");
  assert.deepEqual(s.sent("auto_answer").map((c) => c.args), [{ id: "ap-1", answer: "decline" }]);
  await settleUntil(() => s.text() === "");
  await s.unmount();
});
