// HUD panels on the screen (owner, 2026-12-28): two even columns, a × on every panel, drag a title bar to move it
// (remembered), and "tidy the panels" puts it back. Run: node --test tests/ui/hudPanelsScreen.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

after(close);

test("even columns, × everywhere, drag remembered, tidy resets", async () => {
  const { HudPanels } = await load("src/companion/HudPanels.tsx");
  const { HudStore, cleanPanel } = await load("src/lib/argus/talk/hud.ts");
  const { PINS_KEY } = await load("src/lib/argus/talk/hudLayout.ts");
  localStorage.removeItem(PINS_KEY);
  const hud = new HudStore();
  const talk = { hud, pinsV: 0, hidePanel: (id) => hud.hide(id), holdPanel: () => {}, setWantH: () => {} };
  const rt = { hd: { talk }, cursor: null, area: { left: 0, top: 0 } };
  for (const id of ["a", "b", "c", "d"]) hud.show(cleanPanel({ id, title: `Panel ${id}`, lines: ["x"] }), Date.now());
  const s = await render(React.createElement(HudPanels, { rt, w: 1100, h: 800, stage: 520, size: 400 }), {});
  await settleUntil(() => s.host.querySelectorAll(".hud-panel").length === 4);
  const sides = [...s.host.querySelectorAll(".hud-panel")].map((e) => e.getAttribute("data-side"));
  assert.equal(sides.filter((x) => x === "left").length, 2);
  assert.equal(sides.filter((x) => x === "right").length, 2);
  assert.equal(s.host.querySelectorAll(".hud-x").length, 4, "every panel can be closed");
  const head = s.host.querySelector('[aria-label="Panel a"] .hud-head');
  const P = window.PointerEvent ?? window.MouseEvent;
  await React.act(async () => {
    head.dispatchEvent(new P("pointerdown", { bubbles: true, clientX: 100, clientY: 100 }));
    head.dispatchEvent(new P("pointermove", { bubbles: true, clientX: 160, clientY: 40 }));
    head.dispatchEvent(new P("pointerup", { bubbles: true, clientX: 160, clientY: 40 }));
  });
  await settle();
  const pins = JSON.parse(localStorage.getItem(PINS_KEY) ?? "{}");
  assert.ok(pins["0,0|a"], JSON.stringify(pins));
  assert.equal(s.host.querySelector('[aria-label="Panel a"]').getAttribute("data-side"), "pin");
  localStorage.removeItem(PINS_KEY);
  talk.pinsV = 1;
  hud.show(cleanPanel({ id: "e", title: "Panel e", lines: ["y"] }), Date.now());
  await settleUntil(() => s.host.querySelector('[aria-label="Panel a"]')?.getAttribute("data-side") !== "pin");
  assert.notEqual(s.host.querySelector('[aria-label="Panel a"]').getAttribute("data-side"), "pin", "tidy: back in a column");
});
