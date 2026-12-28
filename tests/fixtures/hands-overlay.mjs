// Runs the real overlay script (public/hand-screen-overlay.js) with a fake page and a fake clock, so the replays can
// see what it draws on every screen refresh. Made-up hands only.
import fs from "node:fs";
import vm from "node:vm";

export const OVERLAY = new URL("../../public/hand-screen-overlay.js", import.meta.url);

export function loadOverlay(source = fs.readFileSync(OVERLAY, "utf8")) {
  let now = 0;
  let queued = null;
  const drawn = { joints: [], rects: [], texts: [], dashes: [] };
  const ctx = new Proxy(
    {
      arc: (x, y, r) => void (r < 5 && drawn.joints.push({ x, y })),
      fillText: (text) => void drawn.texts.push(text),
      setLineDash: (d) => void drawn.dashes.push(d.join()),
      strokeRect: (x, y, w, h) => void drawn.rects.push({ x, y, w, h }),
    },
    { get: (t, k) => (k in t ? t[k] : () => {}), set: () => true },
  );
  const el = () => ({ style: {}, textContent: "", getContext: () => ctx });
  const els = { c: el(), card: el(), left: el(), meter: el() };
  const window = { innerWidth: 1000, innerHeight: 1000, devicePixelRatio: 1, addEventListener: () => {} };
  vm.runInNewContext(source, {
    window,
    document: { getElementById: (id) => els[id] },
    performance: { now: () => now },
    requestAnimationFrame: (f) => ((queued = f), 1),
  });
  return {
    els,
    /** A frame from the main window at `t` ms. */
    send(t, state) {
      now = t;
      window.hs(state);
    },
    /** One screen refresh at `t`: what was drawn (null: nothing was asked to be redrawn). */
    refresh(t) {
      now = t;
      const f = queued;
      if (!f) return null;
      queued = null;
      drawn.joints.length = 0;
      drawn.rects.length = 0;
      drawn.texts.length = 0;
      drawn.dashes.length = 0;
      f(t);
      return { joints: drawn.joints.slice(), rects: drawn.rects.slice(), texts: drawn.texts.slice(), dashes: drawn.dashes.slice() };
    },
  };
}

/** A hand moving right at `speed` px/s from x = 100 until `stopMs`, sent at `hz` checks a second, seen on a
 *  `screenHz` screen. Returns how far the drawn joint 0 is behind (mean, ms), how uneven its steps are (standard
 *  deviation over mean while moving) and the furthest it went past the stopping place (px). */
export function replayDraw({ speed = 600, stopMs = 1000, hz = 30, screenHz = 60, source } = {}) {
  const o = loadOverlay(source);
  const at = (t) => 100 + (speed * Math.min(t, stopMs)) / 1000;
  const pts = (x) => Array.from({ length: 42 }, (_, i) => (i % 2 ? 0.5 : x / 1000));
  let next = 0;
  let x = at(0);
  let prev = null;
  let over = 0;
  let lagSum = 0;
  let n = 0;
  const steps = [];
  for (let k = 0; k * (1000 / screenHz) <= stopMs + 300; k++) {
    const t = k * (1000 / screenHz) + 1;
    while (next <= t) {
      o.send(next, { h: [{ i: 1, p: pts(at(next)), s: "grab" }], w: [], c: null, n: 0 });
      next += 1000 / hz;
    }
    const d = o.refresh(t);
    if (d?.joints.length) x = d.joints[0].x;
    over = Math.max(over, x - at(stopMs));
    if (t > 300 && t < stopMs) {
      lagSum += ((at(t) - x) / speed) * 1000;
      n++;
      if (prev !== null) steps.push(x - prev);
    }
    prev = x;
  }
  const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
  const sd = Math.sqrt(steps.reduce((a, b) => a + (b - mean) ** 2, 0) / steps.length);
  return { lagMs: +(lagSum / n).toFixed(1), uneven: +(sd / mean).toFixed(2), overshootPx: +over.toFixed(1), endGap: +(at(stopMs) - x).toFixed(1) };
}
