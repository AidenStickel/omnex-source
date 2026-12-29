// Clap twice to wake, and "wake up, daddy's home" (owner, 2026-12-27).
import test from "node:test";
import assert from "node:assert/strict";
import { ClapDetector, clapWakeOn, CLAP_TUNE_V1 } from "../../src/lib/voice/v3/clapWake.ts";
import { softClipCurve } from "../../src/lib/voice/v3/hearGuard.ts";
import { welcomeLine } from "../../src/lib/argus/talk/welcome.ts";

const RATE = 16000;
const quiet = (ms) => Float32Array.from({ length: Math.round((ms / 1000) * RATE) }, () => (Math.random() - 0.5) * 0.01);
// A clap: a sharp noise burst that dies away within ~30 ms.
const clap = () => Float32Array.from({ length: Math.round(0.06 * RATE) }, (_, i) => (Math.random() - 0.5) * 1.6 * Math.exp(-i / (0.008 * RATE)));
const tone = (ms, amp) => Float32Array.from({ length: Math.round((ms / 1000) * RATE) }, (_, i) => amp * Math.sin((2 * Math.PI * 180 * i) / RATE));
const feed = (det, parts) => parts.reduce((hit, p) => det.push(p, RATE) || hit, false);

test("two claps 0.3 s apart wake it", () => {
  assert.equal(feed(new ClapDetector(), [quiet(500), clap(), quiet(240), clap(), quiet(400)]), true);
});

test("one clap, claps too far apart, or too close do not", () => {
  assert.equal(feed(new ClapDetector(), [quiet(500), clap(), quiet(800)]), false);
  assert.equal(feed(new ClapDetector(), [quiet(500), clap(), quiet(1200), clap(), quiet(400)]), false);
  assert.equal(feed(new ClapDetector(), [quiet(500), clap(), quiet(40), clap(), quiet(400)]), false);
});

test("speech-like sound (loud for a long time) is not a clap", () => {
  assert.equal(feed(new ClapDetector(), [quiet(500), tone(400, 0.6), quiet(200), tone(400, 0.6), quiet(400)]), false);
});

// What voice control's microphone blocks really carry (owner, 2026-12-28: "double clap to wake isn't working"):
// the browser's auto level and noise suppression act like a fast compressor with make-up gain, then mic.ts halves
// the level into its soft-clip limiter. A clap of raw peak `amp` through all of that:
const CURVE = softClipCurve();
function chain(x, { thresh = 0.05, ratio = 8, makeup = 3 } = {}) {
  const out = new Float32Array(x.length);
  let env = 0;
  // A look-ahead limiter's instant attack and a 150 ms release (WebRTC's level control limits peaks this way).
  const rel = Math.exp(-1 / (0.15 * RATE));
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    env = a > env ? a : rel * env + (1 - rel) * a;
    const g = env > thresh ? (thresh + (env - thresh) / ratio) / env : 1;
    const half = x[i] * g * makeup * 0.5;
    const k = Math.round(((Math.max(-2, Math.min(2, half)) / 2 + 1) / 2) * (CURVE.length - 1));
    out[i] = CURVE[k];
  }
  return out;
}
const join = (parts) => {
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) all.set(p, o), (o += p.length);
  return all;
};
const clapAt = (amp) => Float32Array.from({ length: Math.round(0.06 * RATE) }, (_, i) => (Math.random() - 0.5) * 2 * amp * Math.exp(-i / (0.008 * RATE)));
const room = (ms) => Float32Array.from({ length: Math.round((ms / 1000) * RATE) }, () => (Math.random() - 0.5) * 0.006);

test("a real double clap through auto level, noise suppression and the limiter wakes it (the first version missed it)", () => {
  for (const amp of [0.25, 0.5, 0.9]) {
    const heard = chain(join([room(800), clapAt(amp), room(250), clapAt(amp), room(700)]));
    let pk = 0;
    for (const v of heard) pk = Math.max(pk, Math.abs(v));
    assert.equal(new ClapDetector().push(heard, RATE), true, `clap peak ${amp}`);
    if (amp > 0.5) continue;
    // Ordinary claps: under the first version's 0.3 floor after the chain, so it never woke.
    assert.ok(pk < 0.3, `the clap reaches only ${pk.toFixed(2)} after the chain`);
    assert.equal(new ClapDetector(CLAP_TUNE_V1).push(heard, RATE), false, "why it didn't work before");
  }
});

test("typing (a run of clicks) never wakes it, even loud keys 150-250 ms apart", () => {
  for (const amp of [0.15, 0.4]) {
    const parts = [room(800)];
    for (let k = 0; k < 12; k++) parts.push(clapAt(amp).subarray(0, Math.round(0.03 * RATE)), room(150 + ((k * 37) % 100)));
    parts.push(room(800));
    assert.equal(new ClapDetector().push(chain(join(parts)), RATE), false, `keys at ${amp}`);
  }
});

test("a third clap right after the pair cancels it; speech through the chain is not a clap", () => {
  assert.equal(new ClapDetector().push(chain(join([room(800), clapAt(0.5), room(250), clapAt(0.5), room(150), clapAt(0.5), room(800)])), RATE), false);
  assert.equal(new ClapDetector().push(chain(join([room(800), tone(400, 0.6), room(200), tone(400, 0.6), room(400)])), RATE), false);
  // A plosive ("p") then a vowel, twice: loud too long after the onset.
  const word = () => join([clapAt(0.5).subarray(0, Math.round(0.01 * RATE)), tone(250, 0.3)]);
  assert.equal(new ClapDetector().push(chain(join([room(800), word(), room(200), word(), room(800)])), RATE), false);
});

test("on by default while Argus is the companion; the setting wins", () => {
  assert.equal(clapWakeOn({ "companion.on": "1", "companion.character": "hologram" }), true);
  assert.equal(clapWakeOn({ "companion.on": "1", "companion.character": "crt" }), false);
  assert.equal(clapWakeOn({ "companion.character": "crt", "device.voice.clapWake": "1" }), true);
  assert.equal(clapWakeOn({ "companion.character": "hologram", "device.voice.clapWake": "0" }), false);
});

test("the welcome line follows the form of address", () => {
  assert.equal(welcomeLine("sir", ""), "Welcome home, sir.");
  assert.equal(welcomeLine("name", "Sam"), "Welcome home, Sam.");
  assert.equal(welcomeLine("none", ""), "Welcome home.");
});

test("'wake up, daddy's home' and 'stop the song' are Argus phrases", async () => {
  const { ARGUS_TALK, talkLive } = await import("../../src/lib/argus/talk/talkCommands.ts");
  talkLive.argus = true;
  const { compilePhrase } = await import("../../src/lib/voice/catalog.ts");
  const { normalize } = await import("../../src/lib/voice/text.ts");
  const opOf = (t) => {
    for (const e of ARGUS_TALK) {
      const m = e.phrases.map((p) => normalize(t).match(compilePhrase(p))).find(Boolean);
      if (m) return e.to(Object.fromEntries(Object.entries(m.groups ?? {}).filter(([, v]) => v !== undefined)))?.args;
    }
    return null;
  };
  assert.deepEqual(opOf("wake up, daddy's home"), { op: "atalkhome" });
  assert.deepEqual(opOf("daddy's home"), { op: "atalkhome" });
  const { matchCommand } = await import("../../src/lib/voice/commands.ts");
  assert.equal(matchCommand("stop the song").action, "media", "no welcome song: the PC's music");
  talkLive.song = true;
  assert.deepEqual(opOf("stop the song"), { op: "atalkhome", arg: "stop" });
  talkLive.song = false;
  assert.equal(opOf("stop the music"), null, "media pause stays the music player's");
  talkLive.argus = false;
  assert.equal(opOf("daddy's home") ?? null, null, "only while Argus is out");
});
