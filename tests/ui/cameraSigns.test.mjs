// Camera Part 3 hand signs with synthetic hands (no camera, no model). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { CountTracker, fingerCount, playerOf, rpsOf, signOf, SignTracker, totalFingers, twoHandSign } from "../../src/lib/camera/signs.ts";

const S = 0.1;
/** A hand: `fingers` = which of index, middle, ring, pinky are up; `thumb` = "out" | "tucked" | "up" | "down" | "touch". */
function hand({ fingers = [0, 0, 0, 0], thumb = "tucked", cx = 0.5, cy = 0.5 } = {}) {
  const h = new Array(21);
  h[0] = { x: cx, y: cy + S };
  const knX = [cx - 0.03, cx - 0.01, cx + 0.01, cx + 0.03];
  fingers.forEach((up, i) => {
    const x = knX[i];
    const b = 5 + i * 4;
    h[b] = { x, y: cy };
    if (up) {
      h[b + 1] = { x, y: cy - 0.4 * S };
      h[b + 2] = { x, y: cy - 0.65 * S };
      h[b + 3] = { x, y: cy - 0.9 * S };
    } else {
      h[b + 1] = { x, y: cy - 0.3 * S };
      h[b + 2] = { x: x + 0.005, y: cy - 0.1 * S };
      h[b + 3] = { x, y: cy + 0.2 * S };
    }
  });
  const tips = { out: { x: cx - 0.12, y: cy + 0.1 * S }, tucked: { x: cx - 0.02, y: cy + 0.1 * S }, up: { x: cx - 0.05, y: cy - 0.8 * S }, down: { x: cx - 0.05, y: cy + 0.8 * S }, touch: { ...h[8] } };
  const tip = tips[thumb];
  h[1] = { x: cx - 0.04, y: cy + 0.7 * S };
  h[2] = { x: cx - 0.06, y: cy + 0.4 * S };
  h[3] = { x: (h[2].x + tip.x) / 2, y: (h[2].y + tip.y) / 2 };
  h[4] = tip;
  return h;
}

test("signs: rock, paper, scissors and the rest", () => {
  assert.equal(signOf(hand()), "fist");
  assert.equal(signOf(hand({ fingers: [1, 1, 1, 1], thumb: "out" })), "palm");
  assert.equal(signOf(hand({ fingers: [1, 1, 0, 0] })), "peace");
  assert.equal(signOf(hand({ fingers: [1, 0, 0, 1] })), "rockOn");
  assert.equal(signOf(hand({ fingers: [1, 0, 0, 0] })), "point");
  assert.equal(signOf(hand({ fingers: [1, 1, 1, 0] })), "three");
  assert.equal(signOf(hand({ thumb: "up" })), "thumbsUp");
  assert.equal(signOf(hand({ thumb: "down" })), "thumbsDown");
  assert.equal(signOf([]), "other");
  assert.equal(rpsOf("fist"), "rock");
  assert.equal(rpsOf("palm"), "paper");
  assert.equal(rpsOf("peace"), "scissors");
  assert.equal(rpsOf("thumbsUp"), null);
});

test("signs: OK and pinch touch the thumb to the index tip", () => {
  const ok = hand({ fingers: [0, 1, 1, 1] });
  ok[8] = { x: 0.46, y: 0.5 - 0.3 * S };
  ok[4] = { x: 0.465, y: 0.5 - 0.28 * S };
  assert.equal(signOf(ok), "ok");
  const pinch = hand({ fingers: [0, 0, 0, 0] });
  pinch[8] = { x: 0.46, y: 0.5 - 0.3 * S };
  pinch[4] = { x: 0.465, y: 0.5 - 0.28 * S };
  assert.equal(signOf(pinch), "pinch");
});

test("finger counts: one hand 0–5, two hands up to 10", () => {
  assert.equal(fingerCount(hand()), 0);
  assert.equal(fingerCount(hand({ fingers: [1, 0, 0, 0] })), 1);
  assert.equal(fingerCount(hand({ fingers: [1, 1, 1, 0] })), 3);
  assert.equal(fingerCount(hand({ fingers: [1, 1, 1, 1], thumb: "out" })), 5);
  assert.equal(totalFingers([hand({ fingers: [1, 1, 1, 1], thumb: "out" }), hand({ fingers: [1, 1, 0, 0], cx: 0.2 })]), 7);
  assert.equal(totalFingers([hand({ fingers: [1, 1, 1, 1], thumb: "out" }), hand({ fingers: [1, 1, 1, 1], thumb: "out", cx: 0.2 })]), 10);
});

test("heart hands: index tips together above, thumb tips together below", () => {
  const a = hand({ fingers: [1, 0, 0, 0], cx: 0.45 });
  const b = hand({ fingers: [1, 0, 0, 0], cx: 0.55 });
  a[8] = { x: 0.5, y: 0.4 };
  b[8] = { x: 0.505, y: 0.4 };
  a[4] = { x: 0.5, y: 0.55 };
  b[4] = { x: 0.505, y: 0.55 };
  assert.equal(twoHandSign(a, b), "heart");
  assert.equal(twoHandSign(a, hand({ cx: 0.8 })), null);
  assert.equal(twoHandSign(a, null), null);
});

test("two players: the hand on the picture's right is player 1", () => {
  assert.equal(playerOf(hand({ cx: 0.75 })), 1);
  assert.equal(playerOf(hand({ cx: 0.25 })), 2);
});

test("sign tracker: fires once a sign is held, once until it changes; majority for a quick throw", () => {
  const t = new SignTracker(400);
  const peace = hand({ fingers: [1, 1, 0, 0] });
  const out = [];
  for (let at = 0; at <= 1000; at += 50) {
    const s = t.update(peace, at);
    if (s) out.push(s);
  }
  assert.deepEqual(out, ["peace"]);
  assert.equal(t.steady(1000), "peace");
  assert.equal(t.majority(1000), "peace");
  assert.equal(t.update(null, 1050), null);
  assert.equal(t.steady(1100), null);
});

test("count tracker: a steady two-hand count", () => {
  const c = new CountTracker(500);
  let got = null;
  for (let at = 0; at <= 700; at += 50) got = c.update([hand({ fingers: [1, 1, 1, 0] }), hand({ fingers: [1, 1, 0, 0], cx: 0.2 })], at) ?? got;
  assert.equal(got, 5);
  assert.equal(c.update([], 800), null);
});
