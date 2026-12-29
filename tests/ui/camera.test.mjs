// Camera (spec 2026-12-26-camera.md): settings defaults and per-feature permissions, the webcam picker, file names
// and the folder listing, and caption .srt files. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { allowed, backgroundFeatures, cloudOk, decodeCamera, DEFAULT_CAMERA, encodeCamera, FEATURES, holdMs, visionRate } from "../../src/lib/camera/settings.ts";
import { cameraError, cameraLabel, listCameras, pickCamera, sizeLine, videoConstraints } from "../../src/lib/camera/devices.ts";
import { captionsFor, fileName, kindOf, listing, safeName, sizeText } from "../../src/lib/camera/files.ts";
import { captionAt, cleanCues, hasSpeech, srtTime, to16k, toSrt, wrap } from "../../src/lib/camera/captions.ts";

test("defaults: nothing watches in the background, everything is local, the owner's picks", () => {
  const s = decodeCamera({});
  assert.deepEqual(s, DEFAULT_CAMERA);
  assert.equal(s.when.presence, "off");
  assert.equal(s.when.gestures, "off");
  for (const f of FEATURES) assert.equal(s.where[f], "local", `${f} is local by default`);
  assert.deepEqual(backgroundFeatures(s), []);
  assert.equal(s.when.expressions, "off", "expression reading is off by default");
  assert.equal(s.detail, "short");
  assert.equal(s.gpu, "voice", "voice first when the graphics card is busy");
  assert.equal(s.captions, "srt");
  assert.ok(s.sensitivity < 0.5, "few false triggers by default");
});

test("per-feature permissions: background needs 'whenever Omnex runs', a button needs anything but off", () => {
  const s = decodeCamera({ "camera.when.presence": "always", "camera.when.gestures": "use", "camera.when.scan": "off" });
  assert.equal(allowed(s, "presence", true), true);
  assert.equal(allowed(s, "gestures", true), false);
  assert.equal(allowed(s, "gestures", false), true);
  assert.equal(allowed(s, "scan", false), false);
  assert.deepEqual(backgroundFeatures(s), ["presence"]);
  const c = decodeCamera({ "camera.where.showAsk": "ask", "camera.where.scan": "cloud" });
  assert.equal(cloudOk(c, "showAsk", false), false);
  assert.equal(cloudOk(c, "showAsk", true), true);
  assert.equal(cloudOk(c, "scan", false), true);
  assert.equal(cloudOk(c, "presence", true), false, "local only never goes to the cloud");
});

test("settings: broken values fall back, numbers are clamped, encode writes raw keys", () => {
  const s = decodeCamera({ "camera.when.presence": "sometimes", "camera.fps": "999", "camera.sensitivity": "-3", "camera.mirror": "0", "camera.width": "abc" });
  assert.equal(s.when.presence, "off");
  assert.equal(s.fps, 60);
  assert.equal(s.sensitivity, 0);
  assert.equal(s.mirror, false);
  assert.equal(s.width, 1280);
  assert.deepEqual(encodeCamera("when.presence", "always"), ["camera.when.presence", "always"]);
  assert.deepEqual(encodeCamera("greet", false), ["camera.greet", "0"]);
  assert.deepEqual(encodeCamera("fps", 24), ["camera.fps", "24"]);
  assert.deepEqual(encodeCamera("folder", "G:\\Clips"), ["device.camera.folder", "G:\\Clips"], "the folder stays on this computer");
  assert.equal(decodeCamera({ "device.camera.deviceId": "c9" }).deviceId, "c9");
});

test("hold time and detection rate follow the sensitivity and the GPU setting", () => {
  assert.equal(holdMs(0), 700);
  assert.equal(holdMs(1), 250);
  assert.ok(holdMs(DEFAULT_CAMERA.sensitivity) > 500);
  const s = decodeCamera({});
  assert.equal(visionRate(s, { gestures: true, voiceBusy: true, pageOpen: false }), 1, "voice first: the camera slows down");
  assert.equal(visionRate({ ...s, gpu: "camera" }, { gestures: true, voiceBusy: true, pageOpen: false }), 10);
  assert.equal(visionRate(s, { gestures: false, voiceBusy: false, pageOpen: false }), 2, "presence alone checks twice a second");
});

test("webcam picker: labels, the saved camera, constraints and errors", async () => {
  assert.equal(cameraLabel({ label: "HD Pro Webcam C920 (046d:082d)" }, 0), "HD Pro Webcam C920");
  assert.equal(cameraLabel({ label: "" }, 1), "Camera 2");
  let asked = 0;
  let unlocked = false;
  const fake = {
    enumerateDevices: async () => [
      { kind: "audioinput", deviceId: "m1", label: unlocked ? "Mic" : "" },
      { kind: "videoinput", deviceId: "c1", label: unlocked ? "Front cam" : "" },
      { kind: "videoinput", deviceId: "c2", label: unlocked ? "USB cam" : "" },
    ],
    getUserMedia: async () => {
      asked++;
      unlocked = true;
      return { getTracks: () => [{ stop() {} }] };
    },
  };
  const cams = await listCameras(fake);
  assert.equal(asked, 1, "the camera opens once to read the names");
  assert.deepEqual(cams, [{ id: "c1", label: "Front cam" }, { id: "c2", label: "USB cam" }]);
  assert.equal(pickCamera(cams, "c2"), "c2");
  assert.equal(pickCamera(cams, "gone"), "c1");
  assert.equal(pickCamera([], "c2"), "");
  assert.deepEqual(videoConstraints({ deviceId: "c2", width: 1280, height: 720, fps: 30 }), { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, deviceId: { exact: "c2" } });
  assert.equal(videoConstraints({ deviceId: "", width: 640, height: 480, fps: 15 }).deviceId, undefined);
  assert.equal(sizeLine({ width: 1280, height: 720, frameRate: 29.97 }), "1280 × 720 at 30 fps");
  assert.match(cameraError({ name: "NotAllowedError" }), /Privacy → Camera/);
  assert.match(cameraError({ name: "NotReadableError" }), /busy/);
  assert.deepEqual(await listCameras(undefined), []);
});

test("file names, kinds and the folder listing", () => {
  const at = new Date(2026, 11, 26, 14, 5, 9);
  assert.equal(fileName("clip", at), "Omnex clip 2026-12-26 14-05-09.webm");
  assert.equal(fileName("photo", at), "Omnex photo 2026-12-26 14-05-09.png");
  assert.equal(fileName("scan", at), "Omnex scan 2026-12-26 14-05-09.pdf");
  assert.equal(captionsFor("Omnex clip 2026-12-26 14-05-09.webm"), "Omnex clip 2026-12-26 14-05-09.srt");
  assert.equal(kindOf("a.MP4"), "clip");
  assert.equal(kindOf("a.jpeg"), "photo");
  assert.equal(kindOf("notes.txt"), null);
  assert.equal(safeName(fileName("clip", at)), true);
  for (const bad of ["../x.png", "a/b.png", "C:x.png", "x.exe", ".png", "a?.png", ""]) assert.equal(safeName(bad), false, bad);
  assert.equal(sizeText(12_400_000), "12.4 MB");
  assert.equal(sizeText(830_000), "830 KB");
  const files = [
    { name: "Omnex clip 1.webm", path: "p/1", kind: "clip", bytes: 1, modified: 10 },
    { name: "Omnex clip 1.srt", path: "p/1s", kind: "captions", bytes: 1, modified: 11 },
    { name: "Omnex photo 2.png", path: "p/2", kind: "photo", bytes: 1, modified: 20 },
    { name: "loose.srt", path: "p/3", kind: "captions", bytes: 1, modified: 5 },
  ];
  const l = listing(files);
  assert.deepEqual(l.map((f) => f.name), ["Omnex photo 2.png", "Omnex clip 1.webm", "loose.srt"]);
  assert.equal(l[1].captions, "Omnex clip 1.srt");
});

test("captions: SRT times, wrapping, cleaning and the file", () => {
  assert.equal(srtTime(0), "00:00:00,000");
  assert.equal(srtTime(62.345), "00:01:02,345");
  assert.equal(srtTime(3725.5), "01:02:05,500");
  assert.deepEqual(wrap("one two three four five six seven eight nine ten eleven", 20), ["one two three four", "five six seven eight", "nine ten eleven"]);
  const cues = [
    { start: 4, end: 8, text: " and this is the second part " },
    { start: 0, end: 4.5, text: "Hello there, this is a test." },
    { start: 8, end: 12, text: "[BLANK_AUDIO]" },
    { start: 12, end: 16, text: "and this is the second part" },
  ];
  const clean = cleanCues(cues);
  assert.equal(clean.length, 2);
  assert.equal(clean[1].start, 4.5, "no overlap");
  assert.equal(
    toSrt(cues),
    "1\n00:00:00,000 --> 00:00:04,500\nHello there, this is a test.\n\n2\n00:00:04,500 --> 00:00:08,000\nand this is the second part\n",
  );
  assert.equal(captionAt(clean, 5), "and this is the second part");
  assert.equal(captionAt(clean, 30), "");
});

test("captions audio: 48 kHz → 16 kHz and the silence check", () => {
  const s = new Float32Array(48000).fill(0.5);
  const out = to16k(s, 48000);
  assert.equal(out.length, 16000);
  assert.ok(Math.abs(out[100] - 0.5) < 1e-6);
  assert.equal(to16k(s, 16000), s);
  assert.equal(hasSpeech(new Float32Array(1000)), false);
  assert.equal(hasSpeech(new Float32Array(1000).fill(0.2)), true);
});
