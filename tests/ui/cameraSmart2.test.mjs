// Camera Part 4b: stronger seeing without a camera: the scene check's tips and automatic adjustments, brightness from
// pixels, the zoomed re-check crop (the box, mapping back, blending only when it agrees) and the hand model's processor.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { blendRecheck, cropBox, fromCrop, handDelegate, lumaOf, needsRecheck, sceneCheck, TIPS } from "../../src/lib/camera/track/scene.ts";
import { seeded, synthHand } from "../../src/lib/camera/track/synthHand.ts";

test("scene check: light, distance and angle tips, and the automatic adjustments", () => {
  const good = sceneCheck({ luma: 130, contrast: 50, palm: 0.18, face: { x: 0.35, y: 0.3, w: 0.3, h: 0.35 } });
  assert.deepEqual([good.light, good.distance, good.angle, good.tips.length, good.crop, good.score], ["ok", "ok", "ok", 0, "auto", 100]);
  assert.equal(good.minHand, 0.5);
  const dark = sceneCheck({ luma: 30, contrast: 10, palm: 0.05 });
  assert.equal(dark.light, "dark");
  assert.equal(dark.distance, "far");
  assert.ok(dark.tips.includes(TIPS.dark) && dark.tips.includes(TIPS.far));
  assert.equal(dark.crop, "always");
  assert.equal(dark.minHand, 0.35);
  assert.ok(dark.score < 50);
  assert.equal(sceneCheck({ luma: 240, contrast: 40 }).light, "bright");
  assert.equal(sceneCheck({ luma: 120, contrast: 10 }).light, "flat");
  assert.equal(sceneCheck({ luma: 120, contrast: 40, palm: 0.5 }).distance, "close");
  assert.equal(sceneCheck({ luma: 120, contrast: 40, face: { x: 0.4, y: 0.7, w: 0.2, h: 0.25 } }).angle, "high");
  assert.equal(sceneCheck({ luma: 120, contrast: 40, face: { x: 0.4, y: 0.0, w: 0.2, h: 0.2 } }).angle, "low");
  assert.equal(sceneCheck({ luma: 120, contrast: 40, face: { x: 0.0, y: 0.3, w: 0.15, h: 0.2 } }).angle, "side");
  assert.equal(sceneCheck({ luma: 120, contrast: 40, face: { x: 0.4, y: 0.4, w: 0.1, h: 0.1 } }).distance, "far");
  assert.ok(sceneCheck({ luma: 20, contrast: 5 }, 0.35).minHand >= 0.3, "never below 0.3");
});

test("brightness from pixels", () => {
  const px = new Uint8ClampedArray(4 * 4).fill(100);
  const r = lumaOf(px);
  assert.ok(Math.abs(r.luma - 100) < 1e-6);
  assert.ok(r.contrast < 1e-6);
  const two = new Uint8ClampedArray([0, 0, 0, 255, 200, 200, 200, 255]);
  assert.ok(Math.abs(lumaOf(two).contrast - 100) < 1e-6);
  assert.deepEqual(lumaOf([]), { luma: 0, contrast: 0 });
});

test("zoomed re-check: a square box around the hand, points back in place, blended only when they agree", () => {
  const h = synthHand({ curl: [0.05, 0.05, 0.95, 0.95], thumb: "tucked", scale: 0.1, cx: 0.6, cy: 0.5, aspect: 16 / 9, rnd: seeded(2) }).image;
  const b = cropBox(h, 16 / 9);
  assert.ok(h.every((p) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h), "the whole hand is inside");
  assert.ok(Math.abs(b.w * (16 / 9) - b.h) < 1e-9, "square in pixels");
  assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1 + 1e-9 && b.y + b.h <= 1 + 1e-9);
  // The crop's view of the hand (0..1 inside the box) maps back to the same points.
  const inCrop = h.map((p) => ({ x: (p.x - b.x) / b.w, y: (p.y - b.y) / b.h, z: (p.z ?? 0) / b.w }));
  const back = fromCrop(inCrop, b);
  assert.ok(back.every((p, i) => Math.abs(p.x - h[i].x) < 1e-9 && Math.abs(p.y - h[i].y) < 1e-9));
  const shifted = h.map((p) => ({ ...p, x: p.x + 0.004 }));
  const blended = blendRecheck(h, shifted, 16 / 9, 0.5);
  assert.ok(Math.abs(blended[8].x - (h[8].x + 0.002)) < 1e-9);
  const far = h.map((p) => ({ ...p, x: p.x - 0.3 }));
  assert.equal(blendRecheck(h, far, 16 / 9), h, "a re-check that found something else is ignored");
  assert.equal(blendRecheck(h, null, 16 / 9), h);
  // An edge hand stays inside the picture.
  const edge = synthHand({ curl: [0, 0, 0, 0], thumb: "out", scale: 0.2, cx: 0.97, cy: 0.05, rnd: seeded(3) }).image;
  const eb = cropBox(edge, 1);
  assert.ok(eb.x + eb.w <= 1 + 1e-9 && eb.y >= 0);
});

test("re-check timing and the hand model's processor", () => {
  assert.equal(needsRecheck({ crop: "always", palm: 0.3, conf: 1, frame: 1, every: 3 }), true);
  assert.equal(needsRecheck({ crop: "auto", palm: 0.08, conf: 1, frame: 1, every: 3 }), true, "small hand");
  assert.equal(needsRecheck({ crop: "auto", palm: 0.2, conf: 0.4, frame: 1, every: 3 }), true, "unsure");
  assert.equal(needsRecheck({ crop: "auto", palm: 0.2, conf: 0.9, frame: 1, every: 3 }), false);
  assert.equal(needsRecheck({ crop: "auto", palm: 0.2, conf: 0.9, frame: 3, every: 3 }), true);
  const base = { handGame: true, gpuOk: true, voiceFirst: true, voiceBusy: false, base: "CPU", tuneGpu: true };
  assert.equal(handDelegate(base), "GPU");
  assert.equal(handDelegate({ ...base, voiceBusy: true }), "CPU", "voice still wins while you talk");
  assert.equal(handDelegate({ ...base, gpuOk: false }), "CPU");
  assert.equal(handDelegate({ ...base, handGame: false }), "CPU");
  assert.equal(handDelegate({ ...base, tuneGpu: false, base: "GPU" }), "GPU");
});

test("dashboard numbers: accuracy per game and sign per day, examples this week, capped and checked", async () => {
  const { dayKey, decodeTrend, emptyTrend, keysOf, noteLearned, noteTrend, series, weekCount } = await import("../../src/lib/camera/track/trend.ts");
  const now = new Date(2026, 11, 26, 12).getTime();
  const today = dayKey(now);
  assert.equal(today, "2026-12-26");
  let tr = emptyTrend();
  for (let i = 0; i < 10; i++) tr = noteTrend(tr, ["game:rps", "sign:peace"], i < 8, today);
  tr = noteTrend(tr, ["game:math"], false, dayKey(now - 86400_000));
  assert.deepEqual(series(tr, "game:rps"), { days: [{ d: today, n: 10, ok: 8 }], n: 10, acc: 0.8 });
  assert.deepEqual(keysOf(tr, "game"), ["game:rps", "game:math"]);
  assert.equal(series(tr, "game:none").acc, -1);
  tr = noteLearned(noteLearned(tr, today, 3), today, 2);
  tr = noteLearned(tr, dayKey(now - 10 * 86400_000), 50);
  assert.equal(weekCount(tr, now), 5, "only the last 7 days");
  for (let i = 0; i < 40; i++) tr = noteTrend(tr, ["game:rps"], true, dayKey(now + i * 86400_000));
  assert.equal(tr.by["game:rps"].length, 30);
  for (let i = 0; i < 100; i++) tr = noteTrend(tr, [`sign:s${i}`], true, today);
  assert.ok(Object.keys(tr.by).length <= 80);
  assert.deepEqual(decodeTrend(JSON.parse(JSON.stringify(tr))), tr);
  assert.deepEqual(decodeTrend({ by: { x: [{ d: "bad", n: 1, ok: 1 }] } }), emptyTrend());
});
