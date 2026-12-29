// Camera Part 6 on the real screen (no webcam): the Gestures tab says air drawings work everywhere and how to draw
// one, and each air-drawn shape has a sensitivity (how clearly it must be drawn). Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

const saved = (store) => JSON.parse(store["camera.gestures"] ?? '{"items":{}}').items;
const rowOf = (s, label) => s.host.querySelector(`.cam-g[aria-label="${label}"]`);
const btnIn = (el, label) => [...el.querySelectorAll("button")].find((b) => b.textContent.trim() === label);

test("Gestures tab: air drawings work everywhere, with a sensitivity each", async () => {
  const store = { "camera.signCmds": "few" };
  const { CameraPage } = await load("src/pages/CameraPage.tsx");
  const s = await render(h(CameraPage), { settings_get_all: () => ({ ...store }), settings_set: ({ key, value }) => void (store[key] = value), camera_models: [], camera_folder: { path: "" }, camera_files: [] });
  await settleUntil(() => /can't use a camera|didn't open/.test(s.text()));
  await s.click("Gestures");
  await settleUntil(() => /What your hands do/.test(s.text()));
  const t = s.text();
  assert.match(t, /Air drawings work everywhere: hold the pen sign still for a moment/);
  assert.doesNotMatch(t, /only in the (air-drawing )?game/i);
  assert.match(t, /Air-drawn arrow: next \(next step in a tour\)/);
  assert.match(t, /Air-drawn X: no when Omnex asks; otherwise cancel/);

  // The X's sensitivity: how clearly you must draw it.
  await React.act(async () => btnIn(rowOf(s, "Air-drawn X"), "Edit").click());
  await settle();
  assert.match(rowOf(s, "Air-drawn X").textContent, /How clearly you must draw the shape/);
  assert.doesNotMatch(rowOf(s, "Air-drawn X").textContent, /Sensitivity: fixed/);
  await React.act(async () => btnIn(rowOf(s, "Air-drawn X"), "Careful").click());
  await settleUntil(() => saved(store)["draw:x"]?.sens === "careful");
  await s.unmount();
  await settle(250);
});
