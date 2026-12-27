// Gesture doctor on the real screen (no webcam): the Camera home's Gestures hub has a Gesture doctor tab with the
// live view and practice (asking for the camera), the examples table per gesture with real misses, the near misses
// to answer, and its settings saved per person. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

const answers = (store) => ({ settings_get_all: () => ({ ...store }), settings_set: ({ key, value }) => void (store[key] = value), camera_models: [], camera_files: [], camera_folder: { path: "" } });
const H = Array.from({ length: 21 }, (_, i) => ({ x: 0.4 + i * 0.005, y: 0.5 - i * 0.004 }));

test("Camera home: the Gesture doctor tab shows examples, misses, near misses and its settings", async () => {
  const { encodeClip } = await load("src/lib/camera/doctor/clip.ts");
  const c = encodeClip({ aspect: 16 / 9, frames: Array.from({ length: 6 }, (_, i) => ({ t: i * 70, h: H })) });
  localStorage.setItem("omnex.camera.doctor.v1", JSON.stringify({ ex: [{ l: "swipeLeft", t: 1, s: "miss", c }, { l: "swipeLeft", t: 2, s: "practice", c }], near: [{ l: "pointRight", t: 3, s: "near", c, why: "angle", prog: 0.8 }], vers: [], live: 0 }));
  localStorage.setItem("omnex.camera.gestureStats", JSON.stringify({ swipeLeft: { ok: 1, undo: 0, pOk: 0, pMiss: 0, miss: 3, near: 2, at: 1 } }));
  const store = {};
  const { CameraPage } = await load("src/pages/CameraPage.tsx");
  const s = await render(h(CameraPage), answers(store));
  await settleUntil(() => /Gestures: what you can do/.test(s.text()), 8000);
  await s.click("Gesture doctor");
  await settleUntil(() => /Your examples/.test(s.text()), 8000);
  const t = s.text();
  assert.match(t, /The live view needs the camera/);
  assert.match(t, /The practice needs the camera/);
  assert.match(t, /The built-in rules only/);
  // The table: swipe left has 2 examples, 3 misses you reported and 2 near misses.
  const row = [...s.host.querySelectorAll(".doc-table tr")].find((r) => r.textContent.startsWith("Swipe left"));
  assert.ok(row, "a row per gesture");
  assert.deepEqual([...row.querySelectorAll("td")].slice(1, 4).map((td) => td.textContent), ["2", "3", "2"]);
  assert.equal(s.host.querySelectorAll(".doc-table tbody tr").length, 9, "8 gestures and no gesture");
  // The near miss: yes makes it an example.
  assert.match(t, /Near misses: were these gestures/);
  assert.match(t, /Point right at .*80% of the way\. Not sideways enough/);
  await s.click("Yes, learn it");
  await settleUntil(() => !/Near misses: were these/.test(s.text()));
  const saved = JSON.parse(localStorage.getItem("omnex.camera.doctor.v1"));
  assert.equal(saved.near.length, 0);
  assert.ok(saved.ex.some((e) => e.l === "pointRight" && e.s === "near"));
  // Settings: near misses off is saved.
  const box = [...s.host.querySelectorAll("label")].find((l) => /Notice near misses/.test(l.textContent))?.querySelector("input");
  assert.ok(box?.checked);
  await React.act(async () => box.click());
  await settle();
  assert.equal(JSON.parse(localStorage.getItem("omnex.camera.doctor.v1")).nearOn, false);
  // Train now with too few examples: kept the rules and says why.
  await s.click("Train now");
  await settleUntil(() => /Last training: Not enough examples yet/.test(s.text()));
});
