// Camera scanning math: corner order, the homography, the warp and finding a page. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyH, findPage, homography, orderCorners, otsu, pageSize, shoelace, solve, toGray, warp } from "../../src/lib/camera/scan.ts";

const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

test("corners come back in reading order whatever order they're found in", () => {
  const tl = { x: 10, y: 12 };
  const tr = { x: 90, y: 8 };
  const br = { x: 95, y: 80 };
  const bl = { x: 5, y: 85 };
  for (const order of [[tl, tr, br, bl], [br, bl, tl, tr], [tr, bl, br, tl], [bl, br, tr, tl]]) assert.deepEqual(orderCorners(order), [tl, tr, br, bl]);
  assert.throws(() => orderCorners([tl, tr, br]));
});

test("linear solve and the homography map each corner onto the rectangle", () => {
  assert.deepEqual(solve([[2, 0], [0, 4]], [2, 8]), [1, 2]);
  assert.equal(solve([[1, 2], [2, 4]], [1, 2]), null);
  const from = [{ x: 10, y: 12 }, { x: 90, y: 8 }, { x: 95, y: 80 }, { x: 5, y: 85 }];
  const to = [{ x: 0, y: 0 }, { x: 199, y: 0 }, { x: 199, y: 299 }, { x: 0, y: 299 }];
  const h = homography(from, to);
  for (let i = 0; i < 4; i++) {
    const p = applyH(h, from[i].x, from[i].y);
    assert.ok(near(p.x, to[i].x, 1e-6) && near(p.y, to[i].y, 1e-6), `corner ${i}`);
  }
  // Straight lines stay straight: the middle of the top edge maps onto the top edge.
  const mid = applyH(h, 50, 10);
  assert.ok(near(mid.y, 0, 1e-6));
});

test("page size: the longer of each pair of sides, capped", () => {
  assert.deepEqual(pageSize([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 140 }, { x: 0, y: 150 }]), { w: 100, h: 150 });
  assert.deepEqual(pageSize([{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 2000 }, { x: 0, y: 2000 }], 1000), { w: 1000, h: 500 });
});

/** A dark 120×90 picture with a bright tilted page; inside the page a dark dot near its top-left corner. */
function picture() {
  const w = 120;
  const h = 90;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const quad = [{ x: 30, y: 15 }, { x: 95, y: 20 }, { x: 90, y: 75 }, { x: 25, y: 70 }];
  const inside = (x, y) => {
    for (let i = 0; i < 4; i++) {
      const a = quad[i];
      const b = quad[(i + 1) % 4];
      if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) return false;
    }
    return true;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      let v = inside(x, y) ? 235 : 30;
      if (Math.hypot(x - 36, y - 22) < 2.5) v = 0;
      rgba[o] = rgba[o + 1] = rgba[o + 2] = v;
      rgba[o + 3] = 255;
    }
  return { w, h, rgba, quad };
}

test("finding the page: a bright four-cornered shape, corners within two pixels", () => {
  const p = picture();
  const gray = toGray(p.rgba, p.w, p.h);
  const t = otsu(gray);
  assert.ok(t >= 30 && t < 235, `threshold ${t}`);
  const c = findPage(gray, p.w, p.h);
  assert.ok(c, "page found");
  for (let i = 0; i < 4; i++) assert.ok(Math.hypot(c[i].x - p.quad[i].x, c[i].y - p.quad[i].y) <= 2.5, `corner ${i}: ${JSON.stringify(c[i])} vs ${JSON.stringify(p.quad[i])}`);
  assert.equal(findPage(new Uint8Array(100 * 80).fill(20), 100, 80), null, "an empty dark picture has no page");
  assert.ok(shoelace(c) > 0);
});

test("the warp straightens the page: bright everywhere, the dot ends up near the top-left", () => {
  const p = picture();
  const out = warp(p.rgba, p.w, p.h, p.quad, 65, 55);
  let bright = 0;
  let darkAt = null;
  for (let y = 0; y < 55; y++)
    for (let x = 0; x < 65; x++) {
      const v = out[(y * 65 + x) * 4];
      if (v > 200) bright++;
      if (v < 60 && !darkAt) darkAt = { x, y };
    }
  assert.ok(bright / (65 * 55) > 0.9, `mostly page: ${bright}`);
  assert.ok(darkAt && darkAt.x < 15 && darkAt.y < 12, `dot near the top-left: ${JSON.stringify(darkAt)}`);
  assert.equal(out[3], 255, "opaque");
});
