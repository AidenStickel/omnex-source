// Gestures hub on the real screen (no webcam): the Camera home shows the big Gestures section grouped by activity,
// ticks a second action, turns a gesture off, switches profile, asks for the camera before practice, opens the full
// manager; the quick menu edits the same settings. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

const saved = (store) => JSON.parse(store["camera.gestures"] ?? '{"items":{}}').items;
const rowOf = (s, label) => s.host.querySelector(`.hub-row[aria-label="${label}"]`);
const box = (el, label) => el.querySelector(`input[aria-label="${label}"]`);
async function choose(el, value) {
  await React.act(async () => {
    el.value = value;
    el.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await settle();
}
const answers = (store) => ({ settings_get_all: () => ({ ...store }), settings_set: ({ key, value }) => void (store[key] = value), camera_models: [], camera_folder: { path: "" }, camera_files: [] });

test("Camera home: the Gestures hub guide, multi-action ticks, on/off, profiles, practice and the manager", async () => {
  const store = { "camera.signCmds": "few" };
  window.confirm = async () => true;
  const { CameraPage } = await load("src/pages/CameraPage.tsx");
  const s = await render(h(CameraPage), answers(store));
  await settleUntil(() => /What can I do\?/.test(s.text()), 8000);
  const t = s.text();
  assert.match(t, /What can I do\?/);
  // Pill Tabs: the groups are chips; Music is open.
  for (const g of ["Music", "Windows & PC", "Companion & Argus", "Lessons & quizzes", "Games", "Mouse"]) assert.ok(s.host.querySelector(`button.hub-grp[aria-label="${g}"]`), g);
  assert.ok(s.host.querySelector('.hub-group[aria-label="Music"]'), "Music's gestures show");
  assert.equal(s.host.querySelectorAll(".hub-group").length, 1, "one group at a time");
  // Music is open: the open palm is there with what it does; how to do it is its hover text (and in Edit).
  const palm = rowOf(s, "Open palm");
  assert.ok(palm, "Open palm is in Music");
  assert.match(palm.title, /Hold your open palm up/);
  assert.match(palm.textContent, /Pause or play music/);
  // Edit: tick a second action for thumbs up.
  const thumbs = rowOf(s, "Thumbs up");
  await React.act(async () => [...thumbs.querySelectorAll("button")].find((b) => b.textContent === "Edit").click());
  await settle();
  await React.act(async () => box(rowOf(s, "Thumbs up"), "Thumbs up: Yes").click());
  await settleUntil(() => saved(store).thumbsUp?.acts?.length === 2);
  assert.deepEqual(saved(store).thumbsUp.acts.map((x) => [x.a, x.on]), [["", true], ["yes", true]]);
  // Turn the open palm off from the guide.
  await React.act(async () => box(rowOf(s, "Open palm"), "Open palm: on").click());
  await settleUntil(() => saved(store).stop?.on === false);
  // Mouse group: finger and head mouse.
  await s.click(s.host.querySelector('button.hub-grp[aria-label="Mouse"]'));
  assert.ok(rowOf(s, "Finger mouse") && rowOf(s, "Head mouse"));
  // Profiles: switch to Presenting; My gestures is kept.
  await s.click([...s.host.querySelectorAll('[aria-label="Gesture profile"] button')].find((b) => b.textContent === "Presenting"));
  await settleUntil(() => saved(store).swipeRight?.action === "slideNext");
  const prof = JSON.parse(store["camera.gestureProfiles"]);
  assert.equal(prof.active, "presenting");
  assert.equal(prof.sets.normal.items.stop.on, false, "My gestures kept the change");
  // Practice needs the camera (none in the test page).
  await s.click("Practice");
  assert.match(s.text(), /Practice needs the camera/);
  // Into the full manager.
  await s.click("Full manager");
  await settleUntil(() => /What your hands do/.test(s.text()));
  assert.match(s.text(), /Active \(/);
  await settle(300);
  await s.unmount();
  await settle(100);
});

test("quick menu: profile picker and action ticks on the same settings", async () => {
  const store = { "camera.signCmds": "few" };
  const { QuickMenu } = await load("src/components/camera/hub/QuickMenu.tsx");
  let closed = 0;
  const s = await render(h(QuickMenu, { onClose: () => closed++ }), answers(store));
  await settleUntil(() => !!s.host.querySelector('.hub-qrow[aria-label="Thumbs up"]'));
  assert.ok(s.host.querySelector('[role=dialog][aria-label="Gesture quick menu"]'));
  await React.act(async () => box(s.host.querySelector('.hub-qrow[aria-label="Thumbs up"]'), "Thumbs up: Next lesson step").click());
  await settleUntil(() => saved(store).thumbsUp?.acts?.some((x) => x.a === "lessonNext" && x.on));
  await choose(s.host.querySelector('select[aria-label="Gesture profile"]'), "music");
  await settleUntil(() => saved(store).stop?.action === "pauseMedia");
  await React.act(async () => window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" })));
  assert.equal(closed, 1, "Esc closes it");
  await settle(300);
  await s.unmount();
  await settle(100);
});
