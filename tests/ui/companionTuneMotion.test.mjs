// Tune everything, movement / animation / brain / fun part: the animation lengths match the state machine, the
// defaults change nothing, and the owner's values apply live. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { setTuneValues, tuneDef, TUNABLES } from "../../src/lib/companion/tune.ts";
import { SPECS, StateMachine, durOf } from "../../src/lib/companion/state.ts";
import { FACTS, JOKES, guessStep } from "../../src/lib/companion/fun.ts";
import { modeLine } from "../../src/lib/companion/modes.ts";
import { step, throwSpeed, THROW_SPEED } from "../../src/lib/companion/physics.ts";
import { musicMove, poolSwap } from "../../src/lib/companion/pools.ts";
import { HoverTrack } from "../../src/lib/companion/interact.ts";
import { CompanionEngine } from "../../src/lib/companion/engine.ts";

test("every one-shot has a length tunable equal to its SPECS length (and nothing else does)", () => {
  for (const [id, spec] of Object.entries(SPECS)) {
    const d = tuneDef(`anim.ms.${id}`);
    if (spec.kind === "oneshot") assert.equal(d?.default, spec.dur, id);
    else assert.equal(d, undefined, id);
  }
  const ms = TUNABLES.filter((d) => d.key.startsWith("anim.ms."));
  assert.equal(ms.length, Object.values(SPECS).filter((s) => s.kind === "oneshot").length);
  for (const d of TUNABLES) if (d.type === "slider") assert.ok(d.default >= d.min && d.default <= d.max, d.key);
});

test("lengths: unchanged at the defaults, divided by the speed, scaled by the owner's length", () => {
  setTuneValues({});
  const sm = new StateMachine({ rare1: 3000 });
  assert.equal(sm.dur("happy"), 1700);
  assert.equal(sm.dur("rare1"), 3000, "a character's own length stays");
  setTuneValues({ "anim.speed": 2 });
  assert.equal(sm.dur("happy"), 850);
  setTuneValues({ "anim.ms.happy": 3400, "anim.ms.rare1": 5600 });
  assert.equal(durOf("happy"), 3400);
  assert.equal(sm.dur("rare1"), 6000, "the character's length stretches by the same amount");
  sm.play("happy", 0);
  sm.update(3000);
  assert.equal(sm.cur, "happy");
  sm.update(3400);
  assert.equal(sm.cur, "idle");
  setTuneValues({ "anim.speed": 2 });
  const e = new CompanionEngine("crt");
  e.frame(0, true);
  e.play("happy", 0);
  assert.equal(e.rigIn(500).t, 1000, "the drawing runs on the sped-up clock");
  setTuneValues({});
  assert.equal(e.rigIn(500).t, 500);
});

test("pokes, physics, pools and hover read their tunables live", () => {
  setTuneValues({ "anim.pokesDizzy": 2 });
  const sm = new StateMachine();
  assert.equal(sm.poke(0), "poke");
  assert.equal(sm.poke(100), "dizzy");
  setTuneValues({ "move.throwSpeed": 1200, "move.gravity": 1000 });
  assert.equal(THROW_SPEED, 700);
  assert.equal(throwSpeed(), 1200);
  const b = { x: 100, y: 100, vx: 0, vy: 0 };
  step(b, 0.02, { left: 0, right: 1000, top: 0, floor: 900 }, 10, 10);
  assert.equal(b.vy, 20, "the owner's gravity");
  setTuneValues({ "anim.swap.happy": 0 });
  assert.equal(poolSwap("happy", { cheer: ["victory"] }, () => 0), "happy");
  setTuneValues({ "music.noRepeat": false });
  assert.equal(musicMove(112, { music: ["a", "b"] }, 1000, 0, () => 0, "a"), "a");
  setTuneValues({ "fun.poseMs": 1000 });
  const h = new HoverTrack();
  h.feed(true, 0, 0, 0);
  assert.equal(h.feed(true, 0, 0, 1000), "pose");
  setTuneValues({});
});

test("lines: the owner's jokes, game lines and mode lines replace the built-in ones live", () => {
  const n = JOKES.length;
  setTuneValues({ "fun.jokes": ["Only this joke, nothing else."], "fun.guess.won": ["Yes, {guess} in {tries}."], "fun.mode.partyLong": ["Dance! {end}"] });
  assert.deepEqual(JOKES, ["Only this joke, nothing else."]);
  assert.ok(FACTS.length > 10);
  assert.equal(guessStep(5, 5, 1).say, "Yes, 5 in 2 tries.");
  assert.equal(modeLine("party", "").long, "Dance! Say “stop party mode” to end it.");
  setTuneValues({});
  assert.equal(JOKES.length, n);
  assert.equal(modeLine("party", "").long, "Party mode: I'll dance to your music. Say “stop party mode” to end it.");
});
