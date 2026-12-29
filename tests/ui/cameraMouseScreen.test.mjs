// Camera page on the real screen (no webcam, no real cursor): the Hands-free mouse panel in the Gestures tab, its
// settings sub-tab, and More than one person in Privacy & cloud (the four modes, face recognition set up only on
// purpose, honest privacy text). Run: node --test tests/ui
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

test("Hands-free mouse and More than one person on the Camera page", async () => {
  const store = {};
  window.confirm = async () => true;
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

  // Gestures tab: the panel says how it works and that it never turns on by itself.
  await s.click("Gestures");
  await settleUntil(() => /Hands-free mouse/.test(s.text()));
  assert.match(s.text(), /It never turns on by itself: Hold an open palm up for 2 seconds, say “mouse mode on”, or press a button here/);
  assert.match(s.text(), /Pinch \(thumb \+ index\) and let go to click/);
  await settleUntil(() => /isn't supported on this OS yet/.test(s.text()));
  assert.equal(s.button("Finger mouse on").disabled, true, "can't start where the cursor can't be moved");
  assert.equal(s.button("Head mouse on").disabled, true);
  // "Mouse mode on / off" is an action any gesture can get.
  const peace = s.host.querySelector('.cam-g[aria-label="Peace / V"]');
  await React.act(async () => [...peace.querySelectorAll("button")].find((b) => b.textContent.trim() === "Edit").click());
  await settle();
  assert.ok([...peace.querySelectorAll("option")].some((o) => o.value === "mouseMode" && /Mouse mode on \/ off/.test(o.textContent)));

  // Settings → Hands-free mouse.
  await s.click("Mouse settings and calibration");
  await settleUntil(() => /Calibrate the corners/.test(s.text()));
  assert.match(s.text(), /Finger mouse ?Not calibrated: using a sensible default/);
  await s.click("Head mouse");
  await settleUntil(() => store["camera.mouse.mode"] === "head");
  await choose(s.host.querySelector('select[aria-label="Head mouse click"]'), "mouth");
  await settleUntil(() => store["camera.mouse.click"] === "mouth");
  assert.match(s.text(), /Talking can click too/);
  await choose(s.host.querySelector('select[aria-label="Gesture that turns mouse mode on and off"]'), "none");
  await settleUntil(() => store["camera.mouse.activate"] === "none");

  // Settings → Privacy & cloud → More than one person.
  await s.click("Privacy & cloud");
  await settleUntil(() => /More than one person/.test(s.text()));
  const radio = (label) => s.host.querySelector(`input[aria-label="${label}"]`);
  assert.equal(radio("Only me (main user lock)").checked, true, "main user lock is the default");
  assert.match(s.text(), /No face recognition unless you set it up/);
  assert.match(s.text(), /Face recognition \(off unless you set it up\)/);
  await React.act(async () => radio("Guest mode").click());
  await settleUntil(() => store["camera.people.mode"] === "guest");
  await React.act(async () => radio("People I set up (face recognition)").click());
  await settle();
  assert.match(s.text(), /Set up face recognition first/);
  assert.equal(store["camera.people.mode"], "guest", "can't pick it before it's set up");
  assert.equal(s.buttons().some((b) => b.textContent === "Delete all face data"), false, "nothing to delete yet");
  // The setup explains what is kept before anything happens.
  await s.click("Set up face recognition");
  await settleUntil(() => /Only numbers that describe each picture are kept, never the pictures/.test(s.text()));
  assert.match(s.text(), /never synced, never sent anywhere/);
  await s.click("Next");
  assert.ok(s.host.querySelector('input[aria-label="Name"]'));
  await s.click("Cancel");
  await settleUntil(() => !/Only numbers that describe each picture/.test(s.text()));
  await s.unmount();
  await settle(250);
});
