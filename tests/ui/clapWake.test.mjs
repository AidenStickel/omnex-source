// Clap twice to wake, and "wake up, daddy's home" (owner, 2026-12-27).
import test from "node:test";
import assert from "node:assert/strict";
import { ClapDetector, clapWakeOn } from "../../src/lib/voice/v3/clapWake.ts";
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
  assert.deepEqual(opOf("stop the song"), { op: "atalkhome", arg: "stop" });
  assert.equal(opOf("stop the music"), null, "media pause stays the music player's");
  talkLive.argus = false;
  assert.equal(opOf("daddy's home") ?? null, null, "only while Argus is out");
});
