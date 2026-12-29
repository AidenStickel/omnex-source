// Companion engine: state machine transitions, poke → dizzy → annoyed, 12 vs 24 fps clocks, throw physics,
// roaming, settings defaults, the speech meter and the extra wake phrase. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { StateMachine, POKES_DIZZY, POKES_ANNOYED, SPECS } from "../../src/lib/companion/state.ts";
import { FrameClock, countFrames } from "../../src/lib/companion/clock.ts";
import { step, throwVelocity, THROW_SPEED } from "../../src/lib/companion/physics.ts";
import { COMPANION_DEFAULTS, decodeCompanion, companionKey, parsePos } from "../../src/lib/companion/settings.ts";
import { newRoam, roamStep, pickEdge, edgeStill, landingY } from "../../src/lib/companion/roam.ts";
import { CompanionEngine } from "../../src/lib/companion/engine.ts";
import { wavEnvelope } from "../../src/lib/voice/v3/speechMeter.ts";
import { anyWake, setExtraWakes, wakePhrases } from "../../src/lib/voice/v3/wake.ts";
import { appKind } from "../../src/lib/companion/appKinds.ts";

test("one-shots play and return to the base; higher priority interrupts, lower doesn't", () => {
  const sm = new StateMachine();
  sm.setBase("talking", 0);
  assert.equal(sm.cur, "talking");
  assert.ok(sm.play("waving", 10));
  assert.equal(sm.play("rare1", 20), false, "a surprise idle never cuts in");
  assert.ok(sm.play("happy", 30), "a reaction beats a wave");
  sm.update(30 + SPECS.happy.dur);
  assert.equal(sm.cur, "talking", "back to the base");
});

test("sleep: yawn → sleeping → a voice wakes it with a stretch first", () => {
  const sm = new StateMachine();
  sm.sleep(0);
  assert.equal(sm.cur, "yawn");
  sm.update(SPECS.yawn.dur + 1);
  assert.equal(sm.cur, "sleeping");
  sm.setBase("listening", 5000);
  assert.equal(sm.cur, "wake");
  sm.update(5000 + SPECS.wake.dur + 1);
  assert.equal(sm.cur, "listening");
});

test("drag and throw: physical states last until let go or landed", () => {
  const sm = new StateMachine();
  sm.play("drag", 0);
  sm.update(99999);
  assert.equal(sm.cur, "drag");
  sm.release(100, "thrown");
  assert.equal(sm.cur, "thrown");
  sm.release(200, "drop");
  assert.equal(sm.cur, "drop");
  sm.update(200 + SPECS.drop.dur);
  assert.equal(sm.cur, "idle");
});

test(`pokes: giggle, ${POKES_DIZZY} in a row → dizzy, ${POKES_ANNOYED} → annoyed, and slow pokes never pile up`, () => {
  const sm = new StateMachine();
  const got = [];
  for (let k = 0; k < POKES_ANNOYED; k++) got.push(sm.poke(k * 200));
  assert.equal(got[0], "poke");
  assert.equal(got[POKES_DIZZY - 1], "dizzy");
  assert.equal(got[POKES_ANNOYED - 1], "annoyed");
  const slow = new StateMachine();
  for (let k = 0; k < 10; k++) assert.equal(slow.poke(k * 4000), "poke");
});

test("12 fps draws 12 frames a second, 24 fps draws 24; time snaps to the frame", () => {
  assert.equal(countFrames(new FrameClock(12), 0, 1000), 12);
  assert.equal(countFrames(new FrameClock(24), 0, 1000), 24);
  const c = new FrameClock(12);
  assert.equal(c.snap(100), 1000 / 12);
  assert.equal(c.snap(80), 0);
});

test("the engine redraws only on new frames and follows the fps setting", () => {
  const e = new CompanionEngine("crt", 12);
  let n = 0;
  for (let t = 0; t < 1000; t += 5) if (e.frame(t)) n++;
  assert.equal(n, 12);
  e.setFps(24);
  n = 0;
  for (let t = 1000; t < 2000; t += 5) if (e.frame(t)) n++;
  assert.equal(n, 24);
});

test("thrown: bounces off the walls and the floor, slows down and settles", () => {
  const b = { x: 100, y: 300, vx: 3000, vy: -1500 };
  const bounds = { left: 0, right: 800, top: 0, floor: 600 };
  let walls = 0;
  let settled = false;
  for (let k = 0; k < 2000 && !settled; k++) {
    const r = step(b, 1 / 60, bounds, 20, 40);
    if (r.hit && (b.x <= 20.01 || b.x >= 779.99)) walls++;
    settled = r.settled;
  }
  assert.ok(walls >= 1, "hit a wall");
  assert.ok(settled, "came to rest");
  assert.equal(b.y, 600);
  assert.ok(b.x >= 20 && b.x <= 780);
  assert.ok(Math.hypot(throwVelocity([[0, 0, 0], [50, 60, 0]]).vx, 0) > THROW_SPEED);
});

test("settings: defaults, ranges and bad values fall back", () => {
  const d = decodeCompanion({});
  assert.deepEqual(d, COMPANION_DEFAULTS);
  assert.equal(d.on, false);
  assert.equal(d.size, 96);
  assert.equal(d.fps, 24);
  assert.equal(d.show, "hideGames");
  assert.equal(d.confirm, "short");
  assert.equal(d.followUpSecs, 0);
  const s = decodeCompanion({ [companionKey("size")]: "999", [companionKey("fps")]: "30", [companionKey("roam")]: "edges", [companionKey("on")]: "1", [companionKey("followUpSecs")]: "99" });
  assert.equal(s.size, 256);
  assert.equal(s.fps, 24);
  assert.equal(s.roam, "edges");
  assert.equal(s.on, true);
  assert.equal(s.followUpSecs, 30);
  assert.deepEqual(parsePos('{"x":10,"y":20}'), { x: 10, y: 20 });
  assert.equal(parsePos("x"), null);
});

const area = { left: 0, top: 0, right: 1000, bottom: 700 };
const ctx = (o = {}) => ({ mode: "wander", floats: true, speed: 100, area, edges: [], cursor: null, wantMove: false, dt: 1 / 30, rng: () => 0.5, halfW: 20, height: 40, hold: false, ...o });

test("roaming: stay put never moves; follow goes to the mouse; wander only when the brain says so", () => {
  const st = newRoam(500, 500);
  for (let k = 0; k < 30; k++) roamStep(st, ctx({ mode: "stay", wantMove: true }));
  assert.deepEqual([st.x, st.y], [500, 500]);
  const f = newRoam(100, 500);
  for (let k = 0; k < 600; k++) roamStep(f, ctx({ mode: "follow", cursor: { x: 700, y: 300 } }));
  assert.ok(Math.hypot(f.x - 746, f.y - 360) < 60, `near the mouse: ${f.x},${f.y}`);
  const w = newRoam(500, 500);
  roamStep(w, ctx());
  assert.equal(w.target, null);
  roamStep(w, ctx({ wantMove: true }));
  assert.ok(w.target);
});

test("edges: the nearest edge that fits; falls when the window moves away; lands on the floor", () => {
  const edges = [{ x0: 100, x1: 500, y: 300 }, { x0: 600, x1: 620, y: 200 }];
  assert.deepEqual(pickEdge(edges, 300, 280, 20, 40, area), edges[0]);
  assert.ok(edgeStill(edges[0], edges, 300));
  assert.equal(edgeStill(edges[0], [{ x0: 100, x1: 500, y: 340 }], 300), false);
  assert.equal(landingY(edges, 300, 100, 700).y, 300);
  const st = newRoam(300, 300);
  st.edge = edges[0];
  roamStep(st, ctx({ mode: "edges", edges: [] }));
  assert.equal(st.falling, true);
  for (let k = 0; k < 200 && st.falling; k++) roamStep(st, ctx({ mode: "edges", edges: [] }));
  assert.equal(st.y, 700, "on the taskbar");
});

test("speech meter: a WAV's loudness envelope (quiet → loud)", () => {
  const rate = 16000;
  const n = rate / 2;
  const buf = new ArrayBuffer(44 + n * 2);
  const dv = new DataView(buf);
  const wr = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  wr(0, "RIFF"); dv.setUint32(4, 36 + n * 2, true); wr(8, "WAVE"); wr(12, "fmt "); dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  wr(36, "data"); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, i < n / 2 ? 0 : Math.round(Math.sin(i / 5) * 20000), true);
  const b64 = Buffer.from(buf).toString("base64");
  const env = wavEnvelope(b64);
  assert.ok(env && env.length > 10);
  assert.ok(env[1] < 0.05 && env[env.length - 2] > 0.8);
  assert.equal(wavEnvelope(Buffer.from("not a wav").toString("base64")), null);
});

test("the character's name is another wake phrase while the companion is on", () => {
  setExtraWakes(["Hey Bot"]);
  assert.deepEqual(wakePhrases("Hey Omnex"), ["Hey Omnex", "Hey Bot"]);
  assert.ok(anyWake("hey bot what time is it", "Hey Omnex").matched);
  assert.ok(anyWake("hey omnex", "Hey Omnex").matched);
  setExtraWakes([]);
  assert.equal(anyWake("hey bot what time is it", "Hey Omnex").matched, false);
});

test("the program in front: one table of kinds", () => {
  assert.equal(appKind("Code.exe", "main.rs - Omnex"), "coding");
  assert.equal(appKind("chrome.exe", "Funny cats - YouTube"), "video");
  assert.equal(appKind("chrome.exe", "Inbox"), "browsing");
  assert.equal(appKind("Spotify.exe", ""), "music");
  assert.equal(appKind("WINWORD.EXE", "Doc"), "office");
  assert.equal(appKind("", ""), "other");
});

test("stay put still goes where a voice command sends it, then stays", () => {
  const st = newRoam(100, 600);
  st.target = { x: 900, y: 600 };
  for (let k = 0; k < 600; k++) roamStep(st, ctx({ mode: "stay" }));
  assert.equal(st.target, null);
  assert.ok(Math.abs(st.x - 900) < 2);
});
