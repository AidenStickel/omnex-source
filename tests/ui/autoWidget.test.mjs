// Autonomy widget (owner, 2026-12-28): the floating Automation button's pure parts. What the dot, label and line say
// for every reading (handoff, off, problem, approvals, golden baseline, pipeline, working, idle), when turning it off
// asks first (only mid-install), the expand / collapse rules, the window size, the switch's stored value, and
// "show / hide the automation widget" by voice. Position clamping is tested in Rust (src-tauri/src/auto/widget.rs).
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { CARD_MAX_H, CARD_W, confirmOff, expandNext, fitSize, PILL, stateText, view, widgetOn, WIDGET_KEYS } from "../../src/lib/auto/widget.ts";
import { autoStep, describeAuto, widgetReply } from "../../src/lib/voice/autonomyCommands.ts";

const base = (over = {}) => ({ rootFound: true, stopped: false, stop: null, waitBaseline: false, status: { state: "idle" }, recent: [], approvals: 0, problem: null, backup: null, ...over });

test("on and idle: green", () => {
  const v = view(base());
  assert.deepEqual([v.kind, v.tone, v.on, v.label], ["idle", "on", true, "On"]);
  assert.equal(v.line, "Waiting for the next task.");
  assert.equal(view(base({ rootFound: false, status: null })).line, "The worker hasn't run yet.");
  assert.equal(view(null).line, "Reading…");
});

test("off: gray, with who stopped it", () => {
  const at = new Date(Date.now() - 5 * 60_000).toISOString();
  const v = view(base({ stopped: true, stop: { at, by: "voice" } }));
  assert.deepEqual([v.kind, v.tone, v.on, v.label], ["off", "off", false, "Off"]);
  assert.match(v.line, /^Stopped by voice 5 min ago\. Nothing runs until you turn it on\.$/);
  assert.equal(view(base({ stopped: true, stop: { reason: "owner" } })).line, "Stopped. Nothing runs until you turn it on.");
});

test("handoff: paused at 95% weekly usage, switch accounts", () => {
  const v = view(base({ stopped: true, stop: { reason: "handoff", weeklyPct: 95.2 }, status: { state: "handoff" } }));
  assert.deepEqual([v.kind, v.tone, v.on], ["handoff", "wait", false]);
  assert.equal(v.line, "Paused at 95% weekly usage: switch accounts");
  assert.equal(v.label, "Paused: switch accounts");
  // A plain STOP with the status saying handoff counts too; the usage falls back to the status.
  assert.equal(view(base({ stopped: true, stop: {}, status: { state: "handoff", usageWeeklyPct: 96 } })).line, "Paused at 96% weekly usage: switch accounts");
});

test("problem and approvals: red", () => {
  const p = view(base({ problem: { id: "p", kind: "problem", title: "Live check failed", at: "2026-12-28T03:00:00Z" } }));
  assert.deepEqual([p.kind, p.tone, p.line], ["problem", "bad", "Live check failed"]);
  assert.equal(view(base({ status: { state: "failed", task: "Build 5.12.2" } })).line, "Build 5.12.2");
  const a = view(base({ approvals: 2 }));
  assert.deepEqual([a.kind, a.tone, a.label, a.line], ["approval", "bad", "Needs your OK", "2 waiting for your OK in the Inbox"]);
  assert.equal(view(base({ approvals: 2, stopped: true })).kind, "off", "off wins: the switch shows the truth");
});

test("waiting for the golden baseline and the pipeline: amber", () => {
  const b = view(base({ waitBaseline: true, status: { state: "building" } }));
  assert.deepEqual([b.kind, b.tone, b.label], ["baseline", "wait", "Waiting for golden baseline"]);
  for (const s of ["checking", "building", "live-check", "benchmark", "waiting-install", "backing-up", "installing", "health-check", "rolling-back", "lab-starting"]) {
    const v = view(base({ status: { state: s, task: "5.12.2" } }));
    assert.deepEqual([v.kind, v.tone, v.line], ["pipeline", "wait", "5.12.2"], s);
  }
  assert.equal(view(base({ status: { state: "installing" } })).label, "Installing");
  const w = view(base({ status: { state: "working", task: "Faster wake word" } }));
  assert.deepEqual([w.kind, w.tone, w.label, w.line], ["working", "on", "Working", "Faster wake word"]);
  assert.equal(view(base({ status: { state: "lab-running" } })).label, "Omnex Lab running");
});

test("every status state reads in plain words", () => {
  assert.equal(stateText("live-check"), "Live check");
  assert.equal(stateText("waiting-install"), "Waiting to install");
  assert.equal(stateText("new-thing"), "new thing");
  assert.equal(stateText(undefined), "Idle");
});

test("turning it off asks first only in the middle of an install", () => {
  for (const s of ["backing-up", "installing", "health-check", "rolling-back"]) assert.ok(confirmOff(base({ status: { state: s } })), s);
  for (const s of ["idle", "building", "working", "waiting-install", "done"]) assert.ok(!confirmOff(base({ status: { state: s } })), s);
  assert.ok(!confirmOff(base({ stopped: true, status: { state: "installing" } })), "already off");
  assert.ok(!confirmOff(null));
});

test("expand and collapse: hover opens, leaving closes, a click pins", () => {
  const shut = { open: false, pinned: false };
  const hov = expandNext(shut, "hover");
  assert.deepEqual(hov, { open: true, pinned: false });
  assert.deepEqual(expandNext(hov, "leave"), shut);
  const pin = expandNext(shut, "click");
  assert.deepEqual(pin, { open: true, pinned: true });
  assert.deepEqual(expandNext(pin, "leave"), pin, "a clicked-open card stays when the mouse leaves");
  assert.deepEqual(expandNext(pin, "hover"), pin);
  assert.deepEqual(expandNext(pin, "click"), shut, "a second click closes it");
  assert.deepEqual(expandNext(hov, "click"), pin, "clicking a hover-opened card pins it");
  assert.deepEqual(expandNext(shut, "ask"), pin, "a confirm keeps the card open");
  assert.deepEqual(expandNext(pin, "close"), shut);
});

test("the window fits what is drawn", () => {
  assert.deepEqual(fitSize(false, 999), { w: PILL.w, h: PILL.h });
  assert.deepEqual(PILL, { w: 180, h: 40 });
  assert.deepEqual(fitSize(true, 333.2), { w: CARD_W, h: 334 });
  assert.equal(fitSize(true, 5000).h, CARD_MAX_H);
  assert.equal(fitSize(true, 0).h, 260, "unmeasured: a sensible height");
  assert.equal(fitSize(true, NaN).h, 260);
});

test("the switch's stored value: on unless turned off", () => {
  assert.equal(WIDGET_KEYS.on, "device.auto.widget");
  assert.equal(WIDGET_KEYS.pos, "device.auto.widgetPos");
  for (const v of [undefined, null, "", "1", "true"]) assert.ok(widgetOn(v), String(v));
  for (const v of ["0", "false", " OFF "]) assert.ok(!widgetOn(v), v);
});

test("voice: show / hide the automation widget", () => {
  for (const t of ["show the automation widget", "Argus, show the automation widget.", "bring back the automation widget", "open the autonomy widget please", "automation widget on", "turn on the floating automation button"]) {
    assert.deepEqual(autoStep(t), { action: "auto_widget", args: { op: "show" } }, t);
  }
  for (const t of ["hide the automation widget", "Hey Omnex, hide the automation widget", "close the worker widget", "automation widget off", "get rid of the automation pill"]) {
    assert.deepEqual(autoStep(t), { action: "auto_widget", args: { op: "hide" } }, t);
  }
  for (const t of ["show the widget", "hide", "show automation", "stop all work"]) assert.notEqual(autoStep(t)?.action, "auto_widget", t);
  assert.equal(describeAuto({ action: "auto_widget", args: { op: "hide" } }), "Hide the automation widget");
  assert.equal(describeAuto({ action: "auto_widget", args: { op: "show" } }), "Show the automation widget");
  assert.match(widgetReply(false), /show the automation widget/);
});
