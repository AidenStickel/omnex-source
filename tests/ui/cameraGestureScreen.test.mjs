// Camera Part 6 on the real screen (no webcam): the Gestures tab says what your hands do, searches, moves a gesture
// between Active and Disabled, changes its action and sensitivity, deletes and restores a built-in, and asks for the
// camera before Try-it. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

async function type(el, text) {
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, text);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await settle();
}
async function choose(el, value) {
  await React.act(async () => {
    el.value = value;
    el.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await settle();
}
const saved = (store) => JSON.parse(store["camera.gestures"] ?? '{"items":{}}').items;
const rowOf = (s, label) => s.host.querySelector(`.cam-g[aria-label="${label}"]`);
const btnIn = (el, label) => [...el.querySelectorAll("button")].find((b) => b.textContent.trim() === label);
const listOf = (s, name) => s.host.querySelector(`[role=list][aria-label="${name}"]`);

test("Gestures tab: what your hands do, search, Active / Disabled, action, sensitivity, delete and restore", async () => {
  const store = { "camera.signCmds": "few" };
  window.confirm = async () => true;
  const { CameraPage } = await load("src/pages/CameraPage.tsx");
  const s = await render(h(CameraPage), { settings_get_all: () => ({ ...store }), settings_set: ({ key, value }) => void (store[key] = value), camera_models: [], camera_folder: { path: "" }, camera_files: [] });
  await settleUntil(() => /can't use a camera|didn't open/.test(s.text()));
  await s.click("Gestures");
  await settleUntil(() => /What your hands do/.test(s.text()));
  const t = s.text();
  assert.match(t, /Open palm: pause or play music; stops Omnex talking/);
  assert.match(t, /Swipe right: next song/);
  assert.match(t, /Point right: next song \(next step in a tour\); with Argus out and no music, moves Argus one monitor right/);
  assert.match(t, /Try-it needs the camera/, "Try-it asks for the camera first");
  assert.ok(s.button("Turn camera on"));
  assert.ok(s.button("✨ Teach a new gesture"));
  assert.ok(rowOf(s, "Open palm"), "built-ins are listed");
  assert.ok(rowOf(s, "OK sign") && rowOf(s, "3 fingers") && rowOf(s, "Air-drawn X"), "signs, moves and finger counts too");
  assert.match(s.text(), /Disabled \(0\)/);

  // Search by what it does.
  const search = s.host.querySelector('input[aria-label="Search gestures"]');
  await type(search, "pause");
  assert.ok(rowOf(s, "Open palm"));
  assert.equal(rowOf(s, "Wave"), null, "other gestures are filtered out");
  await type(search, "");

  // Move to Disabled with the button; the summary follows.
  await React.act(async () => btnIn(rowOf(s, "Open palm"), "Disable").click());
  await settleUntil(() => saved(store).stop?.on === false);
  assert.ok(listOf(s, "Disabled").contains(rowOf(s, "Open palm")), "it moved to Disabled");
  assert.doesNotMatch(s.text(), /Open palm: pause/);
  await React.act(async () => btnIn(rowOf(s, "Open palm"), "Enable").click());
  await settleUntil(() => saved(store).stop === undefined);
  assert.ok(listOf(s, "Active").contains(rowOf(s, "Open palm")));

  // Change the action and the sensitivity.
  await React.act(async () => btnIn(rowOf(s, "Peace / V"), "Edit").click());
  await settle();
  await choose(rowOf(s, "Peace / V").querySelector("select"), "pauseMedia");
  await settleUntil(() => saved(store)["sign:peace"]?.action === "pauseMedia");
  await React.act(async () => btnIn(rowOf(s, "Peace / V"), "Careful").click());
  await settleUntil(() => saved(store)["sign:peace"]?.sens === "careful");
  assert.match(s.text(), /Peace \/ V: pause or play music/);
  // A voice command.
  await choose(rowOf(s, "Peace / V").querySelector("select"), "say");
  await type(rowOf(s, "Peace / V").querySelector('input[aria-label="Peace / V: voice command"]'), "open music");
  await React.act(async () => btnIn(rowOf(s, "Peace / V"), "Save").click());
  await settleUntil(() => saved(store)["sign:peace"]?.action === "say:open music");

  // Delete a built-in, then Restore defaults.
  await React.act(async () => btnIn(rowOf(s, "Wave"), "Edit").click());
  await settle();
  await React.act(async () => btnIn(rowOf(s, "Wave"), "Delete").click());
  await settleUntil(() => saved(store).wave?.hidden === true);
  assert.equal(rowOf(s, "Wave"), null);
  assert.match(s.text(), /1 deleted/);
  await s.click("Restore defaults");
  await settleUntil(() => saved(store).wave === undefined && saved(store)["sign:peace"] === undefined);
  assert.ok(rowOf(s, "Wave"), "it came back");

  // Face & body points at the Gestures tab for sign commands.
  await s.click("Face & body");
  assert.match(s.text(), /each have their own switch, action and sensitivity in the Gestures tab/);
  await s.click("Open Gestures");
  assert.match(s.text(), /What your hands do/);
  await s.unmount();
  await settle(250);
});
