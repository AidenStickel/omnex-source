// Hands 2, step 2.6: "put it back" returns the last moved, resized, thrown or flicked window; a closed one can't be
// brought back. Run: node --test tests/ui/handsUndo.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { HandScreenEngine } from "../../src/lib/camera/handscreen/engine.ts";
import { hsFlag, UNDO_MS } from "../../src/lib/camera/handscreen/flag.ts";
import { FOUR_DESK } from "../../src/lib/camera/handscreen/geo.ts";
import { KEPT, restoreCalls, UndoList } from "../../src/lib/camera/handscreen/undo.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";

const WIN = { id: 7, x: 100, y: 100, w: 800, h: 600, title: "notes", unsaved: false, browser: false, max: false };
const H = (id, x, y, pinch = 0.1) => ({ id, at: { x, y }, raw: { x, y }, pinch, pose: "other", palm: { x: 0.5, y: 0.5 }, hover: WIN });
function play(undo, frames) {
  const e = new HandScreenEngine(FOUR_DESK);
  for (const [t, ...hands] of frames) for (const op of e.step(hands, t).ops) undo.note(op);
}
const drag = [[0, H(1, 400, 300)], [300, H(1, 600, 350)], [333, H(1, 700, 350)], [366, H(1, 700, 350, 0.9)], [500, H(1, 700, 350, 0.9)]];

test("undo: a moved window goes back, once, without being resized", () => {
  const u = new UndoList();
  play(u, drag);
  assert.equal(u.size, 1);
  const d = u.take();
  assert.equal(d.what, "moved");
  assert.deepEqual(restoreCalls(d), [["handscreen_place", { id: 7, x: 100, y: 100, w: 800, h: 600, size: false }]]);
  assert.equal(u.take(), null);
});

test("undo: a flicked window is restored and put back; a resized one gets its size", () => {
  const u = new UndoList();
  play(u, [[0, H(1, 400, 300)], [300, H(1, 410, 300)], [333, H(1, 410, 450)], [366, H(1, 410, 600)], [399, H(1, 410, 750)]]);
  const d = u.take();
  assert.equal(d.what, "minimized");
  assert.deepEqual(restoreCalls(d).map((c) => c[0]), ["pc_action", "handscreen_place"]);
  assert.deepEqual(restoreCalls(d)[0][1].args, { id: 7, op: "restore" });
  play(u, [[0, H(1, 200, 300), H(2, 600, 300)], [300, H(1, 200, 300), H(2, 600, 300)], [333, H(1, 200, 300), H(2, 600, 300)], [366, H(1, 100, 300), H(2, 700, 300)]]);
  const r = u.take();
  assert.equal(r.what, "resized");
  assert.equal(restoreCalls(r)[0][1].size, true);
});

test("undo: a pinch that moves nothing isn't kept; a closed window is remembered but can't come back; 10 kept", () => {
  const u = new UndoList();
  u.note({ op: "grab", id: 7, at: { x: 0, y: 0 }, win: WIN });
  assert.equal(u.size, 0);
  u.note({ op: "place", id: 7, rect: WIN, size: false });
  u.forget(7);
  assert.equal(u.size, 0);
  u.closed(WIN);
  assert.deepEqual(restoreCalls(u.take()), []);
  for (let i = 0; i < 15; i++) u.closed({ ...WIN, id: i });
  assert.equal(u.size, KEPT);
});

test("undo: a maximized window is maximized again, on its monitor", () => {
  const u = new UndoList();
  const max = { ...WIN, x: 1912, y: -8, w: 1936, h: 1056, max: true };
  u.note({ op: "grab", id: 7, at: { x: 0, y: 0 }, win: max });
  u.note({ op: "place", id: 7, rect: WIN, size: false });
  const [place, again] = restoreCalls(u.take());
  assert.equal(place[0], "handscreen_place");
  assert.ok(place[1].x > 1920 && place[1].x + place[1].w < 3840);
  assert.deepEqual(again, ["pc_action", { kind: "window", args: { op: "maximize", name: "notes" }, confirmed: true }]);
});

test("undo: resize then flick in one hold still puts the old size back", () => {
  const u = new UndoList();
  u.note({ op: "grab", id: 7, at: { x: 0, y: 0 }, win: WIN });
  u.note({ op: "place", id: 7, rect: { ...WIN, w: 1200 }, size: true });
  u.note({ op: "minimize", id: 7, back: WIN });
  const calls = restoreCalls(u.take());
  assert.deepEqual(calls.at(-1), ["handscreen_place", { id: 7, x: 100, y: 100, w: 800, h: 600, size: true }]);
});

test("undo: “put it back” means the hand's window only while hands are on, or shortly after with nothing newer", () => {
  installCameraVoice();
  const means = () => matchCommand("put it back")?.args?.op === "hands";
  const now = Date.now();
  Object.assign(hsFlag, { undo: true, on: true, handAt: now - 3_600_000, voiceAt: now });
  for (const s of ["put it back", "put that back", "put the window back", "crt bot put it back"]) assert.deepEqual(matchCommand(s)?.args, { op: "hands", arg: "undo" }, s);
  hsFlag.on = false;
  assert.ok(!means(), "hours later");
  Object.assign(hsFlag, { handAt: now - 30_000, voiceAt: now - 60_000 });
  assert.ok(means(), "just after hands off");
  hsFlag.voiceAt = now - 10_000;
  assert.ok(!means(), "voice did something since");
  Object.assign(hsFlag, { voiceAt: 0, handAt: now - UNDO_MS - 1000 });
  assert.ok(!means(), "over two minutes");
  Object.assign(hsFlag, { undo: false, on: true });
  assert.ok(!means());
  hsFlag.on = false;
});
