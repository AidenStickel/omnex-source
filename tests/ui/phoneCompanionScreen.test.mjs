// CRT Bot on the phone, on the real screens (no phone, no webcam): Camera → Camera source (this PC / Phone camera)
// and the Companion page's Phone card (where he is, the three phone switches). Run: node --test tests/ui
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

test("Camera page: the phone can be the camera source", async () => {
  const store = {};
  const { CameraPage } = await load("src/pages/CameraPage.tsx");
  const s = await render(h(CameraPage), {
    settings_get_all: () => ({ ...store }),
    settings_set: ({ key, value }) => void (store[key] = value),
    camera_models: [],
    camera_folder: { path: "" },
    camera_files: [],
    mouse_info: { supported: false, message: "", desk: null, screens: [] },
    phone_cam_info: { want: false, connected: false, fps: 0, lastAt: 0, seq: 0, device: "", since: 0 },
  });
  await settleUntil(() => !!s.host.querySelector('select[aria-label="Camera source"]'));
  const src = s.host.querySelector('select[aria-label="Camera source"]');
  assert.equal(src.value, "pc", "this PC's camera by default");
  assert.ok(s.host.querySelector('select[aria-label="Camera"]'), "the webcam picker shows for this PC");
  await choose(src, "phone");
  await settleUntil(() => store["device.camera.source"] === "phone");
  await settleUntil(() => /open Omnex on your phone: CRT Bot → Use this phone as your PC's camera/.test(s.text()));
  assert.equal(s.host.querySelector('select[aria-label="Camera"]'), null, "no webcam picker while the phone is the source");
});

test("Companion page: the Phone card shows where he is and the phone switches", async () => {
  const store = { "companion.on": "1" };
  const { CompanionPage } = await load("src/pages/CompanionPage.tsx");
  const s = await render(h(CompanionPage), {
    settings_get_all: () => ({ ...store }),
    settings_set: ({ key, value }) => void (store[key] = value),
    companion_show: null,
    companion_phone_status: { on: true, where: "phone", doing: "With you on your phone", lastPoke: { at: Date.now() - 120000, op: "poke" } },
  });
  await settleUntil(() => /On your phone · With you on your phone · poked from the phone 2 min ago/.test(s.text()));
  const card = s.host.querySelector('section[aria-label="Phone"]');
  assert.ok(card, "the Phone card");
  const pokes = card.querySelector('button[aria-label="Pokes from the phone"]');
  assert.equal(pokes.getAttribute("aria-checked"), "true");
  await s.click(pokes);
  await settleUntil(() => store["companion.phonePokes"] === "0");
  await s.click(card.querySelector('button[aria-label="Goes over to my phone"]'));
  await settleUntil(() => store["companion.phoneHandoff"] === "0");
  await s.click(s.host.querySelector('button[aria-label="All Phone settings"]'));
  await settleUntil(() => /walks off this screen and shows up on the phone/.test(s.text()));
  assert.match(s.text(), /only to your own paired phone/);
});
