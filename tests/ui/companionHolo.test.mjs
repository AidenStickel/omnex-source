// Argus, the holographic companion (2026-12-27): which look a voice payload shows, tones, stressed-syllable
// flashes, the morph's direction, boot-up and sleep, drag tilt / trail / drop ripple, size and hit test, gliding,
// the speech meter's 12 frequency bands from a WAV (a 440 Hz tone lands in its band), streamed chunks, the
// settings, voice commands, and Argus's own voice (switch to it, restore the old one). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { clampHoloSize, holoCanvasPx, holoHit, holoRadius, HOLO_ID, HOLO_NAME, HOLO_SIZE, HOLO_SKIP_OPS, HOLO_VOICE, HOLO_VOICE_URL } from "../../src/lib/companion/holo/id.ts";
import { bandsLevel, COLORS, ease, expandBands, HoloModel, holoMood, holoState, isOnset, MOODS, NB, pseudoBands, voiceLevel } from "../../src/lib/companion/holo/model.ts";
import { glideStep, holoClamp, holoSpot } from "../../src/lib/companion/holo/move.ts";
import { BEFORE_KEY, VOICE_KEYS, voiceSwap } from "../../src/lib/companion/holo/voiceSwap.ts";
import { BANDS, bandAmps, bandLevels, bandOf, bandEdges } from "../../src/lib/voice/v3/bands.ts";
import { meterFeed, meterStart, meterStop, meterTone, speechLevel, speechTone, wavEnvelope } from "../../src/lib/voice/v3/speechMeter.ts";
import { speechBands } from "../../src/lib/voice/v3/speechBands.ts";
import { COMPANION_DEFAULTS, decodeCompanion } from "../../src/lib/companion/settings.ts";
import { charName, charWakeNames, CHARACTER_IDS } from "../../src/lib/companion/characters.ts";
import { planVoiceOp, whoFrom } from "../../src/lib/companion/voicePlan.ts";
import { HOLO_RADIAL, radialPlan } from "../../src/lib/companion/interact.ts";

const P = (o = {}) => ({ phase: "wake", speaking: false, error: "", ...o });
const inputs = (o = {}) => ({ state: "idle", awake: true, mic: 0, voice: 0, bands: null, mood: "neutral", dragging: false, ...o });
/** Runs the model for `secs` at 60 fps. */
function run(m, secs, inp, t0 = 0) {
  let now = t0;
  for (let i = 0; i < Math.round(secs * 60); i++) m.step(1 / 60, (now += 1000 / 60), typeof inp === "function" ? inp(now) : inp);
  return now;
}

/** A base64 16-bit mono WAV of `secs` of a sine (amplitude 0..1), with an optional silent first half. */
function wav(hz, secs, { rate = 24000, amp = 0.6, quietFirst = false } = {}) {
  const n = Math.round(rate * secs);
  const buf = new ArrayBuffer(44 + n * 2);
  const dv = new DataView(buf);
  const wr = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  wr(0, "RIFF"); dv.setUint32(4, 36 + n * 2, true); wr(8, "WAVE"); wr(12, "fmt "); dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  wr(36, "data"); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, quietFirst && i < n / 2 ? 0 : Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * amp * 32767), true);
  return Buffer.from(buf).toString("base64");
}

test("identity: Argus, its wake name, its voice, one id kept apart from the sprite characters", () => {
  assert.equal(HOLO_NAME, "Argus");
  assert.equal(charName(HOLO_ID), "Argus");
  assert.deepEqual([...charWakeNames(HOLO_ID)], ["Argus"]);
  assert.equal(charName("crt"), "CRT Bot");
  assert.deepEqual(CHARACTER_IDS, ["crt"], "the sprite table is unchanged");
  assert.equal(HOLO_VOICE, "clone:omnex-justin");
  assert.equal(HOLO_VOICE_URL, "http://127.0.0.1:8095");
});

test("settings: Argus is a choice; size 120–400 px, default 400; its voice defaults to the British male clone", () => {
  assert.equal(decodeCompanion({ "companion.character": "hologram" }).character, HOLO_ID);
  assert.equal(decodeCompanion({ "companion.character": "cube" }).character, "crt");
  assert.equal(COMPANION_DEFAULTS.holoSize, 400);
  assert.equal(decodeCompanion({ "companion.holoSize": "50" }).holoSize, 120);
  assert.equal(decodeCompanion({ "companion.holoSize": "999" }).holoSize, 400);
  assert.equal(decodeCompanion({ "companion.holoSize": "250" }).holoSize, 250);
  assert.equal(COMPANION_DEFAULTS.holoVoice, "clone:omnex-justin");
  assert.equal(clampHoloSize(10), HOLO_SIZE.min);
  assert.equal(clampHoloSize(1e6), HOLO_SIZE.max);
  assert.equal(clampHoloSize(NaN), 400);
  assert.equal(holoCanvasPx(400), 520, "room around the ring for the ripple and trail");
});

test("hit test: inside the outer circle only; asleep only the small dot", () => {
  const r = holoRadius(400);
  assert.equal(r, 184);
  assert.equal(holoHit(0, 0, 400), true);
  assert.equal(holoHit(r - 1, 0, 400), true);
  assert.equal(holoHit(r + 2, 0, 400), false);
  assert.equal(holoHit(r * 0.7, r * 0.7, 400), true);
  assert.equal(holoHit(r * 0.75, r * 0.75, 400), false, "the corners of the window let clicks through");
  assert.equal(holoHit(40, 0, 400, 0), false, "asleep: not the whole ring");
  assert.equal(holoHit(10, 0, 400, 0), true, "asleep: the dot still takes the mouse");
});

test("state mapping from voice payloads", () => {
  assert.equal(holoState(null), "idle");
  assert.equal(holoState(P({ phase: "off" })), "idle");
  assert.equal(holoState(P({ phase: "wake" })), "idle");
  for (const ph of ["command", "confirm", "ask", "slot"]) assert.equal(holoState(P({ phase: ph })), "listen", ph);
  assert.equal(holoState(P({ phase: "working" })), "think");
  assert.equal(holoState(P({ phase: "speaking" })), "speak");
  assert.equal(holoState(P({ phase: "working", speaking: true })), "speak");
  assert.equal(holoState(P({ phase: "wake" }), { talking: true }), "speak", "held between sentences");
  assert.equal(holoState(P({ phase: "command" }), { errorActive: true }), "error");
  assert.equal(holoState(P({ speaking: true }), { errorActive: true }), "speak", "an error it says aloud still shows the wave");
});

test("tones change speed and intensity only", () => {
  assert.equal(holoMood("calm"), "calm");
  assert.equal(holoMood("Excited"), "excited");
  assert.equal(holoMood("apologetic"), "sorry");
  assert.equal(holoMood("", "Sorry, I couldn't find that."), "sorry");
  assert.equal(holoMood("auto", "Done!"), "neutral");
  assert.equal(holoMood(undefined), "neutral");
  assert.ok(MOODS.excited.spd > MOODS.neutral.spd && MOODS.calm.spd < MOODS.neutral.spd);
  assert.ok(MOODS.sorry.amp < MOODS.neutral.amp && MOODS.excited.amp > MOODS.neutral.amp);
});

test("stressed syllables: above 1.45× the average and 0.08, at most every 190 ms", () => {
  assert.equal(isOnset(0.5, 0.2, 1000, 0), true);
  assert.equal(isOnset(0.25, 0.2, 1000, 0), false, "not loud enough over the average");
  assert.equal(isOnset(0.07, 0.01, 1000, 0), false, "too quiet");
  assert.equal(isOnset(0.5, 0.2, 1100, 1000), false, "too soon");
  assert.equal(isOnset(0.5, 0.2, 1200, 1000), true);
  // In the model: a quiet stretch then a burst flashes the core and pops the scale.
  const m = new HoloModel();
  m.boot = 1;
  let now = run(m, 1.5, inputs({ state: "speak", voice: 0.1 }));
  const before = m.onsets;
  now = run(m, 0.15, inputs({ state: "speak", voice: 0.9 }), now);
  assert.ok(m.onsets > before, "an onset");
  assert.ok(m.flash > 0.3);
  const n = m.onsets;
  run(m, 0.15, inputs({ state: "speak", voice: 0.9 }), now);
  assert.ok(m.onsets - n <= 1, "no flash storm on a steady loud voice");
});

test("morph: unfolds into the wave ring while speaking, folds back after; colors ease per state", () => {
  const m = new HoloModel();
  m.boot = 1;
  let now = run(m, 0.5, inputs({ state: "speak", voice: 0.5 }));
  assert.ok(m.morph > 0.8, `morph ${m.morph}`);
  const peak = m.morph;
  now = run(m, 0.2, inputs({ state: "idle" }), now);
  assert.ok(m.morph < peak, "folding back");
  run(m, 2, inputs({ state: "idle" }), now);
  assert.ok(m.morph < 0.05);
  const c = new HoloModel();
  run(c, 2, inputs({ state: "error" }));
  assert.ok(Math.abs(c.col[0] - COLORS.error[0]) < 3 && Math.abs(c.col[2] - COLORS.error[2]) < 3, "amber");
  run(c, 2, inputs({ state: "listen" }));
  assert.ok(Math.abs(c.col[1] - COLORS.listen[1]) < 3, "teal");
  // Frame-rate independent: 30 fps reaches the same place as 60 fps.
  assert.ok(Math.abs(ease(0, 1, 0.07, 1 / 30) - ease(ease(0, 1, 0.07, 1 / 60), 1, 0.07, 1 / 60)) < 1e-9);
});

test("listening: rings tighten, bars follow the mic, ripples flow inward on peaks", () => {
  const m = new HoloModel();
  m.boot = 1;
  run(m, 1, inputs({ state: "listen", mic: 0.02 }));
  assert.ok(Math.abs(m.tight - 0.92) < 0.01, `tight ${m.tight}`);
  const quiet = Array.from(m.micBands).reduce((a, b) => a + b, 0);
  run(m, 0.3, (now) => inputs({ state: "listen", mic: Math.sin(now / 90) > 0 ? 0.8 : 0.05 }));
  assert.ok(Array.from(m.micBands).reduce((a, b) => a + b, 0) > quiet, "bars grow with your voice");
  assert.ok(m.inward.length > 0, "inward ripples");
  run(m, 3, inputs({ state: "idle" }));
  assert.equal(m.inward.length, 0);
  assert.ok(m.tight > 0.99);
});

test("boot-up on wake (layers in, then the ignite pulse); sleep reverses", () => {
  const m = new HoloModel();
  assert.equal(m.boot, 0);
  run(m, 0.9, inputs());
  assert.ok(m.boot > 0.4 && m.boot < 0.6);
  run(m, 1, inputs());
  assert.equal(m.boot, 1);
  assert.ok(m.pop > 1 || m.flash > 0.2, "the ignite pulse");
  run(m, 1.3, inputs({ awake: false }));
  assert.equal(m.boot, 0);
  assert.equal(m.lively(), false, "asleep and settled: few frames");
  m.reboot();
  assert.equal(m.boot, 0);
});

test("drag: tilts toward the move, leaves a fading trail; drop sends a ripple", () => {
  const m = new HoloModel();
  m.boot = 1;
  m.moveTo(100, 100);
  m.drag(140, 100, 1.2, 0);
  assert.ok(m.ty > 0.5 && Math.abs(m.tx) < 1e-9, "turns toward a move to the right");
  assert.equal(m.trail.length, 1);
  run(m, 0.2, inputs({ dragging: true }));
  assert.ok(m.tiltY > 0.3);
  m.drop();
  assert.equal(m.ripples.length, 1);
  run(m, 1, inputs());
  assert.equal(m.trail.length, 0);
  assert.equal(m.ripples.length, 0);
  assert.ok(Math.abs(m.tiltY) < 0.05, "tilt eases back");
  for (let i = 0; i < 60; i++) m.drag(200 + i * 5, 100, 1, 0);
  assert.ok(m.trail.length <= 40);
});

test("bands: spread over the ring; made-up bands follow a level; level from bands", () => {
  const out = expandBands([0, 1], new Float32Array(5));
  assert.deepEqual(Array.from(out), [0, 0.25, 0.5, 0.75, 1]);
  assert.equal(expandBands([], new Float32Array(3))[1], 0);
  const p = pseudoBands(0.8, 1.2, new Float32Array(NB));
  assert.ok(p.every((v) => v >= 0 && v <= 1));
  assert.ok(Array.from(pseudoBands(0, 1, new Float32Array(NB))).every((v) => v === 0));
  assert.equal(bandsLevel([]), 0);
  assert.ok(bandsLevel([0.5, 0.5]) > 0.5);
  assert.equal(voiceLevel(0.4, [1, 1]), 0.4, "the meter's level comes first");
  assert.ok(voiceLevel(0, [0.5, 0.5]) > 0, "a voice with no level moves with its bands");
});

test("FFT bands: a 440 Hz tone lands in its band, 2 kHz in a higher one", () => {
  const e = bandEdges();
  assert.equal(e.length, BANDS + 1);
  assert.ok(Math.abs(e[0] - 90) < 1e-9 && Math.abs(e[BANDS] - 5200) < 1e-6);
  const rate = 24000;
  const win = Math.round(rate * 0.03);
  const tone = (hz, amp = 0.6) => Float32Array.from({ length: win }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate) * amp);
  const a = bandAmps(tone(440), 0, win, rate);
  const k = bandOf(440);
  assert.equal(a.indexOf(Math.max(...a)), k, "the loudest band holds 440 Hz");
  assert.ok(Math.abs(a[k] - 0.6) < 0.2, `about the tone's amplitude (${a[k]})`);
  assert.ok(a[k + 3] < a[k] * 0.05 && a[0] < a[k] * 0.05, "far bands stay quiet");
  const b = bandAmps(tone(2000), 0, win, rate);
  assert.equal(b.indexOf(Math.max(...b)), bandOf(2000));
  assert.ok(bandOf(2000) > k);
  const lv = bandLevels(a, 0.6);
  assert.equal(lv.length, BANDS);
  assert.ok(lv[k] > 0.9 && lv[0] < 0.5);
});

test("speech meter: a WAV reply gives 12 bands in time; streamed chunks too; the envelope is unchanged", () => {
  const b64 = wav(440, 0.5, { quietFirst: true });
  const env = wavEnvelope(b64);
  assert.ok(env[1] < 0.05 && env[env.length - 2] > 0.8, "the old envelope still works");
  const t0 = performance.now();
  meterStart(`data:audio/wav;base64,${b64}`);
  const quiet = speechBands(t0 + 60);
  assert.equal(quiet.length, BANDS);
  assert.ok(Math.max(...quiet) < 0.2, "the silent half");
  const loud = speechBands(t0 + 400);
  assert.equal(loud.indexOf(Math.max(...loud)), bandOf(440), "the tone's band");
  assert.ok(Math.max(...loud) > 0.85);
  assert.ok(speechLevel(t0 + 400) > 0.8);
  assert.deepEqual(speechBands(t0 + 400), loud, "cached per step");
  meterStop();
  assert.deepEqual(speechBands(), [], "quiet when it stops");
  // A streamed reply: chunks scheduled one after another.
  const s0 = performance.now();
  meterStart();
  const chunk = Float32Array.from({ length: 2400 }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / 24000) * 0.5);
  for (let c = 0; c < 4; c++) meterFeed(chunk, 24000, c * 0.1);
  const sb = speechBands(s0 + 150);
  assert.equal(sb.indexOf(Math.max(...sb)), bandOf(1000));
  assert.ok(speechLevel(s0 + 150) > 0.5, "streamed replies have a level now");
  meterStop();
  // A voice with no loudness at all (an MP3): syllable-shaped bands so the ring still moves.
  meterStart("data:audio/mpeg;base64,AAAA");
  const syl = speechBands(performance.now() + 100);
  assert.equal(syl.length, BANDS);
  assert.ok(syl.some((v) => v > 0));
  meterStop();
  meterTone("Apologetic");
  assert.equal(speechTone(), "apologetic");
  meterTone(undefined);
  assert.equal(speechTone(), "");
});

test("floating: stays on screen, glides to a commanded spot, come and corner spots", () => {
  const area = { left: 0, top: 0, right: 1920, bottom: 1040 };
  assert.deepEqual(holoClamp({ x: 1910, y: 1040 }, area, 400), { x: 1720, y: 840 });
  assert.deepEqual(holoClamp({ x: 500, y: 500 }, area, 400), { x: 500, y: 500 });
  let p = { x: 0, y: 0 };
  let arrived = false;
  for (let i = 0; i < 600 && !arrived; i++) ({ arrived, ...p } = glideStep(p, { x: 300, y: 400 }, 1 / 60));
  assert.ok(arrived && p.x === 300 && p.y === 400);
  assert.deepEqual(holoSpot("corner", "tl", null, area, 200), { x: 116, y: 116 });
  assert.deepEqual(holoSpot("corner", "br", null, area, 200), { x: 1804, y: 924 });
  assert.equal(holoSpot("come", "", { x: 1900, y: 500 }, area, 200).x < 1900, true, "the side with room");
  assert.equal(holoSpot("come", "", null, area, 200), null);
  assert.equal(holoSpot("dance", "", null, area, 200), null);
});

test("sprite play is skipped for Argus; its right-click menu is talk, gestures, hide, sleep, settings", () => {
  for (const op of ["catch", "fetch", "dance", "toy", "peek", "climb", "toss", "snack", "perch"]) assert.ok(HOLO_SKIP_OPS.has(op), op);
  for (const op of ["show", "hide", "sleep", "wake", "come", "corner", "card", "sign", "reset"]) assert.ok(!HOLO_SKIP_OPS.has(op), op);
  assert.deepEqual(HOLO_RADIAL.map((r) => r.id), ["talk", "mute", "gestures", "hide", "sleep", "settings"]);
  assert.deepEqual(radialPlan("gestures"), { cmd: "gestures" }, "it opens the same gesture menu as CRT Bot's");
});

test("voice commands: switch to Argus and back, its own size steps", () => {
  const S = { ...COMPANION_DEFAULTS, on: true };
  assert.equal(whoFrom("argus"), HOLO_ID);
  assert.equal(whoFrom("the hologram"), HOLO_ID);
  const sw = planVoiceOp("switch", "argus", S);
  assert.deepEqual(sw.set, { character: HOLO_ID });
  assert.match(sw.say, /Argus/);
  const A = { ...S, character: HOLO_ID };
  assert.match(planVoiceOp("switch", "argus", A).say, /already Argus/);
  assert.deepEqual(planVoiceOp("switch", "crt bot", A).set, { character: "crt" });
  assert.deepEqual(planVoiceOp("smaller", "", A).set, { holoSize: 350 });
  assert.match(planVoiceOp("bigger", "", A).say, /as big/);
  assert.deepEqual(planVoiceOp("bigger", "", { ...A, holoSize: 120 }).set, { holoSize: 160 });
});

test("Argus's voice: switching to Argus uses its voice, switching back restores the voice from before", () => {
  const raw = { [VOICE_KEYS.speaking]: "natural", [VOICE_KEYS.serverUrl]: "http://127.0.0.1:8091", [VOICE_KEYS.serverVoice]: "clone:omnex-justin" };
  const on = voiceSwap(raw, { active: true, voice: HOLO_VOICE });
  assert.equal(on[VOICE_KEYS.serverVoice], HOLO_VOICE);
  assert.equal(on[VOICE_KEYS.serverUrl], "http://127.0.0.1:8095");
  assert.equal(on[VOICE_KEYS.speaking], "server");
  const after = { ...raw, ...on };
  // A copy that already switched to the old default (Atlas) moves to the new default on the next check.
  const atlas = { ...raw, ...voiceSwap(raw, { active: true, voice: "char:atlas" }) };
  const moved = voiceSwap(atlas, { active: true, voice: HOLO_VOICE });
  assert.equal(moved[VOICE_KEYS.serverVoice], HOLO_VOICE);
  assert.equal(JSON.parse(moved[BEFORE_KEY]).serverVoice, "clone:omnex-justin", "the voice from before is kept");
  assert.equal(voiceSwap(after, { active: true, voice: HOLO_VOICE }), null, "nothing more while Argus stays");
  // Back to CRT Bot (or the companion off): the old voice returns.
  const back = voiceSwap(after, { active: false, voice: HOLO_VOICE });
  assert.deepEqual(back, { [BEFORE_KEY]: "", [VOICE_KEYS.speaking]: "natural", [VOICE_KEYS.serverUrl]: "http://127.0.0.1:8091", [VOICE_KEYS.serverVoice]: "clone:omnex-justin" });
  assert.equal(voiceSwap({ ...after, ...back }, { active: false, voice: HOLO_VOICE }), null, "then nothing to do");
  // Defaults that were never saved restore as "unset" (the Voice page's defaults).
  const fresh = voiceSwap({}, { active: true, voice: HOLO_VOICE });
  assert.deepEqual(voiceSwap(fresh, { active: false, voice: "" }), { [BEFORE_KEY]: "", [VOICE_KEYS.speaking]: "", [VOICE_KEYS.serverUrl]: "", [VOICE_KEYS.serverVoice]: "" });
  // The owner changes Argus's voice while it is out: that one plays, and the old voice still comes back later.
  const changed = voiceSwap(after, { active: true, voice: "char:noir" });
  assert.equal(changed[VOICE_KEYS.serverVoice], "char:noir");
  assert.equal(JSON.parse(changed[BEFORE_KEY]).serverVoice, "clone:omnex-justin");
  // The owner picked another voice on the Voice page while Argus was out: theirs stays.
  assert.deepEqual(voiceSwap({ ...after, [VOICE_KEYS.serverVoice]: "clone:my-voice" }, { active: false, voice: HOLO_VOICE }), { [BEFORE_KEY]: "" });
  // Argus's voice set to empty: Omnex keeps its own voice.
  assert.equal(voiceSwap(raw, { active: true, voice: "" }), null);
  assert.equal(voiceSwap(raw, { active: false, voice: HOLO_VOICE }), null, "CRT Bot without a saved voice: nothing");
});

test("voice phrasings: Argus's name works like CRT Bot's, and switching by name", async () => {
  const { matchCommand } = await import("../../src/lib/voice/commands.ts");
  const { installCompanion } = await import("../../src/lib/voice/companionCommands.ts");
  installCompanion();
  const op = (t) => {
    const m = matchCommand(t);
    const st = m?.steps?.[0] ?? m;
    return st?.action === "companion" ? [st.args.op, st.args.arg ?? ""] : null;
  };
  assert.deepEqual(op("argus come here"), ["come", ""]);
  assert.deepEqual(op("argus get smaller"), ["smaller", ""]);
  assert.deepEqual(op("switch the companion to argus"), ["switch", "argus"]);
  assert.deepEqual(op("become crt bot"), ["switch", "crt bot"]);
});
