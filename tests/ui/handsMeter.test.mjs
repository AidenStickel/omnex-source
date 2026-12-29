// Hands 2, step 1.1: the live speed meter and the short summary kept after a session (numbers only, this computer
// only). Run: node --test tests/ui/handsMeter.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadSessions, Meter, meterText, saveSession, SESSIONS_KEPT, SESSIONS_KEY } from "../../src/lib/camera/handscreen/meter.ts";
import { decodeHandScreen } from "../../src/lib/camera/handscreen/activate.ts";
import { hsPlan, lastPlan } from "../../src/lib/camera/handscreen/speed.ts";

const store = () => {
  const m = new Map();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

test("meter: checks a second, delay per step, dropped camera pictures and the chip", () => {
  const m = new Meter(0);
  // A 30 fps camera for 10 s, a check on every second picture, each picture 20 ms old when its check starts.
  for (let k = 0; k < 300; k++) {
    const taken = k * (1000 / 30);
    m.cameraFrame(taken, 100 + k);
    if (k % 2) continue;
    m.check({ at: taken + 20 + 25, trackMs: 25, engineMs: 2 }, true);
    m.drawn(3);
  }
  const s = m.summary(1234);
  assert.equal(s.end, 1234);
  assert.equal(s.checks, 150);
  assert.ok(Math.abs(s.perSec - 15) < 0.2, `${s.perSec}`);
  assert.ok(Math.abs(m.perSecNow() - 15) < 0.5);
  assert.deepEqual([s.cameraMs, s.trackMs, s.engineMs, s.drawMs, s.trackP95], [20, 25, 2, 3, 25]);
  assert.equal(s.frames, 300);
  assert.equal(s.dropped, 150);
  assert.equal(s.chip, "GPU");
  assert.equal(meterText(s), "15 checks/s · camera 20 · tracking 25 · engine 2 · draw 3 ms · dropped 150 of 300 · GPU");
});

test("meter: says so when the camera's pictures aren't reported, and when both chips were used", () => {
  const m = new Meter(0);
  for (let k = 0; k < 100; k++) m.check({ at: k * 33, trackMs: k < 90 ? 20 : 120, engineMs: 1 }, k < 50);
  const s = m.summary(1);
  assert.deepEqual([s.cameraMs, s.dropped, s.frames, s.drawMs, s.chip], [null, null, null, null, "both"]);
  assert.equal(s.trackP95, 120);
  assert.match(meterText(s), /camera \? .* dropped \? · GPU and CPU/);
});

test("meter: summaries stay on this computer, numbers only, the newest few", () => {
  const s = store();
  const one = (end) => {
    const m = new Meter(0);
    for (let k = 0; k < 120; k++) m.check({ at: k * 33, trackMs: 20, engineMs: 1 }, false);
    return m.summary(end);
  };
  for (let i = 0; i < SESSIONS_KEPT + 5; i++) saveSession(one(i), s);
  const all = loadSessions(s);
  assert.equal(all.length, SESSIONS_KEPT);
  assert.equal(all.at(-1).end, SESSIONS_KEPT + 4);
  assert.deepEqual([...s.m.keys()], [SESSIONS_KEY]);
  for (const v of Object.values(all[0])) assert.ok(v === null || typeof v === "number" || v === "CPU", "numbers and the chip only");
  // Too short to mean anything: not kept.
  const t = store();
  saveSession(new Meter(0).summary(1), t);
  assert.equal(t.m.size, 0);
  s.m.set(SESSIONS_KEY, "not json");
  assert.deepEqual(loadSessions(s), []);
  assert.deepEqual(loadSessions(null), []);
});

test("meter: off unless asked for; the plan notes which chip was asked for", () => {
  assert.equal(decodeHandScreen({}).meter, false);
  assert.equal(decodeHandScreen({ "camera.handScreen.meter": "1" }).meter, true);
  hsPlan({ hs: true, voiceBusy: true, now: 500, lastFaceAt: 0 });
  assert.deepEqual(lastPlan(), { gpuHands: false, now: 500 });
});

test("meter: nothing of hands on screen is in the start-up bundle", () => {
  // The only things loaded without hands on are the small flag, speed and activate modules (as before).
  for (const f of ["../../src/lib/camera/loop.ts", "../../src/components/camera/HandScreenPanel.tsx"]) {
    const src = fs.readFileSync(new URL(f, import.meta.url), "utf8");
    assert.doesNotMatch(src, /^import (?!type)[^\n]*handscreen\/(run|engine|meter|inputs|adapt)/m, f);
  }
});
