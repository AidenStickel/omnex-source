// Camera Part 4: the $Q air-drawing recognizer on synthetic noisy drawings: every shape, digit and print letter
// (capital and lowercase), turned, stretched, slanted, shaky, with hooks where the pen went down late or lifted
// late, strokes in any order and direction. Pins an accuracy floor per set. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { cloudFromFlat, flatOf, makeCloud, recognizeQ, resampleStrokes } from "../../src/lib/camera/track/dollarQ.ts";
import { GLYPHS, MODE_SETS, sameGlyph } from "../../src/lib/camera/track/glyphs.ts";
import { matchesTarget, recognize, setUserClouds, templatesFor } from "../../src/lib/camera/games/airDraw.ts";
import { seeded } from "../../src/lib/camera/track/synthHand.ts";

/** A drawing of a glyph the way a person might draw it in the air. */
export function wobbly(strokes, rnd, k = 1) {
  const r = (a) => (rnd() - 0.5) * 2 * a * k;
  const rot = r(0.17);
  const sx = 1 + r(0.15);
  const sy = 1 + r(0.15);
  const sh = r(0.12);
  const size = 0.15 + rnd() * 0.25;
  const ox = 0.2 + rnd() * 0.4;
  const oy = 0.2 + rnd() * 0.4;
  const ph = rnd() * 6;
  const order = strokes.map((s, i) => ({ s, k: rnd() + (i === 0 ? 0 : 0) })).sort((a, b) => a.k - b.k).map((x) => (rnd() < 0.5 ? [...x.s].reverse() : x.s));
  return order.map((s) => {
    // Dense points along the stroke at an uneven speed.
    const pts = [];
    for (let i = 0; i < s.length - 1; i++) {
      const a = s[i];
      const b = s[i + 1];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(1, Math.round(d / (0.02 + rnd() * 0.03)));
      for (let j = 0; j < n; j++) pts.push({ x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n });
    }
    pts.push(s[s.length - 1]);
    // Hooks: the pen went down a little early or lifted a little late.
    if (rnd() < 0.3) {
      const p = pts[0];
      pts.unshift({ x: p.x + r(0.06), y: p.y + r(0.06) });
    }
    if (rnd() < 0.3) {
      const p = pts[pts.length - 1];
      pts.push({ x: p.x + r(0.06), y: p.y + r(0.06) });
    }
    return pts.map((p, i) => {
      const x0 = (p.x - 0.5) * sx + sh * (p.y - 0.5);
      const y0 = (p.y - 0.5) * sy;
      const x1 = x0 * Math.cos(rot) - y0 * Math.sin(rot);
      const y1 = x0 * Math.sin(rot) + y0 * Math.cos(rot);
      const wob = 0.015 * k;
      return { x: ox + size * (x1 + wob * Math.sin(ph + i * 0.35) + r(0.012)), y: oy + size * (y1 + wob * Math.cos(ph + i * 0.27) + r(0.012)) };
    });
  });
}

function accuracy(set, mode, tries = 6, seed = 1, strict = false) {
  const rnd = seeded(seed);
  const glyphs = GLYPHS.filter((g) => g.set === set);
  let ok = 0;
  let n = 0;
  const miss = new Map();
  const temps = templatesFor(mode);
  for (const g of glyphs) {
    for (let t = 0; t < tries; t++) {
      const top = recognize(wobbly(g.strokes, rnd), mode, temps);
      n++;
      const got = top[0]?.name;
      if (got && (strict ? got === g.name : sameGlyph(got, g.name))) ok++;
      else miss.set(`${g.name}→${got}`, (miss.get(`${g.name}→${got}`) ?? 0) + 1);
    }
  }
  return { acc: ok / n, n, miss: [...miss.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8) };
}

test("$Q matches a template with itself and ignores stroke order and direction", () => {
  const x1 = makeCloud("x", [[{ x: 0, y: 0 }, { x: 1, y: 1 }], [{ x: 1, y: 0 }, { x: 0, y: 1 }]]);
  const x2 = makeCloud("x?", [[{ x: 0, y: 1 }, { x: 1, y: 0 }], [{ x: 1, y: 1 }, { x: 0, y: 0 }]]);
  const plus = makeCloud("plus", [[{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }], [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }]]);
  const r = recognizeQ(x2, [x1, plus]);
  assert.equal(r[0].name, "x");
  assert.ok(r[0].score > 0.9, `score ${r[0].score}`);
  assert.equal(resampleStrokes([[{ x: 0, y: 0 }, { x: 1, y: 0 }], [{ x: 0, y: 1 }, { x: 1, y: 1 }]], 32).length, 32);
  // Saved and loaded back, a cloud still matches.
  const back = cloudFromFlat("x", flatOf(x1));
  assert.equal(recognizeQ(x2, [back, plus])[0].name, "x");
});

const report = {};
test("shapes: a high rate on noisy synthetic drawings", () => {
  const r = accuracy("shapes", "shapes", 10, 11);
  report.shapes = r.acc;
  assert.ok(r.acc >= 0.96, `shapes ${r.acc.toFixed(3)} misses ${JSON.stringify(r.miss)}`);
});

test("digits 0–9: a high rate on noisy synthetic drawings", () => {
  const r = accuracy("digits", "shapes", 10, 12);
  report.digits = r.acc;
  assert.ok(r.acc >= 0.95, `digits ${r.acc.toFixed(3)} misses ${JSON.stringify(r.miss)}`);
});

test("capital letters A–Z", () => {
  const r = accuracy("upper", "letters", 8, 13);
  report.upper = r.acc;
  assert.ok(r.acc >= 0.92, `capitals ${r.acc.toFixed(3)} misses ${JSON.stringify(r.miss)}`);
});

test("lowercase letters a–z", () => {
  const r = accuracy("lower", "letters", 8, 14);
  report.lower = r.acc;
  assert.ok(r.acc >= 0.92, `lowercase ${r.acc.toFixed(3)} misses ${JSON.stringify(r.miss)}`);
});

test("air commands", () => {
  const r = accuracy("commands", "commands", 12, 15, true);
  report.commands = r.acc;
  assert.ok(r.acc >= 0.97, `commands ${r.acc.toFixed(3)} misses ${JSON.stringify(r.miss)}`);
  console.log("recognizer accuracy", JSON.stringify(Object.fromEntries(Object.entries(report).map(([k, v]) => [k, Math.round(v * 1000) / 10]))));
});

test("your own template wins for your style, and the target check allows look-alikes", () => {
  // Someone who draws their 4 as a closed triangle with a tail: unknown to the built-ins at first.
  const odd = [[{ x: 0.7, y: 1 }, { x: 0.7, y: 0 }, { x: 0, y: 0.6 }, { x: 1, y: 0.6 }, { x: 0.7, y: 0 }]];
  const rnd = seeded(3);
  setUserClouds([{ cloud: makeCloud("4", odd, true), modes: ["shapes"] }]);
  let ok = 0;
  for (let i = 0; i < 10; i++) if (recognize(wobbly(odd, rnd), "shapes")[0]?.name === "4") ok++;
  setUserClouds([]);
  assert.ok(ok >= 9, `own template ${ok}/10`);
  assert.equal(matchesTarget([{ name: "o", score: 0.8 }, { name: "c", score: 0.6 }], "O"), true);
  assert.equal(matchesTarget([{ name: "A", score: 0.8 }, { name: "H", score: 0.3 }], "H"), false);
  assert.ok(MODE_SETS.letters.includes("lower"));
});

test("spoken corrections become labels", async () => {
  const { labelFromSpeech } = await import("../../src/lib/camera/games/airDraw.ts");
  assert.equal(labelFromSpeech("no, it's a B"), "B");
  assert.equal(labelFromSpeech("that was a lowercase g"), "g");
  assert.equal(labelFromSpeech("it was a heart"), "heart");
  assert.equal(labelFromSpeech("I wrote seven"), "7");
  assert.equal(labelFromSpeech("no it's a capital bee"), "B");
  assert.equal(labelFromSpeech("a b"), "B");
  assert.equal(labelFromSpeech("hello there my friend"), null);
});
