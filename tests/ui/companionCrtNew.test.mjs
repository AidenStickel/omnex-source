// CRT Bot's 30 extra animations: every frame is sound (rectangular grids, every letter inked, nothing cut off the
// stage), each one is its own animation, every one-shot hands back to idle, "typing" is a base mode, and the
// other characters show their fallback state for an animation they don't draw. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHARACTERS, CHARACTER_IDS } from "../../src/lib/companion/characters.ts";
import { compose, PixelBuffer, STAGE, ANCHOR } from "../../src/lib/companion/pixels.ts";
import { ALL_STATES, ANIM_FALLBACK, ANIM_STATES, isAnim, SPECS, StateMachine } from "../../src/lib/companion/state.ts";
import { CompanionEngine } from "../../src/lib/companion/engine.ts";

const rigIn = (state, t = 300, facing = 1) => ({ state, t, clock: t + 1000, level: 0.5, look: { x: 0, y: 0 }, aim: { x: 1, y: -0.3 }, vx: 0, vy: 0, facing, mood: "neutral", gestureT: -1, gesture: "none", grounded: true });
const crt = CHARACTERS.crt;
const dur = (c, s) => c.durations?.[s] ?? SPECS[s].dur ?? 3000;
const times = (s) => Array.from({ length: 13 }, (_, k) => Math.round((k / 12) * dur(crt, s)));

test("30 unique extra animations, each with a spec and a fallback every character has", () => {
  assert.equal(ANIM_STATES.length, 30);
  assert.equal(new Set(ANIM_STATES).size, 30);
  for (const a of ANIM_STATES) {
    assert.ok(SPECS[a], `${a} has a spec`);
    assert.ok(isAnim(a));
    const fb = ANIM_FALLBACK[a];
    assert.ok(ALL_STATES.includes(fb), `${a} falls back to a core state (${fb})`);
  }
  for (const s of ALL_STATES) assert.ok(!isAnim(s), `${s} is a core state`);
  assert.equal(SPECS.typing.kind, "base", "typing loops while a job runs");
});

test("CRT Bot draws every extra animation itself, and every one is in a context pool", () => {
  assert.deepEqual([...crt.anims].sort(), [...ANIM_STATES].sort());
  const pooled = new Set(Object.values(crt.pools).flat());
  for (const a of ANIM_STATES) assert.ok(pooled.has(a), `${a} is in a pool`);
  for (const a of pooled) assert.ok(isAnim(a), `${a} in a pool is an extra animation`);
});

test("every frame: rectangular grids, every letter inked, inside the stage, something drawn", () => {
  const buf = new PixelBuffer(STAGE, STAGE);
  for (const s of ANIM_STATES)
    for (const facing of [1, -1])
      for (const t of times(s)) {
        const pose = crt.rig(rigIn(s, t, facing));
        const dx = Math.round(pose.body.dx);
        const dy = Math.round(pose.body.dy);
        for (const [kind, list, ox, oy] of [["layer", pose.layers, dx, dy], ["fx", pose.fx, 0, 0]])
          for (const l of list) {
            const w = l.g[0].length;
            l.g.forEach((row, j) => assert.equal(row.length, w, `${s} ${kind} row ${j} at ${t} ms`));
            for (const ch of l.g.join("")) if (ch !== ".") assert.ok(l.ink.table[ch.charCodeAt(0)] !== 0, `${s} at ${t} ms: "${ch}" has no colour`);
            const x0 = ANCHOR.x + l.x + ox;
            const y0 = ANCHOR.y + l.y + oy;
            assert.ok(x0 >= 0 && y0 >= 0 && x0 + w <= STAGE && y0 + l.g.length <= STAGE, `${s} ${kind} at ${t} ms is cut off (${x0},${y0} ${w}x${l.g.length})`);
          }
        compose(buf, pose);
        assert.ok(buf.count() > 120, `${s} at ${t} ms drew ${buf.count()} pixels`);
      }
});

test("each animation is its own: no two look the same, none is just idle", () => {
  const buf = new PixelBuffer(STAGE, STAGE);
  const sig = (s) => {
    const parts = [];
    for (const t of times(s)) {
      compose(buf, crt.rig(rigIn(s, t)));
      let h = 0;
      for (const c of buf.px) h = (Math.imul(h, 31) + c) | 0;
      parts.push(h);
    }
    return parts.join(",");
  };
  const idle = sig("idle");
  const seen = new Map();
  for (const s of ANIM_STATES) {
    const k = sig(s);
    assert.notEqual(k, idle, `${s} differs from idle`);
    assert.ok(!seen.has(k), `${s} looks the same as ${seen.get(k)}`);
    seen.set(k, s);
    const frames = new Set(k.split(","));
    assert.ok(frames.size >= 4, `${s} has at least 4 distinct key frames (${frames.size})`);
  }
});

test("every one-shot plays and returns to idle; typing is a base mode that idle replaces", () => {
  for (const id of CHARACTER_IDS) {
    const c = CHARACTERS[id];
    for (const s of ANIM_STATES) {
      const sm = new StateMachine(c.durations);
      if (SPECS[s].kind === "base") {
        sm.setBase(s, 0);
        assert.equal(sm.cur, s);
        sm.update(60000);
        assert.equal(sm.cur, s, `${id} ${s} keeps going`);
        sm.setBase("idle", 60000);
        assert.equal(sm.cur, "idle");
        continue;
      }
      assert.ok(sm.play(s, 0), `${id} ${s} plays from idle`);
      assert.equal(sm.cur, s);
      sm.update(sm.dur(s) - 1);
      assert.equal(sm.cur, s, `${id} ${s} still playing`);
      sm.update(sm.dur(s));
      assert.equal(sm.cur, "idle", `${id} ${s} back to idle`);
    }
  }
});

test("CRT animation lengths are 1.5–4 s", () => {
  for (const s of ANIM_STATES) {
    const d = dur(crt, s);
    assert.ok(d >= 1500 && d <= 4000, `${s} lasts ${d} ms`);
  }
});

test("the engine plays every extra animation on CRT Bot and hands back to idle", () => {
  const e = new CompanionEngine("crt", 12);
  let now = 1000;
  for (const s of ANIM_STATES) {
    if (SPECS[s].kind === "base") continue;
    assert.ok(e.play(s, now), s);
    for (let k = 0; k <= 50; k++) e.frame(now + (k * dur(crt, s)) / 50, true);
    now += dur(crt, s) + 10;
    e.frame(now, true);
    assert.equal(e.sm.cur, "idle", `${s} → idle`);
  }
});

test("other characters show their fallback state for the extra animations (no crash, same picture)", () => {
  const a = new PixelBuffer(STAGE, STAGE);
  const b = new PixelBuffer(STAGE, STAGE);
  for (const id of CHARACTER_IDS) {
    if (id === "crt") continue;
    const c = CHARACTERS[id];
    assert.ok(!(c.anims ?? []).length, `${id} draws no extra animations yet`);
    for (const s of ANIM_STATES) {
      const fb = ANIM_FALLBACK[s];
      if (SPECS[s].kind === "oneshot" && SPECS[fb].kind === "oneshot") assert.equal(c.durations[s], c.durations[fb] ?? SPECS[fb].dur, `${id} ${s} lasts as long as ${fb}`);
      for (const t of [0, 400, 1200]) {
        compose(a, c.rig(rigIn(s, t)));
        compose(b, c.rig(rigIn(fb, t)));
        assert.ok(a.count() > 120, `${id} ${s} draws`);
        assert.deepEqual(a.px, b.px, `${id} ${s} looks like ${fb}`);
      }
    }
  }
});
