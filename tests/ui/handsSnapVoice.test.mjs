// Hands on screen, flick and snap: the voice phrases for the held window ("maximize", "half left", "half right",
// "restore"), the new settings, and "put it back" after a snap. Run: node --test tests/ui/handsSnapVoice.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { HELD_MS, hsFlag } from "../../src/lib/camera/handscreen/flag.ts";
import { decodeHandScreen, DEFAULT_HANDSCREEN } from "../../src/lib/camera/handscreen/activate.ts";
import { restoreCalls, UndoList } from "../../src/lib/camera/handscreen/undo.ts";
import { hsWindowFirst } from "../../src/lib/voice/handsWindowCommands.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";
import { installArgusHands } from "../../src/lib/voice/argusHandsCommands.ts";

const snap = (k) => ({ action: "camera", args: { op: "hands", arg: `snap:${k}` } });
const holding = () => Object.assign(hsFlag, { on: true, heldAt: Date.now() });
const idle = () => Object.assign(hsFlag, { on: false, heldAt: 0 });

test("voice: the held window's phrases, only while a hand holds one or just let go", () => {
  holding();
  const said = {
    max: ["maximize", "maximize it", "maximise this window", "full screen", "make it full screen", "argus maximize"],
    left: ["half left", "left half", "snap it left", "snap it to the left", "put it on the left", "move it to the left half"],
    right: ["half right", "right half", "snap right", "put it on the right side"],
    restore: ["restore", "restore it", "unmaximize", "un maximize", "normal size", "exit full screen"],
  };
  for (const [k, list] of Object.entries(said)) for (const n of list) assert.deepEqual(hsWindowFirst(n), snap(k), n);
  for (const n of ["maximize spotify", "open the left half", "restore my files", "half"]) assert.equal(hsWindowFirst(n), null, n);
  // A while after letting go, and with hands on screen off: not for the hands any more.
  hsFlag.heldAt = Date.now() - HELD_MS - 10;
  assert.equal(hsWindowFirst("maximize"), null);
  holding();
  hsFlag.on = false;
  assert.equal(hsWindowFirst("maximize"), null);
  idle();
});

test("voice: installed with the Argus hands phrases, first, and voice control's own maximize otherwise", () => {
  installCameraVoice();
  installArgusHands();
  idle();
  const before = matchCommand("maximize");
  assert.notDeepEqual(before, snap("max"));
  holding();
  assert.deepEqual(matchCommand("maximize"), snap("max"));
  assert.deepEqual(matchCommand("half left"), snap("left"));
  assert.deepEqual(matchCommand("Restore."), snap("restore"));
  idle();
  assert.deepEqual(matchCommand("maximize"), before);
});

test("settings: flick sensitivity and the four snap switches, on by default", () => {
  assert.equal(DEFAULT_HANDSCREEN.flickSens, "medium");
  for (const k of ["flickUp", "edges", "inPlace", "dblTitle"]) assert.equal(DEFAULT_HANDSCREEN[k], true, k);
  const c = decodeHandScreen({ "camera.handScreen.flickSens": "high", "camera.handScreen.edges": "0", "camera.handScreen.dblTitle": "false", "camera.handScreen.flickUp": "1" });
  assert.equal(c.flickSens, "high");
  assert.equal(c.edges, false);
  assert.equal(c.dblTitle, false);
  assert.equal(c.flickUp, true);
  assert.equal(c.inPlace, true);
  assert.equal(decodeHandScreen({ "camera.handScreen.flickSens": "wild" }).flickSens, "medium");
});

test("undo: a snapped window is made normal size first, then put back", () => {
  const WIN = { id: 7, x: 100, y: 100, w: 800, h: 600, title: "notes", unsaved: false, browser: false, max: false };
  const u = new UndoList();
  u.note({ op: "grab", id: 7, at: { x: 200, y: 110 }, win: WIN });
  u.note({ op: "place", id: 7, rect: { ...WIN, x: 300 }, size: false });
  u.note({ op: "snap", id: 7, kind: "left", area: { x: 0, y: 0, w: 1920, h: 1040 }, why: "edge" });
  const d = u.take();
  assert.deepEqual(restoreCalls(d), [
    ["handscreen_snap", { id: 7, how: "restore", area: null }],
    ["handscreen_place", { id: 7, x: 100, y: 100, w: 800, h: 600, size: true }],
  ]);
  // A double pinch on a title bar (nothing held) leaves nothing to put back: a second double pinch undoes it.
  const t = new UndoList();
  t.note({ op: "snap", id: 9, kind: "max", area: { x: 0, y: 0, w: 1920, h: 1040 }, why: "title" });
  assert.equal(t.size, 0);
});
