// Hands on update: the air tap, smooth scrolling, holding through a lost hand, the two-hand zoom, swipes, holds,
// Alt-Tab, the volume knob and palm on / fist off, each at 30 and 60 checks a second (handsplus/*.ts). No camera.
// Run: node --test tests/ui/handsPlusGestures.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { AirTap } from "../../src/lib/camera/handsplus/airtap.ts";
import { SmoothScroll } from "../../src/lib/camera/handsplus/scroll.ts";
import { LostHold } from "../../src/lib/camera/handsplus/lost.ts";
import { TwoHandZoom } from "../../src/lib/camera/handsplus/twohand.ts";
import { AltTab, DESK_SWIPE, Hold, Knob, Swipe } from "../../src/lib/camera/handsplus/swipes.ts";
import { PalmFist } from "../../src/lib/camera/handsplus/onoff.ts";
import { times } from "../fixtures/hands-plus.mjs";

const palm = { x: 0.5, y: 0.5, s: 0.15 };
/** A bend over time: flat at 12°, a dip of `rise` degrees over `down` ms and back over `up` ms, starting at 300 ms. */
const bendAt = (t, rise, down, up) => (t < 300 ? 12 : t < 300 + down ? 12 + (rise * (t - 300)) / down : t < 300 + down + up ? 12 + rise * (1 - (t - 300 - down) / up) : 12);

for (const fps of [30, 60]) {
  test(`air tap: a quick dip clicks once, a slow bend or a moving hand doesn't (${fps} fps)`, () => {
    const run = (rise, down, up, move = 0, ready = true) => {
      const a = new AirTap();
      let fires = 0, dipped = false;
      for (const t of times(fps, 1200)) {
        const o = a.update({ bend: bendAt(t, rise, down, up), palm: { ...palm, x: 0.5 + move * (t / 1000) }, ready }, t);
        fires += o.fire ? 1 : 0;
        dipped ||= o.dipping;
      }
      return { fires, dipped };
    };
    assert.deepEqual(run(40, 110, 130), { fires: 1, dipped: true });
    assert.equal(run(40, 600, 600).fires, 0, "slow");
    assert.equal(run(12, 100, 100).fires, 0, "too small");
    assert.equal(run(40, 110, 130, 0.5).fires, 0, "the palm moved");
    assert.equal(run(40, 110, 130, 0, false).fires, 0, "not pointing");
  });

  test(`scroll: the same move scrolls about the same at either rate, faster moves extra, wobble nothing (${fps} fps)`, () => {
    const total = (dist, ms, wob = 0) => {
      const s = new SmoothScroll();
      let n = 0;
      for (const t of times(fps, ms + 400)) n += s.update(0.6 - dist * Math.max(0, Math.min(1, (t - 150) / ms)) + wob * Math.sin(t / 15), t);
      return n;
    };
    const slow = total(0.2, 800);
    const fast = total(0.2, 250);
    assert.ok(slow > 3, `slow ${slow}`);
    assert.ok(fast > slow * 1.15, `fast ${fast} vs slow ${slow}`);
    assert.equal(total(0, 800, 0.0008), 0, "wobble");
    assert.ok(total(-0.2, 800) < -3, "down scrolls down");
  });
}

test("scroll: 30 and 60 checks a second land within 20% of each other", () => {
  const total = (fps) => {
    const s = new SmoothScroll();
    let n = 0;
    for (const t of times(fps, 900)) n += s.update(0.6 - 0.25 * Math.min(1, t / 700), t);
    return n;
  };
  assert.ok(Math.abs(total(30) - total(60)) <= Math.abs(total(60)) * 0.2, `${total(30)} vs ${total(60)}`);
});

test("a lost hand: glide, hold, then gone; back in time carries on without a jump", () => {
  const l = new LostHold();
  for (let t = 0; t <= 300; t += 33) l.update({ x: 0.3 + t / 3000, y: 0.5 }, t);
  l.update(null, 340);
  const c = l.update(null, 400);
  assert.equal(c.state, "coast");
  assert.ok(c.at.x > 0.4, "keeps gliding the way it went");
  assert.equal(l.update(null, 500).state, "held");
  assert.equal(l.update(null, 500).cue, true);
  const back = l.update({ x: 0.41, y: 0.5 }, 600);
  assert.equal(back.state, "live");
  assert.equal(back.back, true);
  const m = new LostHold();
  m.update({ x: 0.5, y: 0.5 }, 0);
  m.update(null, 33);
  assert.equal(m.update(null, 33 + 460).state, "gone");
});

test("two-hand zoom: together = zoom steps both ways and a rotate; apart in time or one window = nothing", () => {
  const z = new TwoHandZoom();
  const h = (id, x, y, p = true, win) => ({ id, pinched: p, at: { x, y }, win });
  z.update([h(1, 400, 500, false), h(2, 600, 500, false)], 0);
  z.update([h(1, 400, 500), h(2, 600, 500, false)], 33);
  const s = z.update([h(1, 400, 500), h(2, 600, 500)], 133);
  assert.equal(s.started, true);
  let zoom = 0;
  for (let t = 166, d = 200; t < 700; t += 33, d += 20) zoom += z.update([h(1, 500 - d / 2, 500), h(2, 500 + d / 2, 500)], t).zoom;
  assert.ok(zoom >= 3, `in ${zoom}`);
  let rot = 0;
  for (let t = 700, a = 0; t < 1200; t += 33, a += 0.08) rot += z.update([h(1, 500 - 200 * Math.cos(a), 500 - 200 * Math.sin(a)), h(2, 500 + 200 * Math.cos(a), 500 + 200 * Math.sin(a))], t).rotate;
  assert.ok(rot >= 1, `rotate ${rot}`);
  assert.equal(z.update([h(1, 400, 500, false), h(2, 600, 500)], 1300).active, false);
  const late = new TwoHandZoom();
  late.update([h(1, 400, 500), h(2, 600, 500, false)], 0);
  assert.equal(late.update([h(1, 400, 500), h(2, 600, 500)], 600).active, false, "pinches far apart in time");
  const same = new TwoHandZoom();
  assert.equal(same.update([h(1, 400, 500, true, 9), h(2, 600, 500, true, 9)], 0).active, false, "one window = resize");
});

for (const fps of [30, 60]) {
  test(`swipes, holds, Alt-Tab and the knob (${fps} fps)`, () => {
    const sw = new Swipe("palm", DESK_SWIPE);
    let got = null;
    for (const t of times(fps, 300)) got ||= sw.update("palm", { x: 0.7 - (0.35 * t) / 300, y: 0.5 }, t);
    assert.equal(got, "right", "picture x going down is your right");
    const slow = new Swipe("palm", DESK_SWIPE);
    let s2 = null;
    for (const t of times(fps, 2000)) s2 ||= slow.update("palm", { x: 0.7 - (0.35 * t) / 2000, y: 0.5 }, t);
    assert.equal(s2, null, "too slow");
    const wrong = new Swipe("palm", DESK_SWIPE);
    let s3 = null;
    for (const t of times(fps, 300)) s3 ||= wrong.update("two", { x: 0.7 - (0.35 * t) / 300, y: 0.5 }, t);
    assert.equal(s3, null, "another shape");

    const hold = new Hold(320);
    const fired = times(fps, 1500).map((t) => hold.update("two", { x: 0.5, y: 0.5 }, t, () => true)).filter(Boolean);
    assert.deepEqual(fired, ["two"], "once per hold");

    const alt = new AltTab();
    const ops = [];
    for (const t of times(fps, 400)) ops.push(...alt.update("four", { x: 0.5, y: 0.5 }, t));
    for (const t of times(fps, 600)) ops.push(...alt.update("four", { x: 0.5 - (0.16 * t) / 600, y: 0.5 }, 400 + t));
    for (const t of times(fps, 300)) ops.push(...alt.update("other", { x: 0.34, y: 0.5 }, 1000 + t));
    assert.deepEqual(ops, ["open", "next", "next", "close"]);

    const k = new Knob();
    let steps = 0;
    for (const t of times(fps, 400)) steps += k.update("palm", 0, t, { x: 0.5, y: 0.5 });
    for (const t of times(fps, 600)) steps += k.update("palm", -(t / 600) * 1.1, 400 + t, { x: 0.5, y: 0.5 });
    assert.ok(steps >= 3, `louder ${steps}`);
    const moving = new Knob();
    let m = 0;
    for (const t of times(fps, 1000)) m += moving.update("palm", -(t / 1000) * 1.1, t, { x: 0.3 + t / 2000, y: 0.5 });
    assert.equal(m, 0, "a moving palm turns nothing");
  });
}

test("palm on, fist off; the stop fist only where it may count", () => {
  const pf = new PalmFist();
  const at = { x: 0.5, y: 0.5 };
  const run = (pose, isOn, ms, fistOk = true, from = 0) => times(30, ms).map((t) => pf.update({ pose, palm: at, fistOk }, isOn, from + t)).filter(Boolean);
  assert.deepEqual(run("palm", false, 1200), ["on"]);
  assert.deepEqual(run("fist", true, 1200, false, 2000), [], "over a window with fist-crush on");
  assert.deepEqual(run("fist", true, 1200, true, 4000), ["off"]);
  assert.deepEqual(run("fist", false, 1200, true, 6000), [], "a fist while off does nothing");
  assert.deepEqual(run("palm", true, 1200, true, 8000), [], "a palm while on does nothing");
});
