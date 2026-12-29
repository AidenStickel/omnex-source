// Hands on update on the real Camera page (no webcam): the "Hands on: more gestures" panel's settings, adding a
// library move with an action, and the new gestures in the gesture manager's lists. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

async function choose(el, value) {
  await React.act(async () => {
    el.value = value;
    el.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await settle();
}

test("Hands on: more gestures on the Camera page", async () => {
  const store = {};
  window.localStorage.removeItem("omnex.camera.handMoves.v1");
  const { CameraPage } = await load("src/pages/CameraPage.tsx");
  const s = await render(h(CameraPage), {
    settings_get_all: () => ({ ...store }),
    settings_set: ({ key, value }) => void (store[key] = value),
    camera_models: [],
    camera_folder: { path: "" },
    camera_files: [],
    mouse_info: { supported: false, message: "", desk: null, screens: [] },
  });
  await settleUntil(() => /can't use a camera|didn't open/.test(s.text()));
  await s.click("Gestures");
  await settleUntil(() => /Hands on: more gestures/.test(s.text()));
  assert.match(s.text(), /dip your index finger quickly and back/);
  assert.match(s.text(), /the fist stops only off a window/);

  // A setting turns off and is stored.
  const box = (label) => s.host.querySelector(`input[aria-label="${label}"]`) ?? [...s.host.querySelectorAll("label")].find((l) => l.textContent.trim() === label)?.querySelector("input");
  await React.act(async () => box("Air tap clicks").click());
  await settleUntil(() => store["camera.handsPlus.airTap"] === "0");

  // A library move with an action: kept on this PC, its action with the other gestures.
  await settleUntil(() => !!s.host.querySelector('select[aria-label="Library move"]'));
  await choose(s.host.querySelector('select[aria-label="Library move"]'), "circleCw");
  await choose(s.host.querySelector('select[aria-label="Library move: runs"]'), "key:ctrl+c");
  await React.act(async () => [...s.host.querySelectorAll("button")].find((b) => b.textContent.trim() === "Add" && !b.disabled).click());
  await settleUntil(() => /Circle \(clockwise\)/.test(window.localStorage.getItem("omnex.camera.handMoves.v1") ?? ""));
  await settleUntil(() => /hands:move:circle-clockwise/.test(store["camera.gestures"] ?? ""));
  assert.match(store["camera.gestures"], /"action":"key:ctrl\+c"/);

  // The gesture manager lists the hands on gestures and the move.
  await settleUntil(() => /Move: Circle \(clockwise\)/.test(s.text()));
  assert.match(s.text(), /Second hand: three fingers/);
  assert.match(s.text(), /Open palm swipe right/);
  await s.unmount();
  await settle(250);
});
