// The Camera page in a fake page (no webcam): it says plainly when the camera can't open, the tabs work, the
// per-feature settings save, the folder and models show, and recordings are listed. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

function answers(store) {
  return {
    settings_get_all: () => ({ ...store }),
    settings_set: ({ key, value }) => void (store[key] = value),
    camera_models: [
      { id: "face", name: "Face detector (BlazeFace short range)", purpose: "Sees that a person is there.", bytes: 229746, have: true, folder: "G:\\AI\\Omnex camera models" },
      { id: "hands", name: "Hand landmarker", purpose: "Gestures.", bytes: 7819105, have: false, folder: "G:\\AI\\Omnex camera models" },
    ],
    camera_folder: { path: "C:\\Users\\me\\Videos\\Omnex", picked: false },
    camera_files: [
      { name: "Omnex clip 2026-12-26 14-05-09.webm", path: "C:\\Users\\me\\Videos\\Omnex\\Omnex clip 2026-12-26 14-05-09.webm", kind: "clip", bytes: 12_400_000, modified: 2 },
      { name: "Omnex clip 2026-12-26 14-05-09.srt", path: "C:\\x.srt", kind: "captions", bytes: 900, modified: 3 },
      { name: "Omnex photo 2026-12-26 14-06-00.png", path: "C:\\y.png", kind: "photo", bytes: 830_000, modified: 4 },
    ],
  };
}

test("Camera page: no webcam here, tabs, settings save, models, folder and recordings", async () => {
  const store = {};
  const { CameraPage } = await load("src/pages/CameraPage.tsx");
  const s = await render(h(CameraPage), answers(store));
  await settleUntil(() => /can't use a camera|didn't open/.test(s.text()));
  const t = s.text();
  assert.match(t, /Camera/);
  assert.match(t, /Camera off/, "the light says the camera is off");
  assert.match(t, /This window can't use a camera/, "a plain reason when the camera can't open");
  // Part 6: fewer, clearer tabs with Gestures as its own.
  for (const tab of ["Live", "Gestures", "Face & body", "Games", "Scan & record", "Settings"]) assert.ok(s.button(tab), tab);
  assert.match(t, /What is this\?/, "Live shows Show & ask");

  // Settings: one category at a time on its own sub-tabs, starting at General.
  localStorage.removeItem("omnex.camera.settingsTab");
  await s.click("Settings");
  for (const sub of ["General", "Tracking", "Privacy & cloud", "Storage & models", "Companion reactions", "Coming later"]) assert.ok(s.button(sub), sub);
  assert.match(s.text(), /When the camera may be on/);
  assert.doesNotMatch(s.text(), /Phone as a camera/, "other categories wait for their sub-tab");
  const sel = s.host.querySelector('select[aria-label="Sees you (presence, mirroring): camera may be on"]');
  assert.equal(sel.value, "off", "presence is off by default");
  await React.act(async () => {
    sel.value = "always";
    sel.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await settleUntil(() => store["camera.when.presence"] === "always");
  assert.equal(store["camera.when.presence"], "always");
  await s.click("Privacy & cloud");
  assert.match(s.text(), /Local only/);
  const where = s.host.querySelector('select[aria-label="Show-and-ask: where"]');
  assert.equal(where.value, "local");
  await s.click("Storage & models");
  await settleUntil(() => /Hand landmarker/.test(s.text()));
  assert.match(s.text(), /7\.8 MB to download/);
  assert.match(s.text(), /Videos\\Omnex/);
  await s.click("Coming later");
  assert.match(s.text(), /Phone as a camera/);
  assert.equal(localStorage.getItem("omnex.camera.settingsTab"), "later", "the last sub-tab is remembered");
  await s.click("Companion reactions");
  assert.match(s.text(), /Greet me when I sit down/);

  // Old tab names (voice, links) still open the right place.
  await React.act(async () => void window.dispatchEvent(new window.CustomEvent("omnex:camera-tab", { detail: "scan" })));
  await settle();
  assert.ok(s.host.querySelector('[role=tab][aria-selected="true"]')?.textContent === "Scan & record");
  await React.act(async () => void window.dispatchEvent(new window.CustomEvent("omnex:camera-tab", { detail: "settings:privacy" })));
  await settle();
  assert.match(s.text(), /Pictures processed/);

  await s.click("Scan & record");
  await s.click("Record");
  await settleUntil(() => /Omnex photo/.test(s.text()));
  const r = s.text();
  assert.match(r, /Start recording/);
  assert.match(r, /\.srt beside the clip/);
  assert.match(r, /Omnex clip 2026-12-26 14-05-09\.webm \+ captions/, "a clip's captions are listed with it");
  assert.match(r, /12\.4 MB/);

  await s.click("Call");
  assert.match(s.text(), /Call CRT Bot/);
  assert.match(s.text(), /coming later/);
  await s.unmount();
  // Unmounting releases the camera through a lazy import; let it finish before the test ends (CI, ubuntu: "generated
  // asynchronous activity after the test ended … transport was disconnected").
  await settle(250);
});

test("Companion page: the Camera section saves camera settings", async () => {
  const store = { "companion.on": "1" };
  const { CameraSection } = await load("src/components/companion/CameraSection.tsx");
  const s = await render(h(CameraSection), answers(store));
  await settleUntil(() => /Sees you/.test(s.text()));
  assert.match(s.text(), /camera off/);
  await s.click("Whenever Omnex runs");
  await settleUntil(() => store["camera.when.presence"] === "always");
  assert.equal(store["camera.when.presence"], "always");
  assert.ok(s.button("Look at this"));
  assert.ok(s.button("Open the Camera page"));
  await s.unmount();
});
