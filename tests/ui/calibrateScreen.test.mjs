// Calibration window (components/calibrate/CalibrateDialog.tsx) drawn in a fake page with a fake tool: start,
// a step's "Nice!", Stop applies at once and saves the place, the summary, "Continue (step 2 of 2)", finishing,
// and the start screen's "last calibrated" after a reopen. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

function fakeTool(calls) {
  const Body = (p) =>
    h("div", null,
      p.ready ? h("button", { onClick: () => p.onSample({ n: 1 }, true) }, "Measure") : h("span", null, "waiting"),
      h("button", { onClick: () => p.onNext() }, "Done"),
      h("span", null, ` samples:${p.samples.length}`));
  return {
    tool: {
      id: "fake",
      title: "Fake",
      sections: [
        { id: "a", title: "Section A", blurb: "first", icon: "A", apply: (inp) => (calls.push(inp.section), { improvements: [{ section: "a", label: "hits", before: 50, after: 75, unit: "%", kept: true }], metric: 75 }) },
        { id: "b", title: "Section B", blurb: "second", icon: "B", apply: (inp) => (calls.push(inp.section), { improvements: [] }) },
      ],
      steps: [
        { id: "a1", section: "a", title: "Do A", kind: "x", level: 1 },
        { id: "a2", section: "a", title: "Do A again", kind: "x", level: 3 },
        { id: "b1", section: "b", title: "Do B", kind: "x", level: 1 },
      ],
    },
    Body,
  };
}

test("start, Nice!, Stop applies and saves the place, Continue, finish with the reveal; reopen shows last calibrated", async () => {
  const saved = {};
  const calls = [];
  const spoken = [];
  const { default: CalibrateDialog } = await load("src/components/calibrate/CalibrateDialog.tsx");
  const answers = { settings_get_all: () => ({ ...saved }), settings_set: ({ key, value }) => void (saved[key] = value) };
  let closed = 0;
  const el = () => h(CalibrateDialog, { tool: "fake", onClose: () => closed++, load: async () => fakeTool(calls), speak: async (t) => void spoken.push(t) });
  const s = await render(el(), answers);
  await settleUntil(() => /Section A/.test(s.text()));
  let t = s.text();
  assert.match(t, /Section A.*first.*Last calibrated: never/);
  assert.match(t, /Today's pick/);
  await s.click("Start (about 1 minute)");
  await settleUntil(() => s.buttons().some((b) => b.textContent === "Measure"));
  t = s.text();
  assert.match(t, /Step 1 of 2/, "quick: two steps");
  assert.match(t, /Do A/);
  assert.ok(spoken.includes("Do A"), "CRT Bot says the instruction");
  await s.click("Measure");
  assert.match(s.text(), /Nice!/);
  assert.match(s.text(), /samples:1/);
  await s.click("Done");
  assert.match(s.text(), /Step 2 of 2/);
  await s.click("Stop");
  await settleUntil(() => /Stopped/.test(s.text()));
  t = s.text();
  assert.match(t, /Stopped\. What you did so far is applied\./);
  assert.match(t, /hits: 50% → 75%/);
  assert.match(t, /Section A: 100/);
  assert.deepEqual(calls, ["a"], "only the section with samples applies");
  const p = JSON.parse(saved["device.calibrate.fake"]);
  assert.equal(p.run.at, 1, "the place is saved");
  assert.equal(p.sections.a.runs, 1);
  await s.click("Continue (step 2 of 2)");
  await settleUntil(() => s.buttons().some((b) => b.textContent === "Measure"));
  await s.click("Measure");
  await s.click("Done");
  await settleUntil(() => /All done/.test(s.text()));
  assert.match(s.text(), /All done! Everything is applied\./);
  assert.deepEqual(calls, ["a", "b"]);
  assert.equal(JSON.parse(saved["device.calibrate.fake"]).run, null);
  await s.click("Done");
  assert.equal(closed, 1);
  await s.unmount();

  const again = await render(el(), answers);
  await settleUntil(() => /Section A/.test(again.text()));
  assert.match(again.text(), /Last calibrated: just now · score 100/);
  assert.ok(!again.text().includes("Continue (step"), "nothing to continue after finishing");
  await again.click("Run alone");
  await settleUntil(() => /Step 1 of/.test(again.text()));
  assert.match(again.text(), /Section A · Step 1 of 1/, "Run alone runs just that section");
  await again.click("Stop");
  await settle(10);
  await again.unmount();
});

test("profiles: add a person from the start screen; their progress is kept apart", async () => {
  const saved = {};
  const { default: CalibrateDialog } = await load("src/components/calibrate/CalibrateDialog.tsx");
  const s = await render(h(CalibrateDialog, { tool: "fake", onClose: () => {}, load: async () => fakeTool([]), speak: async () => {} }), {
    settings_get_all: () => ({ ...saved }),
    settings_set: ({ key, value }) => void (saved[key] = value),
  });
  await settleUntil(() => /Section A/.test(s.text()));
  const input = s.host.querySelector('input[aria-label="New person\'s name"]');
  await React.act(async () => {
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    set.call(input, "Sam");
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await s.click("Add");
  await settleUntil(() => !!saved["device.profiles"]);
  assert.equal(JSON.parse(saved["device.profiles"]).active, "sam");
  await settleUntil(() => s.host.querySelector('select[aria-label="Who\'s calibrating"]')?.value === "sam");
  await s.click("Start (about 1 minute)");
  await settleUntil(() => s.buttons().some((b) => b.textContent === "Measure"));
  await s.click("Measure");
  await s.click("Stop");
  await settleUntil(() => /Stopped/.test(s.text()));
  assert.ok(saved["device.calibrate.fake@sam"], "Sam's progress has its own key");
  assert.equal(saved["device.calibrate.fake"], undefined);
  await s.unmount();
});

test("calibration limits fix 13: a section that applies first (the blind test) gets the earlier sections applied before it starts", async () => {
  const saved = {};
  const calls = [];
  const { default: CalibrateDialog } = await load("src/components/calibrate/CalibrateDialog.tsx");
  const tool = () => {
    const t = fakeTool(calls);
    t.tool.sections[1] = { ...t.tool.sections[1], applyBefore: true };
    return t;
  };
  const s = await render(h(CalibrateDialog, { tool: "fake", onClose: () => {}, load: async () => tool(), speak: async () => {} }), {
    settings_get_all: () => ({ ...saved }),
    settings_set: ({ key, value }) => void (saved[key] = value),
  });
  await settleUntil(() => /Section A/.test(s.text()));
  await s.click("Start (about 1 minute)");
  await settleUntil(() => s.buttons().some((b) => b.textContent === "Measure"));
  await s.click("Measure");
  await s.click("Done");
  await settleUntil(() => /Step 2 of 2/.test(s.text()) && s.buttons().some((b) => b.textContent === "Measure"));
  assert.deepEqual(calls, ["a"], "section A applied before section B's step started");
  await s.click("Measure");
  await s.click("Done");
  await settleUntil(() => /All done/.test(s.text()));
  assert.deepEqual(calls, ["a", "b"], "nothing applied twice");
  assert.match(s.text(), /hits: 50% → 75%/, "the summary still shows what applied first");
  const p = JSON.parse(saved["device.calibrate.fake"]);
  assert.equal(p.history.length, 1, "one summary for the run");
  assert.equal(p.sections.a.runs, 1);
  await s.unmount();
});
