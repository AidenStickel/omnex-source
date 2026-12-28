// Which microphone voice control hears through (owner, 2026-12-28: "voice control is bypassing my muted mic": no mic
// was saved in the main Omnex, so it listened through the webcam while the Yeti was muted). The picked mic is found
// by its saved id or, when ids change, by its saved name; the Voice page and the voice panel say which mic is in
// use and warn when it isn't the picked one. Mic off really stops hearing (no wake, no claps). Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, settle } from "../screens/harness.mjs";

after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
const { mockIPC } = await import("@tauri-apps/api/mocks");
mockIPC(async () => null);
const sw = { ...(await load("src/lib/voice/v3/switches.ts")), ...(await load("src/lib/voice/v3/micPick.ts")) };
const mic = await load("src/lib/voice/v3/mic.ts");

const YETI = { deviceId: "yeti-1", label: "Microphone (Yeti Stereo Microphone) (046d:0ab1)", kind: "audioinput" };
const CAM = { deviceId: "cam-1", label: "Microphone (NexiGo N60 FHD Webcam)", kind: "audioinput" };
const DEF = { deviceId: "default", label: "Default - Microphone (NexiGo N60 FHD Webcam)", kind: "audioinput" };

test("names compare loosely (Windows' Default - prefix, USB ids, case)", () => {
  assert.equal(sw.micLabelKey("Default - Microphone (Yeti Stereo Microphone) (046d:0ab1)"), "microphone (yeti stereo microphone)");
  assert.equal(sw.micLabelKey("  microphone  (Yeti Stereo Microphone) "), "microphone (yeti stereo microphone)");
});

test("the picked mic: by id when it's here, else by name, else the default", () => {
  const mics = [DEF, CAM, YETI];
  assert.deepEqual(sw.pickMic(mics, "yeti-1", "x"), { id: "yeti-1", how: "id" });
  assert.deepEqual(sw.pickMic(mics, "old-hashed-id", "Microphone (Yeti Stereo Microphone)"), { id: "yeti-1", how: "label" }, "another copy of Omnex, other ids");
  assert.deepEqual(sw.pickMic(mics, "", "Microphone (Yeti Stereo Microphone) (046d:0ab1)"), { id: "yeti-1", how: "label" });
  assert.deepEqual(sw.pickMic([DEF, CAM], "yeti-1", "Microphone (Yeti Stereo Microphone)"), { id: "", how: "default" }, "unplugged");
  assert.deepEqual(sw.pickMic(mics, "", ""), { id: "", how: "default" }, "nothing picked");
  assert.deepEqual(sw.pickMic(mics, "", "Default - Microphone (NexiGo N60 FHD Webcam)"), { id: "cam-1", how: "label" }, "never the Default stand-in");
});

test("what the page and the panel say about the mic in use", () => {
  const none = sw.micNote({ label: CAM.label, how: "default", picked: { id: "", label: "" } });
  assert.equal(none.warn, true);
  assert.match(none.text, /system default mic: Microphone \(NexiGo/);
  const gone = sw.micNote({ label: CAM.label, how: "default", picked: { id: "yeti-1", label: "Yeti" } });
  assert.equal(gone.warn, true);
  assert.match(gone.text, /The mic you picked \(Yeti\) isn't here/);
  assert.deepEqual(sw.micNote({ label: YETI.label, how: "label", picked: { id: "old", label: "Yeti" } }), { text: `Listening through ${YETI.label}.`, warn: false });
  assert.equal(sw.micNote(null), null);
});

test("the saved name is read with the id, and a name change reopens the mic", () => {
  const a = sw.applyVoiceSettings({ "device.voice.micId": "yeti-1", "device.voice.micLabel": "Yeti" });
  assert.equal(sw.audioSetup().micLabel, "Yeti");
  assert.equal(a.micChanged, true);
  assert.equal(sw.applyVoiceSettings({ "device.voice.micId": "yeti-1", "device.voice.micLabel": "Yeti" }).micChanged, false);
  assert.equal(sw.applyVoiceSettings({ "device.voice.micId": "yeti-1", "device.voice.micLabel": "Yeti 2" }).micChanged, true);
});

function fakeDevices(list) {
  const asked = [];
  const md = {
    enumerateDevices: async () => list,
    getUserMedia: async (c) => {
      asked.push(c.audio);
      const want = c.audio.deviceId?.exact;
      const dev = want ? list.find((d) => d.deviceId === want) : list.find((d) => d.deviceId === "default") ?? list[0];
      if (!dev) throw Object.assign(new Error("gone"), { name: "OverconstrainedError" });
      const label = want ? dev.label : (list.find((d) => d.deviceId !== "default" && d.label && dev.label.endsWith(d.label)) ?? dev).label;
      return { getAudioTracks: () => [{ label, stop() {} }], getTracks: () => [{ stop() {} }] };
    },
  };
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: md });
  return asked;
}

test("opening: a stale id finds the Yeti by name; nothing saved says it uses the default (the webcam)", async () => {
  let asked = fakeDevices([DEF, CAM, YETI]);
  sw.applyVoiceSettings({ "device.voice.micId": "hashed-in-another-copy", "device.voice.micLabel": "Microphone (Yeti Stereo Microphone)" });
  await mic.openMicStream();
  assert.equal(asked[0].deviceId.exact, "yeti-1");
  assert.equal(mic.micInUse().how, "label");
  assert.equal(mic.micInUse().label, YETI.label);

  asked = fakeDevices([DEF, CAM, YETI]);
  sw.applyVoiceSettings({});
  await mic.openMicStream();
  assert.equal(asked[0].deviceId, undefined, "the system default");
  assert.equal(mic.micInUse().how, "default");
  assert.match(sw.micNote(mic.micInUse()).text, /NexiGo/);
});

test("Mic off stops hearing: the mic closes, frames do nothing, and claps don't wake it", async () => {
  const { VoiceController } = await load("src/lib/voice/controller.ts");
  const { installClapWake } = await load("src/lib/voice/v3/clapWake.ts");
  const c = new VoiceController();
  c.prefs = { ...c.prefs, enabled: true, speaking: "off", followUp: false };
  c.engines = { ...c.engines, wake: true, hotkey: true, hearing: "local", speaking: "off" };
  let closed = 0;
  c.openMic = async () => {
    c.mic = { close: () => closed++, frameMs: 43, rate: 16000, sound() {} };
    c.vad = { retime() {}, reset() {}, push: () => ({}) };
    return true;
  };
  let woke = 0;
  c.listen = async () => void woke++;
  await c.idle();
  assert.equal(c.ui.phase, "wake");

  const before = mic.micTaps.size;
  await installClapWake(c, { "device.voice.clapWake": "1" });
  await installClapWake(c, { "device.voice.clapWake": "1" });
  assert.equal(mic.micTaps.size, before + 1, "one clap hook however often settings load");

  const RATE = 16000;
  const quiet = (ms) => Float32Array.from({ length: Math.round((ms / 1000) * RATE) }, () => (Math.random() - 0.5) * 0.006);
  const clap = () => Float32Array.from({ length: Math.round(0.06 * RATE) }, (_, i) => (Math.random() - 0.5) * 0.5 * Math.exp(-i / (0.008 * RATE)));
  const feed = (parts) => parts.forEach((p) => mic.micTaps.forEach((t) => t(p, RATE)));
  feed([quiet(800), clap(), quiet(250), clap(), quiet(700)]);
  assert.equal(woke, 1, "a double clap wakes it while it waits for the wake phrase");

  c.pauseWake();
  await settle(10);
  assert.equal(c.ui.phase, "asleep");
  assert.equal(c.ui.wakePaused, true);
  assert.equal(closed, 1, "the microphone is closed");
  assert.equal(c.mic, null);
  c.onFrame(new Float32Array(2048).fill(0.4));
  assert.equal(c.preroll.length, 0, "a frame that still arrives is ignored");
  feed([quiet(2000), clap(), quiet(250), clap(), quiet(700)]);
  assert.equal(woke, 1, "claps don't wake it while the mic is off");
  c.shutdown();
});
