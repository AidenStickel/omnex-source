// Full HUD editing (owner, 2026-12-28: "make everything in hud draggable wherever i want + ability to add things"):
// the layout model, and edit mode on the HUD window. Run: node --test tests/ui/hudEdit.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle } from "../screens/harness.mjs";
import { addWidget, clampPos, emptyLayout, encodeLayout, kindFromWords, movePiece, parseLayout, pieceOf, posKey, removePiece } from "../../src/lib/argus/hud/edit.ts";

after(close);

test("move, resize (kept on its monitor), add, remove, reset, and the setting round-trips", () => {
  let s = emptyLayout();
  s = movePiece(s, 1, "clock", clampPos({ x: 5000, y: -20, w: 50 }, { w: 1920, h: 1080 }));
  assert.deepEqual(s.moved[posKey(1, "clock")], { x: 1800, y: 0, w: 120 }, "on screen, at least the minimum size");
  const a = addWidget(s, "weather", 1);
  s = a.state;
  assert.equal(s.added.length, 1);
  s = addWidget(s, "web", 1, "https://reddit.com").state;
  assert.equal(s.added[1].arg, "https://reddit.com");
  assert.equal(pieceOf(s, "weather"), a.id, "the added one first");
  s = removePiece(s, a.id);
  assert.equal(s.added.length, 1);
  s = removePiece(s, "calendar");
  assert.deepEqual(s.removed, ["calendar"], "a default piece is hidden");
  s = addWidget(s, "calendar", 1).state;
  assert.deepEqual(s.removed, [], "adding it again brings the default back");
  assert.deepEqual(parseLayout(encodeLayout(s)), s);
  assert.deepEqual(parseLayout("nope"), emptyLayout());
  assert.deepEqual(parseLayout(JSON.stringify({ added: [{ id: "x", kind: "rocket", screen: 0 }] })).added, [], "unknown widgets are dropped");
});

test("what the owner says to add", () => {
  assert.deepEqual(kindFromWords("add the weather to the HUD"), { kind: "weather" });
  assert.deepEqual(kindFromWords("put a CPU graph on the hud"), { kind: "cpu" });
  assert.deepEqual(kindFromWords("add my calendar to the HUD"), { kind: "calendar" });
  assert.deepEqual(kindFromWords("pin reddit.com to the HUD"), { kind: "web", arg: "https://reddit.com" });
  assert.deepEqual(kindFromWords("add a folder shortcut for downloads to the hud"), { kind: "shortcut", arg: "downloads" });
  assert.deepEqual(kindFromWords("add music to the HUD"), { kind: "song" });
  assert.equal(kindFromWords("add a spaceship"), null);
});

test("edit mode on the HUD window: pieces drag and close, the bar adds widgets and resets", async () => {
  const { HudWindow } = await load("src/components/argus/hud/HudWindow.tsx");
  const { emptySnapshot } = await load("src/lib/argus/hud/model.ts");
  const SCREENS = { screens: [[0, 0, 1920, 1080], [1920, 0, 3840, 1080]], main: 1 };
  const layout = { moved: {}, added: [{ id: "notes-1-1", kind: "notes", screen: 1 }], removed: ["weather"] };
  const s = await render(React.createElement(HudWindow, { initial: { screens: SCREENS, snap: { ...emptySnapshot(0), weather: "Sunny" }, now: 0, edit: true, layout } }), { settings_set: null, argus_hud_edit: "desktop" });
  assert.ok(s.host.querySelector('[aria-label="Edit the HUD"]'), "the edit bar");
  assert.ok(s.host.querySelectorAll(".ah-editing").length >= 3, "every piece is editable");
  assert.ok(!/Sunny/.test(s.text()), "a removed piece stays away");
  assert.match(s.text(), /Open Notes/, "an added widget");
  await s.click(s.host.querySelector('[aria-label="Remove clock"]'));
  await settle();
  assert.match(s.sent("settings_set").at(-1).args.value, /"removed":\["weather","clock"\]/);
  await s.click("Add to HUD");
  await s.click("CPU graph");
  await settle();
  assert.match(s.sent("settings_set").at(-1).args.value, /"kind":"cpu"/);
  await s.click("Reset");
  await settle();
  assert.equal(s.sent("settings_set").at(-1).args.value, JSON.stringify(emptyLayout()));
  await s.click("Done");
  await settle();
  assert.deepEqual(s.sent("argus_hud_edit").at(-1).args, { on: false });
});

// Argus brain part 2, Task 10: in edit mode the HUD takes the keyboard, so a web page or folder can be typed in.
test("edit mode: type a website into Add to HUD and pin it", async () => {
  const { HudWindow } = await load("src/components/argus/hud/HudWindow.tsx");
  const { emptySnapshot } = await load("src/lib/argus/hud/model.ts");
  const SCREENS = { screens: [[0, 0, 1920, 1080]], main: 0 };
  const s = await render(React.createElement(HudWindow, { initial: { screens: SCREENS, snap: emptySnapshot(0), now: 0, edit: true, layout: { moved: {}, added: [], removed: [] } } }), { settings_set: null, argus_hud_edit: "front" });
  await s.click("Add to HUD");
  const box = s.host.querySelector('[aria-label="Website to pin"]');
  assert.ok(box, "a box to type the address");
  assert.ok(s.host.querySelector('[aria-label="Folder or app to pin"]'));
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(box, "reddit.com");
    box.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await settle();
  await s.click("Pin");
  await settle();
  assert.match(s.sent("settings_set").at(-1).args.value, /"kind":"web","screen":0,"arg":"reddit.com"/);
});
