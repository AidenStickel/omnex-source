// Camera: snap to buttons, the window's side (pure): its settings (defaults, ranges, the "never snap" list) and what
// is sent to Rust (camera/snap.rs SnapCfg, whose own rules are Rust unit tests). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeMouse, DEFAULT_MOUSE, snapAppList, snapPayload } from "../../src/lib/camera/mouse/mouseCfg.ts";

test("snap to buttons: on by default, medium pull, 40 px, medium stickiness, full-screen apps skipped", () => {
  const d = decodeMouse({});
  assert.equal(d.snap, true);
  assert.equal(d.snapPull, "medium");
  assert.equal(d.snapRadius, 40);
  assert.equal(d.snapStick, "medium");
  assert.equal(d.snapSkipFull, true);
  assert.equal(d.snapApps, "");
  assert.deepEqual(snapPayload(DEFAULT_MOUSE), { on: true, pull: "medium", radius: 40, stick: "medium", skipFull: true, apps: [] });
});

test("snap settings decode with ranges and fall back on nonsense", () => {
  const c = decodeMouse({ "camera.mouse.snap": "0", "camera.mouse.snapPull": "strong", "camera.mouse.snapRadius": "999", "camera.mouse.snapStick": "glue", "camera.mouse.snapSkipFull": "0", "camera.mouse.snapApps": "Game.exe" });
  assert.equal(c.snap, false);
  assert.equal(c.snapPull, "strong");
  assert.equal(c.snapRadius, 120, "at most 120 px");
  assert.equal(c.snapStick, "medium", "unknown = default");
  assert.equal(c.snapSkipFull, false);
  assert.equal(decodeMouse({ "camera.mouse.snapRadius": "2" }).snapRadius, 10, "at least 10 px");
  assert.equal(decodeMouse({ "camera.mouse.snap": "true" }).snap, true);
  assert.equal(decodeMouse({ "camera.mouse.snapPull": "off" }).snapPull, "off");
});

test("the never-snap list takes names, paths and .exe, once each", () => {
  assert.deepEqual(snapAppList("C:\\Games\\Doom.EXE, steam; steam.exe\nD:/x/Rocket League.exe,  ,"), ["doom", "steam", "rocket league"]);
  assert.deepEqual(snapAppList(""), []);
  const p = snapPayload(decodeMouse({ "camera.mouse.snapApps": "valorant.exe, Discord" }));
  assert.deepEqual(p.apps, ["valorant", "discord"]);
});
