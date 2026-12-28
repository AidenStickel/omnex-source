// Autonomy widget on the real screen (fake Rust side): the pill shows the dot and the on/off switch; the switch
// writes and removes STOP through auto_stop / auto_resume (asking first only mid-install); a click opens the card
// with the state, task, usage, the last reports, approvals, the newest backup and its buttons; hovering ~400 ms opens
// it and leaving closes it; the window is resized to fit; Hide closes it; the Autonomy page's Floating widget switch
// shows and hides it. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
globalThis.MouseEvent = window.MouseEvent;

function fake(over = {}) {
  const state = { stopped: false, runs: [], shown: [], pages: [], fits: [], status: { state: "working", task: "Faster wake word", since: new Date(Date.now() - 600_000).toISOString(), usageWeeklyPct: 61.4, next: "Tests" }, ...over };
  const glance = () => ({
    rootFound: true,
    stopped: state.stopped,
    stop: state.stopped ? state.stop ?? { at: new Date().toISOString(), by: "button" } : null,
    waitBaseline: !!state.waitBaseline,
    status: state.status,
    recent: [
      { id: "c3", kind: "change", title: "Mic reconnects after sleep", at: new Date(Date.now() - 120_000).toISOString() },
      { id: "i2", kind: "install", title: "Installed 5.12.2", at: new Date(Date.now() - 3_600_000).toISOString() },
      { id: "b1", kind: "backup", title: "Daily backup", at: new Date(Date.now() - 7_200_000).toISOString() },
    ],
    approvals: state.approvals ?? 1,
    problem: null,
    backup: "2026-12-28_0300_5.12.1_pre-install",
  });
  return {
    state,
    answers: {
      auto_stop: ({ by }) => { state.by = by; const n = !state.stopped; state.stopped = true; return n; },
      auto_resume: () => { const was = state.stopped; state.stopped = false; return was; },
      auto_run: ({ what }) => { state.runs.push(what); return 42; },
      auto_widget: ({ op, w, h: hh }) => {
        if (op === "glance") return glance();
        if (op === "show" || op === "hide") { state.shown.push(op === "show"); return op === "show"; }
        if (op === "fit") { state.fits.push([w, hh]); return null; }
        if (op === "drag") { state.drags = (state.drags ?? 0) + 1; return null; }
        throw `Unknown widget step: ${op}`;
      },
      app_show_main: ({ page }) => { state.pages.push(page); return null; },
      settings_get_all: () => (state.widgetSetting == null ? {} : { "device.auto.widget": state.widgetSetting }),
      settings_set: () => null,
    },
  };
}

const sw = (s) => s.host.querySelector('[role="switch"]');
const pill = (s) => s.host.querySelector(".aw-main");
const dot = (s) => s.host.querySelector(".aw-dot");

test("Widget: the pill shows on, and the switch writes and removes STOP", async () => {
  const f = fake({ approvals: 0 });
  const { AutoWidget } = await load("src/components/auto/AutoWidget.tsx");
  const s = await render(h(AutoWidget), f.answers);
  await settleUntil(() => sw(s)?.getAttribute("aria-checked") === "true");
  assert.equal(s.text(), "Automation", "collapsed: just the word, the dot and the switch");
  assert.ok(dot(s).classList.contains("on"), "green while working");
  assert.deepEqual(f.state.fits.at(-1), [180, 40], "the window fits the pill");
  await s.click(sw(s));
  assert.equal(s.sent("auto_stop").length, 1);
  assert.equal(f.state.by, "button");
  await settleUntil(() => sw(s).getAttribute("aria-checked") === "false");
  assert.ok(dot(s).classList.contains("off"), "gray when off");
  await s.click(sw(s));
  assert.equal(s.sent("auto_resume").length, 1);
  await settleUntil(() => sw(s).getAttribute("aria-checked") === "true");
  await s.unmount();
});

test("Widget: a click opens the card with everything; its buttons work", async () => {
  const f = fake();
  const { AutoWidget } = await load("src/components/auto/AutoWidget.tsx");
  const s = await render(h(AutoWidget), f.answers);
  await settleUntil(() => !!sw(s) && !sw(s).disabled);
  await s.click(pill(s));
  assert.equal(pill(s).getAttribute("aria-expanded"), "true");
  const t = s.text();
  for (const want of ["Working", "Faster wake word", "Since 10 min ago", "Next: Tests", "Weekly usage", "61%", "Mic reconnects after sleep", "Installed 5.12.2", "Daily backup", "1 waiting for your OK", "2026-12-28_0300_5.12.1_pre-install"]) assert.ok(t.includes(want), `shows ${want}`);
  assert.equal(f.state.fits.at(-1)[0], 300, "the window grows to the card");
  await s.click("Open Inbox");
  await s.click("Open Autonomy page");
  assert.deepEqual(f.state.pages, ["inbox", "autonomy"]);
  await s.click("Back up now");
  assert.deepEqual(f.state.runs, ["backup"]);
  assert.ok(s.text().includes("Backing up"));
  await s.click("Hide widget");
  assert.deepEqual(f.state.shown, [false]);
  await s.click(pill(s));
  assert.equal(pill(s).getAttribute("aria-expanded"), "false", "a second click closes it");
  assert.deepEqual(f.state.fits.at(-1), [180, 40]);
  await s.unmount();
});

test("Widget: hover opens after ~400 ms; leaving closes a hover-opened card", async () => {
  const f = fake();
  const { AutoWidget } = await load("src/components/auto/AutoWidget.tsx");
  const s = await render(h(AutoWidget), f.answers);
  await settleUntil(() => !!sw(s));
  const fire = async (el, type) => React.act(async () => { el.dispatchEvent(new window.MouseEvent(type, { bubbles: true })); });
  // React listens for mouseover/mouseout to make enter/leave.
  await fire(s.host.querySelector(".aw-pill"), "mouseover");
  await settle(30); // settle(ms) waits 3 x ms
  assert.equal(pill(s).getAttribute("aria-expanded"), "false", "not yet");
  await settle(130);
  assert.equal(pill(s).getAttribute("aria-expanded"), "true", "open after the hover delay");
  await React.act(async () => { s.host.querySelector(".aw").dispatchEvent(new window.MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })); });
  await settle(250);
  assert.equal(pill(s).getAttribute("aria-expanded"), "false", "closed after leaving");
  await s.unmount();
});

test("Widget: turning off mid-install asks first", async () => {
  const f = fake({ approvals: 0, status: { state: "installing", task: "Install 5.12.2" } });
  const { AutoWidget } = await load("src/components/auto/AutoWidget.tsx");
  const s = await render(h(AutoWidget), f.answers);
  await settleUntil(() => !!sw(s) && !sw(s).disabled);
  assert.ok(dot(s).classList.contains("wait"), "amber while the pipeline runs");
  await s.click(sw(s));
  assert.equal(s.sent("auto_stop").length, 0, "nothing stops before the confirm");
  assert.ok(s.text().includes("An install is in progress (Installing). Stop anyway?"));
  await s.click("Cancel");
  assert.ok(!s.text().includes("Stop anyway?"));
  await s.click(sw(s));
  await s.click("Stop anyway");
  assert.equal(s.sent("auto_stop").length, 1);
  await settleUntil(() => sw(s).getAttribute("aria-checked") === "false");
  await s.unmount();
});

test("Widget: handoff, golden baseline and problems read right", async () => {
  const hand = fake({ stopped: true, stop: { reason: "handoff", weeklyPct: 95 }, status: { state: "handoff" } });
  const { AutoWidget } = await load("src/components/auto/AutoWidget.tsx");
  let s = await render(h(AutoWidget), hand.answers);
  await settleUntil(() => !!sw(s) && !sw(s).disabled);
  assert.equal(sw(s).getAttribute("aria-checked"), "false");
  assert.ok(dot(s).classList.contains("wait"));
  assert.match(pill(s).title, /Paused at 95% weekly usage: switch accounts/);
  await s.unmount();

  const base = fake({ waitBaseline: true, approvals: 0, status: { state: "idle" } });
  s = await render(h(AutoWidget), base.answers);
  await settleUntil(() => !!sw(s) && !sw(s).disabled);
  await s.click(pill(s));
  assert.ok(s.text().includes("Waiting for golden baseline"));
  assert.ok(s.text().includes("Nothing waiting for your OK"));
  assert.ok(!s.buttons().some((b) => b.textContent === "Open Inbox"));
  await s.unmount();

  const bad = fake({ status: { state: "failed", task: "Live check failed" } });
  s = await render(h(AutoWidget), bad.answers);
  await settleUntil(() => !!sw(s) && !sw(s).disabled);
  assert.ok(dot(s).classList.contains("bad"), "red for a problem");
  await s.unmount();
});

test("Autonomy page: the Floating widget switch shows and hides the widget", async () => {
  const f = fake({ widgetSetting: "0" });
  const { WidgetSwitch } = await load("src/components/auto/WidgetSwitch.tsx");
  const s = await render(h(WidgetSwitch), f.answers);
  await settleUntil(() => !!sw(s) && !sw(s).disabled);
  assert.equal(sw(s).getAttribute("aria-checked"), "false", "follows the stored setting");
  await s.click(sw(s));
  assert.deepEqual(f.state.shown, [true]);
  assert.equal(sw(s).getAttribute("aria-checked"), "true");
  await s.click(sw(s));
  assert.deepEqual(f.state.shown, [true, false]);
  await s.unmount();
  const d = await render(h(WidgetSwitch), fake().answers);
  await settleUntil(() => !!sw(d) && !sw(d).disabled);
  assert.equal(sw(d).getAttribute("aria-checked"), "true", "on by default");
  await d.unmount();
});
