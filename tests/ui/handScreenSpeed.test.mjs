// Hands on screen speed (owner, 2026-12-28: "VERY laggy"; "put it to 30fps, maximize usable fps"): what a check
// runs while it's on, the rate cap from the camera's frame rate, the small picture copy, and the drag follow
// settings (no acceleration, light smoothing, one-frame look-ahead). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { camCap, dragCfg, HAND_FPS_MAX, hsPlan, HS_FACE_MS, lead, smallSize } from "../../src/lib/camera/handscreen/speed.ts";
import { handRate } from "../../src/lib/camera/track/trackSettings.ts";
import { HandMapper } from "../../src/lib/camera/handscreen/geo.ts";
import { DEFAULT_MOUSE } from "../../src/lib/camera/mouse/mouseCfg.ts";
import { decodeHandScreen } from "../../src/lib/camera/handscreen/activate.ts";

const loopSrc = fs.readFileSync(new URL("../../src/lib/camera/loop.ts", import.meta.url), "utf8");

test("outside hands on screen nothing changes; inside, faces about once a second and the hand model on the GPU", () => {
  assert.equal(hsPlan({ hs: false, voiceBusy: false, now: 5000, lastFaceAt: 0 }), null);
  assert.deepEqual(hsPlan({ hs: true, voiceBusy: false, now: 5000, lastFaceAt: 4500 }), { faces: false, extras: false, gpuHands: true, small: true });
  assert.equal(hsPlan({ hs: true, voiceBusy: false, now: 5000, lastFaceAt: 5000 - HS_FACE_MS }).faces, true, "presence keeps working");
  assert.equal(hsPlan({ hs: true, voiceBusy: false, now: 5000, lastFaceAt: -Infinity }).faces, true, "the first check looks for faces");
  assert.equal(hsPlan({ hs: true, voiceBusy: true, now: 5000, lastFaceAt: 0 }).gpuHands, false, "voice first and busy: the processor");
});

test("the rate follows the check time up to the camera's frame rate (at most 60)", () => {
  assert.equal(HAND_FPS_MAX, 60, "the owner asked for 60 with a 60 fps camera (2026-12-29)");
  assert.equal(camCap(undefined), 60);
  assert.equal(camCap(60), 60);
  assert.equal(camCap(120), 60, "never more than 60");
  assert.equal(camCap(15), 15, "a dim room's 15 fps camera: no checks of the same picture twice");
  assert.equal(camCap(29.97), 30);
  assert.equal(camCap(0), 60);
  // Before: every model on the full picture on the processor, ~120-200 ms a check: the timer asks for 8 a second
  // (the floor) but a check still running skips the next one, so 1000 / 120-200 ms = 5-8 got done (measured 4-6).
  assert.equal(handRate({ rate: 0 }, 160, false, 30), 8);
  // After: the hand model alone on the GPU on a 640 px copy, ~15-25 ms a check → the full 30.
  assert.equal(handRate({ rate: 0 }, 20, false, 30), 30);
  assert.equal(handRate({ rate: 0 }, 30, false, 30), 26);
  assert.equal(handRate({ rate: 0 }, 20, false, 15), 15);
  assert.equal(handRate({ rate: 0 }, 20, true, 30), 10, "talking with voice first still caps it");
  assert.equal(handRate({ rate: 0 }, 10, false), 30, "the default cap stays 30");
  // A 60 fps camera and checks of ~12 ms: the full 60; slower checks find their own rate under it.
  assert.equal(handRate({ rate: 0 }, 12, false, 60), 60);
  assert.equal(handRate({ rate: 0 }, 20, false, 60), 40);
});

test("the small copy keeps the picture's shape; small pictures go as they are", () => {
  assert.deepEqual(smallSize(1920, 1080, 640), { w: 640, h: 360 });
  assert.deepEqual(smallSize(1280, 720), { w: 640, h: 360 });
  assert.equal(smallSize(640, 480, 640), null);
  assert.equal(smallSize(1920, 1080, 0), null, "0 = the full picture");
  assert.equal(smallSize(0, 0, 640), null);
});

test("drag follow: no acceleration, light smoothing, a tiny dead zone; Steady keeps the finger mouse's", () => {
  const m = { speed: DEFAULT_MOUSE.speed, smoothing: DEFAULT_MOUSE.smoothing, accel: DEFAULT_MOUSE.accel, deadZone: DEFAULT_MOUSE.deadZone };
  const f = dragCfg(m);
  assert.equal(f.speed, m.speed);
  assert.equal(f.accel, 0);
  assert.ok(f.smoothing <= 0.25);
  assert.ok(f.deadZone <= 0.001);
  assert.deepEqual(dragCfg(m, "steady"), m);
  assert.equal(decodeHandScreen({}).feel, "fast");
  assert.equal(decodeHandScreen({ "camera.handScreen.feel": "steady" }).feel, "steady");
  assert.equal(decodeHandScreen({ "camera.handScreen.feel": "zippy" }).feel, "fast");
});

/** How far behind a hand moving steadily the mapped point is after 400 ms (pixels on the four-monitor desk). */
function trail(cfg, ahead, fps) {
  const box = { x0: 0.8, y0: 0.2, x1: 0.2, y1: 0.8 };
  const desk = { x: -1920, y: 0, w: 7680, h: 1080 };
  const map = new HandMapper(cfg, ahead);
  const dt = 1000 / fps;
  let at = null;
  let want = null;
  for (let t = 0; t <= 400; t += dt) {
    // The hand moves 0.25 of the picture a second (a calm drag).
    const cam = { x: 0.6 - 0.25 * (t / 1000), y: 0.5 };
    at = map.update(1, cam, box, desk, t);
    // Where the hand really is (a fresh mapper's first point is unsmoothed).
    want = new HandMapper({ speed: cfg.speed, smoothing: 0, accel: 0, deadZone: 0 }).update(1, cam, box, desk, t);
  }
  return Math.abs(want.x - at.x);
}

test("a dragged window stays much closer to the hand than with the finger mouse's settings", () => {
  const m = { speed: DEFAULT_MOUSE.speed, smoothing: DEFAULT_MOUSE.smoothing, accel: DEFAULT_MOUSE.accel, deadZone: DEFAULT_MOUSE.deadZone };
  const before = trail(m, false, 6);
  const after = trail(dragCfg(m), true, 30);
  assert.ok(after < before * 0.5, `before ${before.toFixed(0)} px behind, after ${after.toFixed(0)} px`);
});

test("look-ahead: at most one frame, only while the hand moves", () => {
  assert.deepEqual(lead({ x: 0.5, y: 0.5 }, { x: 0.05, y: 0 }, 33), { x: 0.5, y: 0.5 }, "slow drift stays put");
  const p = lead({ x: 0.5, y: 0.5 }, { x: 1, y: 0 }, 100);
  assert.ok(Math.abs(p.x - 0.533) < 1e-9, "capped at 33 ms");
  assert.deepEqual(lead({ x: 0.99, y: 0.5 }, { x: 3, y: 0 }, 33), { x: 1, y: 0.5 }, "stays on the screens");
});

test("the loop: hands on screen gets the hand rate, the small copy, and skips the heavy models", () => {
  assert.match(loopSrc, /if \(hsOn\(\) && !f\.game\) return handRate\(trackSettings\(\), tickMs, vb, Math\.min\(camFps\(\), hsFpsCap\(\)\)\)/, "up to the camera's rate and the 60/30 governor");
  assert.match(loopSrc, /hl\.detectForVideo\(src, /, "the hand model gets the small copy");
  assert.match(loopSrc, /if \(f\.mesh && !plan\)/, "no face mesh");
  assert.match(loopSrc, /if \(f\.pose && !plan\)/, "no body model");
  assert.match(loopSrc, /const useGestures = !plan && /, "no hand-sign model");
  assert.match(loopSrc, /plan\.gpuHands && tune\("track\.gpuHands"\) \? "GPU" : d/, "the GPU whatever voice first says, unless busy");
  assert.match(loopSrc, /\(f\.faces \|\| f\.presence\) && faceNow/, "faces only on their once-a-second checks");
});
