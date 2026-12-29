// Hands on update: dictation by hand, coaching, the hints panel, the settings and the gesture list entries.
// Run: node --test tests/ui/handsPlusCoach.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { Coach, DictateHold, NearMiss, TIPS } from "../../src/lib/camera/handsplus/coach.ts";
import { hintLines } from "../../src/lib/camera/handsplus/hints.ts";
import { decodePlus, DEFAULT_PLUS, plusKey } from "../../src/lib/camera/handsplus/cfg.ts";
import { HANDS_DEFS, isHands, isMove, moveKey } from "../../src/lib/camera/handsplus/catalog.ts";
import { validAction } from "../../src/lib/camera/gestureCfg.ts";
import { times } from "../fixtures/hands-plus.mjs";

for (const fps of [30, 60]) {
  test(`dictation: the L held starts, letting go stops; a flicker of L does nothing (${fps} fps)`, () => {
    const d = new DictateHold();
    const evs = [];
    for (const t of times(fps, 300)) evs.push(d.update("L", t));
    assert.deepEqual(evs.filter(Boolean), [], "300 ms is not enough");
    for (const t of times(fps, 2000)) evs.push(d.update("L", 300 + t));
    assert.equal(d.listening, true);
    // One odd reading mid-sentence keeps listening.
    evs.push(d.update("other", 2350));
    assert.equal(d.listening, true);
    for (const t of times(fps, 500)) evs.push(d.update("point", 2400 + t));
    assert.deepEqual(evs.filter(Boolean), ["start", "stop"]);
    const g = new DictateHold();
    g.update("L", 0);
    g.update("L", 500);
    assert.equal(g.update(null, 800), null, "the hand leaving waits a little longer");
    assert.equal(g.update(null, 1500), "stop");
  });
}

test("coaching: three of the same trouble gives one tip, then quiet for a while, at most twice each", () => {
  const c = new Coach();
  assert.equal(c.note("near", 0), null);
  assert.equal(c.note("near", 1000), null);
  assert.equal(c.note("near", 2000), TIPS.near);
  for (let t = 3000; t < 9000; t += 1000) assert.equal(c.note("near", t), null, "rate-limited");
  assert.equal([0, 1, 2].map((i) => c.note("fast", 100_000 + i)).pop(), TIPS.fast);
  let said = 0;
  for (let k = 0; k < 10; k++) for (let i = 0; i < 3; i++) said += c.note("near", 200_000 + k * 100_000 + i) ? 1 : 0;
  assert.equal(said, 1, "a tip is said twice a session at most");
  const n = new NearMiss();
  const seq = [0.6, 0.45, 0.3, 0.3, 0.45, 0.6].map((g) => n.update(g, 0.24, 0.4, false));
  assert.deepEqual(seq, [false, false, false, false, true, false]);
  const real = [0.6, 0.3, 0.1, 0.6].map((g) => n.update(g, 0.24, 0.4, g < 0.24));
  assert.ok(real.every((x) => !x), "a pinch that closed is no near miss");
});

test("hints: what the hands can do now, five lines at most", () => {
  const base = { mode: "screen", holding: false, hands: 1, altOpen: false, listening: false, zooming: false, lost: false, crush: true };
  const idle = hintLines(base, DEFAULT_PLUS);
  assert.ok(idle.length <= 5 && idle[0].startsWith("Pinch: grab or click"));
  assert.ok(idle.some((l) => l.includes("off a window")), "the stop fist's rule is shown");
  assert.match(hintLines({ ...base, holding: true }, DEFAULT_PLUS)[0], /Flick up/);
  assert.ok(hintLines({ ...base, hands: 2 }, DEFAULT_PLUS).some((l) => l.includes("copy")));
  assert.match(hintLines({ ...base, lost: true }, DEFAULT_PLUS)[0], /Hand lost/);
  assert.match(hintLines({ ...base, mode: "mouse" }, DEFAULT_PLUS).at(-1), /^Fist 1 s: stop$/);
  const off = hintLines(base, { ...DEFAULT_PLUS, airTap: false, right: false, scroll: false, desktops: false, altTab: false, media: false, dictate: false, fistOff: false });
  assert.deepEqual(off, ["Pinch: grab or click"]);
});

test("settings: defaults, flags, keys and the mode the palm starts", () => {
  assert.deepEqual(decodePlus({}), DEFAULT_PLUS);
  const c = decodePlus({ [plusKey("airTap")]: "0", [plusKey("palmStarts")]: "mouse", [plusKey("rotCw")]: "Ctrl+]", [plusKey("rotCcw")]: "" });
  assert.equal(c.airTap, false);
  assert.equal(c.palmStarts, "mouse");
  assert.equal(c.rotCw, DEFAULT_PLUS.rotCw, "a bad key combo keeps the default");
  assert.equal(c.rotCcw, "", "empty turns that rotate off");
  assert.equal(plusKey("hints"), "camera.handsPlus.hints");
});

test("gesture list entries: ids, defaults the gesture manager accepts, moves", () => {
  for (const d of HANDS_DEFS) {
    assert.ok(isHands(d.id) && d.id.length <= 80, d.id);
    assert.ok(validAction(d.action), `${d.id}: ${d.action}`);
  }
  assert.equal(moveKey("big-circle"), "hands:move:big-circle");
  assert.ok(isMove(moveKey("x")) && isHands(moveKey("x")));
  assert.equal(new Set(HANDS_DEFS.map((d) => d.id)).size, HANDS_DEFS.length);
});
