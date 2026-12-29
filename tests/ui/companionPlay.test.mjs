// Companion Part 1d, rough-handling reactions (spec "Rough-handling reactions"): the 5 patience stages, the 15 s
// cool-down, the three fed-up modes, making up, the other triggers, the light memory, the pixel effects, the toss
// game's scoring, the Part 1d voice commands and their plans, and the new settings.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { live } from "../../src/lib/companion/live.ts";
import { COMPANION_DEFAULTS, decodeCompanion } from "../../src/lib/companion/settings.ts";
import { plan1d, PART1D_OPS } from "../../src/lib/companion/plan1d.ts";
import {
  CALM_MS, DROP_HIT, FED_MS, HARD_HIT, KIND_LINES, MAKEUP_LINES, Patience, STAGE_ANIMS, STAGE_LINES, dayKey, decodeDay, encodeDay, tossLine,
} from "../../src/lib/companion/rough.ts";

installCompanion();
const op = (t) => {
  const m = matchCommand(t);
  const st = m?.steps?.[0] ?? m;
  return st?.action === "companion" ? [st.args.op, st.args.arg ?? ""] : null;
};

/** A throw at `t` and its landing 0.9 s later. Returns the landing's reaction. */
function throwLand(p, t, fedUp = "sulk", hit = 1000) {
  p.hit("throw", t, fedUp);
  return p.hit("land", t + 900, fedUp, hit);
}

test("five patience stages as throws repeat, then fed up", () => {
  const p = new Patience();
  const lines = [];
  let t = 1000;
  for (let i = 0; i < 5; i++, t += 3000) lines.push(throwLand(p, t));
  assert.deepEqual(lines.map((r) => r.line), [...STAGE_LINES]);
  assert.deepEqual(lines.map((r) => r.stage), [1, 2, 3, 4, 5]);
  assert.deepEqual(lines.map((r) => r.anim), STAGE_ANIMS, "CRT Bot's surprised, worried, facepalm, dizzy, glitch");
  assert.equal(lines[4].fedUp, "sulk");
  assert.deepEqual(lines.slice(0, 4).map((r) => r.fedUp), [null, null, null, null]);
  assert.equal(throwLand(p, t), null, "while fed up it ignores more rough handling");
});

test("patience refills about 15 s after the last rough handling", () => {
  const p = new Patience();
  throwLand(p, 0);
  throwLand(p, 3000);
  assert.equal(p.stage(3000 + CALM_MS - 100), 2, "not yet");
  assert.equal(p.stage(3000 + CALM_MS + 100), 0, "calm again");
  assert.equal(throwLand(p, 3000 + CALM_MS + 200).line, "Ouch!", "starts over at stage 1");
});

test("each fed-up mode lasts its time, then it forgives by itself (just wait)", () => {
  for (const mode of ["sulk", "storm", "pixel"]) {
    const p = new Patience();
    let t = 0;
    let r;
    for (let i = 0; i < 5; i++, t += 2000) r = throwLand(p, t, mode);
    assert.equal(r.fedUp, mode);
    const start = t - 2000 + 900;
    assert.equal(p.tick(start + FED_MS[mode] - 50), "", `${mode}: still fed up`);
    assert.ok(p.fx(start + 10).includes("steam"), "steam while fed up");
    assert.equal(p.tick(start + FED_MS[mode] + 50), MAKEUP_LINES.wait);
    assert.equal(p.fed, null);
    assert.equal(p.stage(start + FED_MS[mode] + 60), 0);
  }
  assert.deepEqual(FED_MS, { sulk: 30000, storm: 60000, pixel: 10000 });
});

test("making up: pet, sorry, a treat; nothing to forgive keeps a pet a pet", () => {
  for (const how of ["pet", "sorry", "treat"]) {
    const p = new Patience();
    for (let i = 0, t = 0; i < 5; i++, t += 2000) throwLand(p, t);
    assert.ok(p.fed);
    assert.equal(p.makeUp(how, 9500), MAKEUP_LINES[how]);
    assert.equal(p.fed, null);
    assert.equal(p.stage(9600), 0);
  }
  const calm = new Patience();
  assert.equal(calm.makeUp("pet", 0), "", "a normal pet");
  assert.equal(calm.makeUp("sorry", 0), "No worries, I'm fine!");
  assert.equal(calm.makeUp("treat", 0), "Yum! Thank you!");
  const one = new Patience();
  throwLand(one, 0);
  assert.equal(one.makeUp("sorry", 2000), MAKEUP_LINES.sorry, "one throw is enough to forgive");
});

test("the other triggers: drags, long drags, edges, poke spam, hard drops", () => {
  const p = new Patience();
  assert.equal(p.hit("drag", 0, "sulk").line, KIND_LINES.drag);
  assert.equal(p.hit("drag", 5000, "sulk"), null, "not every drag");
  const long = p.hit("dragLong", 6000, "sulk");
  assert.equal(long.line, "Put me down!");
  assert.equal(long.stage, 1, "a long carry counts");
  assert.equal(p.hit("edge", 7000, "sulk").line, "Boing!");
  assert.equal(p.hit("edge", 7500, "sulk"), null, "one boing per bounce burst");
  assert.equal(p.hit("poke", 8000, "sulk").line, "Stop poking me!");
  assert.equal(p.stage(8000), 2, "pokes build the same patience");
  const q = new Patience();
  assert.equal(q.hit("land", 0, "sulk", DROP_HIT - 1), null, "a soft drop is fine");
  const oof = q.hit("land", 100, "sulk", DROP_HIT + 10);
  assert.equal(oof.line, "Oof!");
  assert.equal(oof.stage, 1);
  // A landing right after a throw belongs to it: one strike, not two.
  const r = new Patience();
  r.hit("throw", 0, "sulk");
  r.hit("edge", 300, "sulk");
  r.hit("land", 800, "sulk", 1200);
  assert.equal(r.stage(900), 1);
  // At higher stages the stage line wins over the trigger's own line.
  const s = new Patience();
  throwLand(s, 0);
  throwLand(s, 2000);
  assert.equal(s.hit("poke", 4000, "sulk").line, "Seriously?!");
});

test("light memory: it jokes about today's throws; a new day starts over", () => {
  const p = new Patience();
  const d = new Date(2026, 11, 26, 15, 0, 0);
  let joke = "";
  for (let i = 1; i <= 12; i++) {
    const r = p.hit("throw", i * 20000, "sulk", 0, d);
    if (i === 12) joke = r.joke;
    p.hit("land", i * 20000 + 500, "sulk", 900);
  }
  assert.equal(joke, "You've thrown me 12 times today!");
  assert.equal(p.day.thrown, 12);
  assert.equal(encodeDay(p.day), "2026-12-26|12");
  assert.deepEqual(decodeDay("2026-12-26|12", "2026-12-26"), { d: "2026-12-26", thrown: 12 });
  assert.deepEqual(decodeDay("2026-12-25|40", "2026-12-26"), { d: "2026-12-26", thrown: 0 }, "no lasting grudge");
  assert.deepEqual(decodeDay("junk", "2026-12-26"), { d: "2026-12-26", thrown: 0 });
  assert.equal(dayKey(d), "2026-12-26");
});

test("effects: dizzy stars after hard throws, a bandage for a while, steam when fed up", () => {
  const p = new Patience();
  p.hit("throw", 0, "sulk");
  p.hit("land", 800, "sulk", HARD_HIT + 1);
  assert.ok(p.fx(900).includes("stars"));
  assert.ok(!p.fx(900 + 3000).includes("stars"), "the stars fade");
  throwLand(p, 3000);
  throwLand(p, 6000);
  assert.ok(p.fx(7000).includes("bandage"), "stage 3 earns a bandage");
  assert.ok(p.fx(7000 + 60000).includes("bandage"), "it stays a while");
  assert.ok(!p.fx(7000 + 100000).includes("bandage"));
  p.makeUp("sorry", 8000);
  assert.ok(p.fx(8100).includes("bandage"), "making up doesn't take the bandage off");
  assert.ok(!p.fx(8100).includes("steam"));
});

test("toss game: likes being thrown, cheers long throws, keeps the best distance, never fed up", () => {
  const p = new Patience();
  p.setToss(true);
  const dists = [300, 1200, 500, 1500, 100, 900, 700, 800, 600, 1000];
  for (let i = 0; i < dists.length; i++) {
    p.hit("throw", i * 2000, "storm");
    const r = p.hit("land", i * 2000 + 900, "storm", dists[i]);
    assert.equal(r.fedUp, null);
    assert.equal(r.stage, 0, "no patience used");
  }
  assert.equal(p.fed, null);
  assert.equal(p.toss.best, 1500);
  assert.equal(p.toss.throws, 10);
  assert.equal(p.hit("drag", 30000, "storm"), null, "no complaints about being carried");
  assert.deepEqual(tossLine(1300, 1000), { line: "New record! 1,300 px!", anim: "victory", record: true });
  assert.equal(tossLine(950, 2000).line, "Wheee! What a throw!");
  assert.equal(tossLine(450, 2000).line, "Nice one! Again!");
  assert.equal(tossLine(120, 2000).line, "Throw me farther!");
  assert.equal(tossLine(100, 0).record, false, "a tiny first toss isn't a record");
  p.setToss(false);
  assert.equal(throwLand(p, 60000).line, "Ouch!", "back to normal after the game");
});

test("Part 1d voice phrases; sorry and treats only while it's on", () => {
  live.on = false;
  assert.equal(op("sorry"), null, "sorry keeps no meaning while the companion is off");
  assert.equal(op("heres a treat"), null);
  live.on = true;
  const cases = {
    "sorry": ["makeup", "sorry"], "my bad": ["makeup", "sorry"], "bot im sorry": ["makeup", "sorry"], "heres a treat": ["makeup", "treat"],
    "lets play toss": ["toss", "on"], "stop playing toss": ["toss", "off"], "whats my best toss": ["toss", "best"],
    "how many times did i throw you today": ["roughcount", ""], "lets play tag": ["cursorgame", "tag"], "hide and seek": ["cursorgame", "seek"],
    "chase the laser": ["cursorgame", "laser"], "take a picture of you": ["photo", ""], "play with your yarn": ["toy", "yarn"], "play with your ball": ["toy", "ball"],
    "build your tower": ["blocks", ""], "knock down your tower": ["blocksclear", ""], "get rid of the blocks": ["blocksclear", ""], "show me your menu": ["radial", ""], "come to this screen": ["toscreen", ""], "stop commenting": ["comments", "off"],
    "comment more": ["comments", "more"], "peekaboo": ["peek", ""], "climb that window": ["climb", ""],
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(op(said), want, said);
  assert.notEqual(op("take a screenshot")?.[0], "photo", "screenshots keep their meaning");
  live.on = false;
});

test("Part 1d plans: what it says, which settings change, what the window does", () => {
  const S = { ...COMPANION_DEFAULTS, on: true };
  assert.deepEqual(plan1d("makeup", "sorry", S).tell, { op: "makeup", arg: "sorry:voice" });
  assert.equal(plan1d("makeup", "treat", S).say, "Yum! Thank you!");
  assert.equal(plan1d("toss", "best", { ...S, tossBest: 1234 }).say, "Your best toss is 1,234 px!");
  assert.match(plan1d("toss", "best", S).say, /No tosses yet/);
  const d = new Date(2026, 11, 26, 9);
  assert.equal(plan1d("roughcount", "", { ...S, roughDay: "2026-12-26|3" }, d).say, "You've thrown me 3 times today!");
  assert.match(plan1d("roughcount", "", { ...S, roughDay: "2026-12-25|9" }, d).say, /haven't thrown me/);
  assert.deepEqual(plan1d("comments", "off", { ...S, comments: 2 }).set, { comments: 0 });
  assert.deepEqual(plan1d("comments", "less", { ...S, comments: 2 }).set, { comments: 1 });
  assert.deepEqual(plan1d("comments", "more", { ...S, comments: 3 }).set, { comments: 3 });
  assert.match(plan1d("cursorgame", "laser", S).say, /Hold F8/);
  assert.match(plan1d("cursorgame", "laser", { ...S, laserKey: "" }).say, /Pick a laser key/);
  for (const o of PART1D_OPS) assert.ok(plan1d(o, "", S).say, `${o} answers`);
});

test("Part 1d settings: defaults and choices, bad values fall back", () => {
  const s = decodeCompanion({});
  assert.equal(s.reactStyle, "voice");
  assert.equal(s.fedUp, "sulk");
  assert.equal(s.pushWindows, false, "pushing windows is off until you turn it on");
  assert.equal(s.screens, "follow");
  assert.equal(s.comments, 1);
  const t = decodeCompanion({ "companion.reactStyle": "sound", "companion.fedUp": "storm", "companion.screens": "all", "companion.comments": "9", "companion.blocks": "500", "companion.laserKey": "x" });
  assert.equal(t.reactStyle, "sound");
  assert.equal(t.fedUp, "storm");
  assert.equal(t.screens, "all");
  assert.equal(t.comments, 3, "clamped");
  assert.equal(t.blocks, 60, "clamped");
  assert.equal(t.laserKey, "f8", "unknown key → default");
});
