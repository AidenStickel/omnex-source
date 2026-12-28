// The welcome-home routine (owner's answers, 2026-12-27): "wake up, daddy's home" → the line, then the song with
// the celebration and the cyan lights sweep, a ~30 s intro, a 3 s fade, then a short away briefing. Ducking while
// Argus listens or speaks, the volume setting, the SignalRGB sweep (skipped without SignalRGB) and the
// celebration on Argus's rings. Run: node --test tests/ui
import test from "node:test";
import assert from "node:assert/strict";
import { awayBriefing, duckNow, easeGain, parseVolume, runWelcome, songGain, songName, WELCOME } from "../../src/lib/argus/talk/welcomePlan.ts";
import { cyanSweep, SWEEP } from "../../src/lib/argus/control/welcomeSweep.ts";
import { CELEBRATE, celeEnvelope } from "../../src/lib/companion/holo/celebrate.ts";
import { COLORS, HoloModel } from "../../src/lib/companion/holo/model.ts";

/** A routine with a fake clock: sleeping moves the clock, nothing really waits. */
function harness(o = {}) {
  let t = 0;
  let playing = false;
  let cancel = false;
  const log = [];
  const fades = [];
  const calls = { lights: 0, celebrate: 0, brief: 0, played: [] };
  const d = {
    say: async () => void (t += o.sayMs ?? 2000),
    play: async (p) => (calls.played.push({ p, at: t }), o.playErr ? o.playErr : ((playing = true), "")),
    playing: () => {
      if (o.endsAt !== undefined && t >= o.endsAt) playing = false;
      return playing;
    },
    setFade: (f) => fades.push(f),
    stop: () => void (playing = false),
    celebrate: () => void calls.celebrate++,
    lights: () => (calls.lights++, new Promise(() => {})), // never finishes: must not hold the routine up
    brief: async () => void (calls.brief++, (t += 4000)),
    sleep: async (ms) => {
      t += ms;
      if (o.cancelAt !== undefined && t >= o.cancelAt) cancel = true;
    },
    now: () => t,
    cancelled: () => cancel,
    log: (s, at) => log.push([s, at]),
  };
  return { d, log, fades, calls, at: (step) => log.find(([s]) => s === step)?.[1] };
}

test("routine: line → song + celebration + lights → fade at 30 s → briefing after the 3 s fade", async () => {
  const h = harness();
  assert.equal(await runWelcome(h.d, "Welcome home, sir.", "C:/music/welcome.mp3"), "done");
  assert.deepEqual(h.log.map(([s]) => s), ["line", "song", "celebrate", "lights", "fade", "stopped", "brief", "done"]);
  assert.equal(h.at("line"), 0);
  assert.equal(h.at("song"), 2000, "the song starts once the line is finished");
  assert.equal(h.at("celebrate"), 2000);
  assert.equal(h.at("lights"), 2000);
  assert.equal(h.at("fade"), 2000 + WELCOME.introMs);
  assert.equal(h.at("stopped"), 2000 + WELCOME.introMs + WELCOME.fadeMs);
  assert.equal(h.at("brief"), h.at("stopped"));
  assert.equal(h.fades.length, WELCOME.fadeSteps);
  assert.equal(h.fades.at(-1), 0);
  for (let i = 1; i < h.fades.length; i++) assert.ok(h.fades[i] < h.fades[i - 1], "the fade only goes down");
  assert.equal(h.calls.brief, 1);
});

test("routine: a slow line delays the song; a short song skips the fade", async () => {
  const slow = harness({ sayMs: 5200 });
  await runWelcome(slow.d, "Welcome home, sir.", "song.mp3");
  assert.equal(slow.at("song"), 5200);
  const short = harness({ endsAt: 12000 });
  await runWelcome(short.d, "Welcome home, sir.", "song.mp3");
  assert.equal(short.at("fade"), undefined);
  assert.ok(short.at("brief") >= 12000 && short.at("brief") < 12000 + WELCOME.pollMs + 1, "the briefing follows the song's end");
});

test("routine: no song (or it fails) still celebrates, sweeps the lights and briefs soon after", async () => {
  for (const [h, song] of [[harness(), ""], [harness({ playErr: "I can't find the song." }), "missing.mp3"]]) {
    await runWelcome(h.d, "Welcome home.", song);
    assert.equal(h.calls.celebrate, 1);
    assert.equal(h.calls.lights, 1);
    assert.equal(h.at("brief"), 2000 + WELCOME.noSongMs);
  }
  const failed = harness({ playErr: "I can't find the song." });
  await runWelcome(failed.d, "Welcome home.", "missing.mp3");
  assert.ok(failed.log.some(([s]) => s === "song: I can't find the song."));
  assert.equal(failed.at("brief"), 2000 + WELCOME.noSongMs);
});

test("routine: 'stop the song' (or saying it again) cancels the rest, with no briefing", async () => {
  const h = harness({ cancelAt: 10000 });
  assert.equal(await runWelcome(h.d, "Welcome home, sir.", "song.mp3"), "cancelled");
  assert.equal(h.calls.brief, 0);
  assert.equal(h.at("fade"), undefined);
  const inFade = harness({ cancelAt: 2000 + WELCOME.introMs + 1000 });
  assert.equal(await runWelcome(inFade.d, "Welcome home, sir.", "song.mp3"), "cancelled");
  assert.equal(inFade.calls.brief, 0);
});

test("ducking: while Argus speaks, works or asks, and while you talk to him; not in quiet follow-up or wake", () => {
  const ui = (phase, status = "", partial = "") => ({ phase, status, partial });
  assert.equal(duckNow(ui("wake", "Listening for “Hey Argus”"), false), false);
  assert.equal(duckNow(ui("command", "Listening for a follow-up…"), false), false, "the follow-up window right after the line");
  assert.equal(duckNow(ui("command", "Listening… speak now"), false), true, "Hey Argus or a clap opened listening");
  assert.equal(duckNow(ui("command", "Listening for a follow-up…", "turn the"), false), true, "live words coming in");
  for (const p of ["working", "confirm", "slot", "ask", "speaking"]) assert.equal(duckNow(ui(p), false), true, p);
  assert.equal(duckNow(ui("wake"), true), true, "his voice is playing");
  assert.equal(duckNow(ui("asleep"), false), false);
});

test("song level: the set volume, 25% of it while ducked, times the fade; eased smoothly", () => {
  assert.equal(songGain(60, false), 0.6);
  assert.equal(songGain(60, true), 0.15);
  assert.equal(songGain(60, false, 0.5), 0.3);
  assert.equal(songGain(80, true, 0.5), 0.1);
  assert.equal(songGain(150, false), 1);
  assert.equal(songGain(60, false, 0), 0);
  // Ducking is quicker than coming back.
  const down = easeGain(0.6, 0.15, 100);
  const up = easeGain(0.15, 0.6, 100);
  assert.ok(0.6 - down > up - 0.15);
  let g = 0.6;
  for (let i = 0; i < 40; i++) g = easeGain(g, 0.15, 50);
  assert.equal(g, 0.15, "it settles exactly on the target");
});

test("volume setting: 60% by default, 0–100, rounded", () => {
  assert.equal(parseVolume(undefined), 60);
  assert.equal(parseVolume(""), 60);
  assert.equal(parseVolume("abc"), 60);
  assert.equal(parseVolume("80"), 80);
  assert.equal(parseVolume("150"), 100);
  assert.equal(parseVolume("-5"), 0);
  assert.equal(parseVolume("42.6"), 43);
  assert.equal(parseVolume("0"), 0);
});

test("song name and the away briefing (2–4 sentences)", () => {
  assert.equal(songName("C:\\Music\\welcome song.mp3"), "welcome song.mp3");
  assert.equal(songName("/home/me/a.ogg"), "a.ogg");
  assert.equal(songName("  "), "");
  assert.equal(awayBriefing("Nothing much happened while you were away.", []), "Nothing much happened while you were away.");
  assert.equal(awayBriefing("", []), "Nothing much happened while you were away.");
  assert.equal(awayBriefing("While you were away: Big.iso finished downloading.", []), "Here's what happened while you were away. Big.iso finished downloading.");
  const long = awayBriefing("While you were away: 3 downloads finished. A reminder rang: stretch. The graphics card ran hot.", ["Your build finished.", "Mail from the bank."]);
  assert.equal(long.match(/[.!?](\s|$)/g).length, 4, long);
  assert.match(long, /^Here's what happened while you were away\. 3 downloads finished\./);
  assert.equal(awayBriefing("Nothing much happened while you were away.", ["Your build finished."]), "Here's what happened while you were away. Your build finished.");
});

/** A fake Tauri invoke for SignalRGB. */
function rgbInvoke(stateReply) {
  const calls = [];
  const inv = async (cmd, args = {}) => {
    calls.push([cmd, args.op ?? args.url, args.value ?? args.id]);
    if (cmd === "argus_rgb" && args.op === "state") {
      if (!stateReply) throw new Error("SignalRGB's API isn't answering.");
      return stateReply;
    }
    return null;
  };
  return { inv, calls };
}

test("lights: no SignalRGB (switch off, or not running) = skipped quietly", async () => {
  const off = rgbInvoke({ data: { id: "e1", attributes: { name: "Rainbow", global_brightness: 70, enabled: true } } });
  assert.equal(await cyanSweep({ invoke: off.inv, rgbOn: false, port: 16038, sleep: async () => {} }), "skipped");
  assert.equal(off.calls.length, 0);
  const down = rgbInvoke(null);
  assert.equal(await cyanSweep({ invoke: down.inv, rgbOn: true, port: 16038, sleep: async () => {} }), "skipped");
  assert.deepEqual(down.calls, [["argus_rgb", "state", undefined]], "only asked, changed nothing");
});

test("lights: cyan sweep up, a hold, then the owner's own scene comes back", async () => {
  const r = rgbInvoke({ data: { id: "e1", attributes: { name: "Rainbow", global_brightness: 70, enabled: true } } });
  let slept = 0;
  assert.equal(await cyanSweep({ invoke: r.inv, rgbOn: true, port: 16038, sleep: async (ms) => void (slept += ms) }), "done");
  const url = r.calls.find(([c]) => c === "argus_rgb_url");
  assert.match(url[1], /^effect\/apply\/Solid%20Color\?color=%232fe6ff&breathe=false/);
  const steps = r.calls.filter(([c, op]) => c === "argus_rgb" && op === "brightness").map(([, , v]) => v);
  assert.deepEqual(steps, [SWEEP.steps[0], ...SWEEP.steps, 70], "dim, the sweep up, then the brightness from before");
  assert.deepEqual(r.calls.slice(-3), [["argus_rgb", "apply", "e1"], ["argus_rgb", "brightness", 70], ["argus_rgb", "enabled", 1]]);
  assert.equal(slept, SWEEP.steps.length * SWEEP.stepMs + SWEEP.holdMs);
});

test("lights: the scene is put back even when the color link fails", async () => {
  const calls = [];
  const inv = async (cmd, args = {}) => {
    calls.push([cmd, args.op]);
    if (args.op === "state") return { data: { id: "e9", attributes: { name: "Neon Shift", global_brightness: 40, enabled: true } } };
    if (cmd === "argus_rgb_url") throw new Error("SignalRGB isn't installed.");
    return null;
  };
  await assert.rejects(cyanSweep({ invoke: inv, rgbOn: true, port: 16038, sleep: async () => {} }));
  assert.deepEqual(calls.slice(-3), [["argus_rgb", "apply"], ["argus_rgb", "brightness"], ["argus_rgb", "enabled"]]);
});

const inputs = (o = {}) => ({ state: "idle", awake: true, mic: 0, voice: 0, bands: null, mood: "neutral", dragging: false, ...o });
function run(m, secs, now, inp = inputs()) {
  for (let i = 0; i < Math.round(secs * 60); i++) m.step(1 / 60, (now.t += 1000 / 60), inp);
}

test("celebration: the boot-up again with pulse bursts for ~3 s, then it settles", () => {
  const m = new HoloModel();
  const now = { t: 0 };
  run(m, 3, now);
  assert.equal(m.boot, 1, "booted");
  assert.equal(m.ripples.length, 0, "settled before");
  const rot0 = m.rot;
  m.celebrate();
  assert.ok(m.boot <= CELEBRATE.bootFrom, "the boot-up starts again");
  assert.equal(m.cele, CELEBRATE.seconds);
  run(m, 0.3, now);
  assert.ok(m.ripples.length >= 1, "a shockwave per burst");
  assert.ok(m.boot > CELEBRATE.bootFrom && m.boot < 1, "drawing itself in");
  run(m, 0.8, now);
  assert.equal(m.boot, 1, "fully drawn quicker than a normal 1.8 s boot");
  const colMid = [...m.col];
  assert.ok(colMid[0] > COLORS.idle[0] + 60, "runs near white while it celebrates");
  let maxFlash = 0;
  for (let i = 0; i < 60; i++) (m.step(1 / 60, (now.t += 1000 / 60), inputs()), (maxFlash = Math.max(maxFlash, m.flash)));
  assert.ok(maxFlash > 0.6, "bright bursts keep beating");
  assert.ok(m.rot - rot0 > 1.1 * 0.55 * 2, "spins faster than idle");
  run(m, 1.5, now);
  assert.equal(m.cele, 0, "over after ~3 s");
  run(m, 3, now);
  assert.equal(m.ripples.length, 0, "settled again");
  assert.ok(Math.abs(m.col[0] - COLORS.idle[0]) < 3, "back to its idle cyan");
});

test("celebration: asleep it doesn't boot up (the window wakes him first); envelope shape", () => {
  const m = new HoloModel();
  const now = { t: 0 };
  m.celebrate();
  run(m, 1, now, inputs({ awake: false }));
  assert.equal(m.boot, 0);
  assert.equal(celeEnvelope(CELEBRATE.seconds), 0);
  assert.equal(celeEnvelope(1.5), 1);
  assert.equal(celeEnvelope(0.5), 0.5);
  assert.equal(celeEnvelope(0), 0);
});
