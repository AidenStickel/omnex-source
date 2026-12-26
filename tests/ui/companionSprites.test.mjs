// Companion sprites: the hand-drawn data is sound (every grid rectangular, every pixel in its palette), every
// character draws every state, the pixel buffer's hit test sees only opaque pixels, sizes give whole scales.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHARACTERS, CHARACTER_IDS, character } from "../../src/lib/companion/characters.ts";
import { CompanionEngine } from "../../src/lib/companion/engine.ts";
import { compose, PixelBuffer, rotate, STAGE, makeInk } from "../../src/lib/companion/pixels.ts";
import { ALL_STATES } from "../../src/lib/companion/state.ts";
import { EYES, MOUTHS } from "../../src/lib/companion/faceKit.ts";
import { FX_PALETTE, GLYPHS } from "../../src/lib/companion/fx.ts";
import { COMPANION_DEFAULTS, decodeCompanion, scaleFor } from "../../src/lib/companion/settings.ts";

const rigIn = (state, t = 300) => ({ state, t, clock: t + 1000, level: 0.5, look: { x: 0, y: 0 }, aim: { x: 1, y: -0.3 }, vx: 200, vy: 0, facing: 1, mood: "neutral", gestureT: -1, gesture: "none", grounded: true });

test("only CRT Bot is there (owner, 2026-12-26), and old saved characters load as CRT Bot", () => {
  assert.deepEqual(CHARACTER_IDS, ["crt"]);
  for (const id of CHARACTER_IDS) assert.ok(CHARACTERS[id].wakeNames.length >= 1, id);
  for (const old of ["vio", "axolotl", "cube", undefined, "nobody"]) assert.equal(character(old).id, "crt", String(old));
  for (const old of ["vio", "axolotl", "cube"]) assert.equal(decodeCompanion({ "companion.character": old }).character, "crt", old);
  assert.equal(COMPANION_DEFAULTS.character, "crt");
  const e = new CompanionEngine("vio", 12);
  assert.equal(e.char.id, "crt", "an engine started with an old id draws CRT Bot");
  assert.ok(e.frame(0, true));
});

test("every grid is rectangular and uses only its palette's letters", () => {
  for (const id of CHARACTER_IDS) {
    const c = CHARACTERS[id];
    for (const [name, g] of Object.entries(c.grids())) {
      assert.ok(g.length > 0, `${id} ${name} empty`);
      const w = g[0].length;
      g.forEach((row, j) => assert.equal(row.length, w, `${id} ${name} row ${j}`));
      for (const ch of g.join("")) if (ch !== ".") assert.ok(ch in c.palette || ch in FX_PALETTE, `${id} ${name}: "${ch}" not in the palette`);
    }
  }
  const kit = [...Object.values(EYES).map((e) => e.g), ...Object.values(MOUTHS), ...Object.values(GLYPHS)];
  for (const g of kit) g.forEach((row) => assert.equal(row.length, g[0].length));
});

test("every character draws every state, inside the stage, with something on it", () => {
  const buf = new PixelBuffer(STAGE, STAGE);
  for (const id of CHARACTER_IDS)
    for (const st of ALL_STATES)
      for (const t of [0, 450, 1300]) {
        compose(buf, CHARACTERS[id].rig(rigIn(st, t)));
        assert.ok(buf.count() > 120, `${id} ${st} at ${t} ms drew ${buf.count()} pixels`);
        const b = buf.bounds();
        assert.ok(b && b.y + b.h <= STAGE && b.x >= 0, `${id} ${st} inside the stage`);
      }
});

test("hit test: opaque pixels only", () => {
  const ink = makeInk({ a: "#ff0000", h: "#00ff0010" });
  const buf = new PixelBuffer(10, 10);
  buf.blit(["aa", "aa"], ink, 4, 4);
  buf.blit(["h"], ink, 0, 0);
  assert.equal(buf.solid(4.5, 4.5), true);
  assert.equal(buf.solid(2, 2), false);
  assert.equal(buf.solid(0, 0), false, "an almost clear pixel doesn't catch clicks");
  assert.equal(buf.solid(3, 3, 1), true, "one cell of slack");
});

test("quarter turns keep every pixel", () => {
  const ink = makeInk({ a: "#ff0000" });
  const buf = new PixelBuffer(16, 16);
  buf.blit(["aaa", "a..", "a.."], ink, 6, 6);
  const r = rotate(buf, Math.PI / 2, 8, 8);
  assert.equal(r.count(), buf.count());
});

test("sizes 48–256 give whole scales 2–10 (default 96 → 4)", () => {
  assert.equal(scaleFor(48), 2);
  assert.equal(scaleFor(96), 4);
  assert.equal(scaleFor(256), 10);
  for (let s = 48; s <= 256; s += 8) assert.ok(Number.isInteger(scaleFor(s)));
});
