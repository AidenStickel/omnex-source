// Camera page on the real screen (no webcam, no real cursor): Settings → Hands-free mouse → Snap to buttons (loaded
// on its own): the switch, pull strength, radius, stickiness, full-screen skip and the never-snap list save their
// keys. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

test("Snap to buttons settings on the Camera page", async () => {
  const store = {};
  const { CameraPage } = await load("src/pages/CameraPage.tsx");
  const s = await render(h(CameraPage), {
    settings_get_all: () => ({ ...store }),
    settings_set: ({ key, value }) => void (store[key] = value),
    camera_models: [],
    camera_folder: { path: "" },
    camera_files: [],
    mouse_info: { supported: true, message: "", desk: null, screens: [] },
    mouse_snap: { supported: true, on: true, running: false, locked: false, skipped: false, controls: 0, reads: 0, readMs: 0 },
  });
  await settleUntil(() => /can't use a camera|didn't open/.test(s.text()));
  await s.click("Gestures");
  await settleUntil(() => /Hands-free mouse/.test(s.text()));
  await s.click("Mouse settings and calibration");
  await settleUntil(() => /Snap to buttons/.test(s.text()) && /Pull strength/.test(s.text()));
  assert.match(s.text(), /settles onto it\. A pinch then clicks the middle of that control/);
  assert.match(s.text(), /Most of the way to the middle of the control/, "medium by default");
  assert.match(s.text(), /40 px from the cursor to the edge of a control/);

  await s.click("Strong");
  await settleUntil(() => store["camera.mouse.snapPull"] === "strong");
  assert.match(s.text(), /Right onto the middle of the control/);
  await s.click("High");
  await settleUntil(() => store["camera.mouse.snapStick"] === "high");

  const radius = s.host.querySelector('input[aria-label="Snap radius in pixels"]');
  await React.act(async () => {
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    set.call(radius, "60");
    radius.dispatchEvent(new window.Event("input", { bubbles: true }));
    radius.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await settleUntil(() => store["camera.mouse.snapRadius"] === "60");

  const apps = s.host.querySelector('input[aria-label="Programs that never snap"]');
  await React.act(async () => {
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    set.call(apps, "game.exe, Steam");
    apps.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await settle();
  assert.match(s.text(), /2 programs: game, steam/);
  await React.act(async () => apps.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true })));
  await settleUntil(() => store["camera.mouse.snapApps"] === "game.exe, Steam");

  const full = s.host.querySelector('input[aria-label="Skip full-screen apps"]');
  await React.act(async () => full.click());
  await settleUntil(() => store["camera.mouse.snapSkipFull"] === "0");

  const on = s.host.querySelector('input[aria-label="Snap to buttons"]');
  await React.act(async () => on.click());
  await settleUntil(() => store["camera.mouse.snap"] === "0");
  await settleUntil(() => !/Pull strength/.test(s.text()));
  await s.unmount();
  await settle(250);
});
