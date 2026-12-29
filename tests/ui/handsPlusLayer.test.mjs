// Hands on update: the layer that puts the new gestures together for both modes (handsplus/layer.ts), on made-up
// hands, at 30 and 60 checks a second: who wins when gestures could clash.
// Run: node --test tests/ui/handsPlusLayer.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { HandsLayer } from "../../src/lib/camera/handsplus/layer.ts";
import { DEFAULT_PLUS } from "../../src/lib/camera/handsplus/cfg.ts";
import { readPinch } from "../../src/lib/camera/handscreen/pinch.ts";
import { fromLibrary } from "../../src/lib/camera/handsplus/moves.ts";
import { ASPECT, hand, times, touch } from "../fixtures/hands-plus.mjs";

const P = { closeAt: 0.24, openAt: 0.4 };
const H = (id, pts, extra = {}) => ({ id, pts, pinch: readPinch(pts, ASPECT), at: { x: 960, y: 540 }, ...extra });
function run(frames, { mode = "screen", cfg = DEFAULT_PLUS, fps = 30, moves = [] } = {}) {
  const l = new HandsLayer(cfg);
  l.moves = moves;
  const evs = [];
  const outs = [];
  for (const t of times(fps, frames.ms)) {
    const o = l.step({ mode, hands: frames.at(t), now: t, aspect: ASPECT, ...P });
    evs.push(...o.evs.map((e) => ({ ...e, t })));
    outs.push({ t, ...o });
  }
  return { evs, outs, kinds: evs.map((e) => (e.k === "fire" ? e.id : e.k)) };
}

for (const fps of [30, 60]) {
  test(`thumb on the middle finger: one right-click, and the hand is kept away from the index pinch (${fps} fps)`, () => {
    const reach = hand({ curl: [0.05, 0.45, 0.15, 0.15], thumb: "side" });
    const r = run({ ms: 1500, at: (t) => [H(1, t > 600 && t < 900 ? touch(reach, 12) : reach)] }, { fps });
    assert.deepEqual(r.kinds.filter((k) => k === "right"), ["right"]);
    assert.ok(r.outs.some((o) => o.t > 650 && o.t < 850 && o.busy.includes(1)));
  });

  test(`a pointing hand with its thumb tucked never right-clicks (${fps} fps)`, () => {
    const r = run({ ms: 1500, at: () => [H(1, hand({ shape: "point" }))] }, { fps });
    assert.equal(r.kinds.filter((k) => k === "right").length, 0);
  });

  test(`two fingers moved up scroll up, and that hand is busy meanwhile (${fps} fps)`, () => {
    const r = run({ ms: 1200, at: (t) => [H(1, hand({ shape: "two", cy: 0.6 - 0.25 * Math.max(0, Math.min(1, (t - 200) / 600)) }))] }, { fps });
    const lines = r.evs.filter((e) => e.k === "scroll").reduce((s, e) => s + e.lines, 0);
    assert.ok(lines > 3, `scrolled ${lines}`);
    assert.ok(r.outs.filter((o) => o.t > 400).every((o) => o.busy.includes(1)));
  });

  test(`the second hand: three fingers held = paste, once; nothing with one hand (${fps} fps)`, () => {
    const two = run({ ms: 1500, at: () => [H(1, hand({ shape: "point", cx: 0.3 })), H(2, hand({ shape: "three", cx: 0.7 }))] }, { fps });
    assert.deepEqual(two.kinds.filter((k) => k.startsWith("hands:sc")), ["hands:sc:three"]);
    const one = run({ ms: 1500, at: () => [H(2, hand({ shape: "three", cx: 0.7 }))] }, { fps });
    assert.equal(one.kinds.filter((k) => k.startsWith("hands:sc")).length, 0);
  });

  test(`both hands pinch together on nothing = zoom, and both are busy (${fps} fps)`, () => {
    const open = hand({ shape: "relaxed" });
    const pinched = touch(hand({ curl: [0.45, 0.1, 0.12, 0.15], thumb: "side" }), 8);
    const at = (t) => {
      const d = t < 300 ? 200 : 200 + (t - 300) * 0.5;
      return [H(1, t >= 200 ? pinched : open, { at: { x: 960 - d, y: 540 } }), H(2, t >= 250 ? pinched : open, { at: { x: 960 + d, y: 540 } })];
    };
    const r = run({ ms: 1000, at }, { fps });
    assert.ok(r.kinds.includes("zoomOn"));
    assert.ok(r.evs.filter((e) => e.k === "zoom").reduce((s, e) => s + e.steps, 0) >= 3);
    assert.ok(r.outs.filter((o) => o.t > 300).every((o) => o.busy.includes(1) && o.busy.includes(2) && o.zooming));
    const one = run({ ms: 1000, at: (t) => at(t).map((h) => ({ ...h, win: 5 })) }, { fps });
    assert.equal(one.kinds.includes("zoomOn"), false, "both on one window stays the resize");
  });

  test(`Alt-Tab, desktop swipe and play / pause from one hand (${fps} fps)`, () => {
    const alt = run({ ms: 1400, at: (t) => [H(1, hand({ shape: t < 1000 ? "four" : "point", cx: 0.5 - (t > 500 && t < 1000 ? ((t - 500) / 500) * 0.16 : t >= 1000 ? 0.16 : 0) }))] }, { fps });
    assert.deepEqual(alt.evs.filter((e) => e.k === "alt").map((e) => e.op), ["open", "next", "next", "close"]);
    const desk = run({ ms: 800, at: (t) => [H(1, hand({ shape: "palm", cx: 0.3 + 0.4 * Math.max(0, Math.min(1, (t - 200) / 250)) }))] }, { fps });
    assert.deepEqual(desk.kinds.filter((k) => k.startsWith("hands:desk")), ["hands:deskLeft"]);
  });

  test(`mouse mode: a fist is busy (the stop hold never clicks or drags) (${fps} fps)`, () => {
    const r = run({ ms: 500, at: () => [H(1, hand({ shape: "fist" }))] }, { fps, mode: "mouse" });
    assert.ok(r.outs.every((o) => o.busy.includes(1)));
  });

  test(`a library move drawn with index and pinky runs its gesture; in mouse mode a pointing move doesn't (${fps} fps)`, () => {
    const vee = fromLibrary("vee", [], "rock");
    const path = (t) => {
      const k = Math.max(0, Math.min(1, (t - 300) / 600));
      // As you see it: down-right then up-right; the picture mirrors x.
      return { cx: 0.65 - 0.3 * k, cy: 0.4 + 0.25 * (k < 0.5 ? k * 2 : 2 - k * 2) };
    };
    const r = run({ ms: 1600, at: (t) => [H(1, hand({ shape: "rock", ...path(t) }))] }, { fps, moves: [vee] });
    assert.deepEqual(r.kinds.filter((k) => k.startsWith("hands:move")), [`hands:move:${vee.id}`]);
    const m = run({ ms: 1600, at: (t) => [H(1, hand({ shape: "point", ...path(t) }))] }, { fps, mode: "mouse", moves: [{ ...vee, pose: "point" }] });
    assert.equal(m.kinds.filter((k) => k.startsWith("hands:move")).length, 0);
  });
}

test("every feature can be turned off", () => {
  const off = { ...DEFAULT_PLUS, right: false, scroll: false, shortcuts: false, zoom: false, airTap: false, desktops: false, altTab: false, dictate: false, media: false, moves: false, coach: false };
  const reach = hand({ curl: [0.05, 0.45, 0.15, 0.15], thumb: "side" });
  const r = run({ ms: 1500, at: (t) => [H(1, t > 600 && t < 900 ? touch(reach, 12) : hand({ shape: "four" })), H(2, hand({ shape: "three", cx: 0.7 }))] }, { cfg: off });
  assert.deepEqual(r.evs, []);
});

for (const fps of [30, 60]) {
  test(`air tap on a made-up hand: a quick index dip clicks where it pointed before the dip (${fps} fps)`, () => {
    const dip = (t) => (t < 400 ? 0 : t < 500 ? ((t - 400) / 100) * 0.35 : t < 620 ? 0.35 * (1 - (t - 500) / 120) : 0);
    const r = run({ ms: 1200, at: (t) => [H(1, hand({ curl: [dip(t), 1, 1, 1], thumb: "tucked" }), { at: { x: 900 + (t > 400 ? 30 : 0), y: 500 } })] }, { fps });
    const clicks = r.evs.filter((e) => e.k === "click");
    assert.equal(clicks.length, 1);
    assert.equal(clicks[0].at.x, 900, "where it pointed when the dip began");
    assert.ok(r.outs.some((o) => o.freeze), "the cursor holds still while the finger dips");
  });
}
