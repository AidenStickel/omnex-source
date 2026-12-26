// CRT Bot on the phone, the PC side's pure parts (row 9 of the camera / companion spec): the companion window's report
// for the phone's check-in, pokes / waves / "hi" from the phone, when he comes back from the phone, the phone camera's
// frame split, polling pace and status line, the Camera source setting, the companion's phone switches and the voice
// phrases. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport, doingLine, GAME_ANIMS, PHONE_OPS, playAnim, pokePlan, reportDue, returnDue, BACK_GRACE_MS, REPORT_MS } from "../../src/lib/companion/phoneKit.ts";
import { nextPoll, phoneLine, splitFrame } from "../../src/lib/camera/phoneCam.ts";
import { cameraKey, decodeCamera, DEFAULT_CAMERA, encodeCamera } from "../../src/lib/camera/settings.ts";
import { COMPANION_DEFAULTS, decodeCompanion } from "../../src/lib/companion/settings.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";

test("the phone's ops match the Rust side's list", () => {
  assert.deepEqual([...PHONE_OPS], ["poke", "wave", "hi", "handoff", "back"]);
});

test("pokes, waves and hi from the phone: an animation and a line", () => {
  assert.deepEqual(pokePlan("poke"), { state: "poke", say: "Hey! A poke from your phone." });
  assert.equal(pokePlan("wave").state, "waving");
  assert.equal(pokePlan("hi", "Sam").say, "Hi, Sam! I see you on your phone.");
  assert.equal(pokePlan("hi", "  ").say, "Hi! I see you on your phone.");
  assert.equal(pokePlan("reset"), null, "nothing else");
});

test("a linked phone game plays only CRT Bot's game moves here", () => {
  assert.equal(playAnim("play:rps_rock"), "rps_rock");
  assert.equal(playAnim("play:trophy"), "trophy");
  assert.equal(playAnim("play:shutdown"), null, "not a game move");
  assert.equal(playAnim("rps_rock"), null);
  assert.equal(GAME_ANIMS.length, 15);
});

test("he comes back from the phone when you use the PC again, not right after he left", () => {
  assert.equal(returnDue(true, 0, BACK_GRACE_MS + 1), true);
  assert.equal(returnDue(true, 0, 5000), false, "grace time: you may still be putting the mouse down");
  assert.equal(returnDue(true, 30, BACK_GRACE_MS + 1), false, "still away from the PC");
  assert.equal(returnDue(false, 0, BACK_GRACE_MS + 1), false, "not on the phone");
});

test("the report says what he's doing in plain words", () => {
  assert.equal(doingLine("typing", false, true, false), "Typing along while you work");
  assert.equal(doingLine("rps_rock", false, true, false), "Playing rock paper scissors");
  assert.equal(doingLine("idle", true, true, false), "Napping");
  assert.equal(doingLine("idle", false, false, false), "Hiding off screen");
  assert.equal(doingLine("moving", false, true, true), "With you on your phone");
  assert.equal(doingLine("idle", false, true, false), "Hanging out on your desktop");
  const r = buildReport({ state: "headphones", emo: "joyful", k: 0.6666, asleep: false, visible: true, onPhone: false, seenAt: 5, mode: "" });
  assert.equal(r.k, 0.67);
  assert.equal(r.doing, "Grooving to music");
  assert.equal(r.seenAt, 5);
  // Sent at once on a change, else every few seconds.
  assert.equal(reportDue({ key: "a", at: 0 }, "b", 10), true);
  assert.equal(reportDue({ key: "a", at: 0 }, "a", 10), false);
  assert.equal(reportDue({ key: "a", at: 0 }, "a", REPORT_MS), true);
});

test("phone camera: the picture number and JPEG are split; polling slows while waiting", () => {
  const b = new Uint8Array(8 + 6);
  b[0] = 0x2c; b[1] = 0x01; // 300
  b.set([0xff, 0xd8, 0xff, 0xe0, 1, 2], 8);
  const f = splitFrame(b.buffer);
  assert.equal(f.seq, 300);
  assert.deepEqual([...f.jpeg.slice(0, 2)], [0xff, 0xd8]);
  assert.equal(splitFrame(new Uint8Array(0)), null, "nothing new");
  assert.equal(splitFrame(null), null);
  const bad = new Uint8Array(12);
  assert.equal(splitFrame(bad), null, "not a JPEG");
  assert.ok(nextPoll(true, true) < nextPoll(false, true));
  assert.ok(nextPoll(false, false) >= 300, "waiting for the phone: ask slowly");
  assert.match(phoneLine(null, false), /Turn the camera on/);
  assert.match(phoneLine({ connected: false }, true), /Waiting for your phone/);
  assert.equal(phoneLine({ connected: true, fps: 11.6, device: "Pixel 9" }, true), "Phone camera connected (Pixel 9) · 12 pictures a second.");
});

test("Camera source: this PC by default, the phone on purpose, kept on this PC only", () => {
  assert.equal(DEFAULT_CAMERA.source, "pc");
  assert.equal(decodeCamera({}).source, "pc");
  assert.equal(decodeCamera({ "device.camera.source": "phone" }).source, "phone");
  assert.equal(decodeCamera({ "device.camera.source": "drone" }).source, "pc", "unknown values fall back");
  assert.equal(cameraKey("source"), "device.camera.source", "never synced to the Mac or the phone");
  assert.deepEqual(encodeCamera("source", "phone"), ["device.camera.source", "phone"]);
});

test("the companion's phone switches are on by default and can be turned off", () => {
  assert.equal(COMPANION_DEFAULTS.phoneHandoff, true);
  assert.equal(COMPANION_DEFAULTS.phonePokes, true);
  assert.equal(COMPANION_DEFAULTS.phoneAlerts, true);
  const s = decodeCompanion({ "companion.phonePokes": "0", "companion.phoneHandoff": "0" });
  assert.equal(s.phonePokes, false);
  assert.equal(s.phoneHandoff, false);
  assert.equal(s.phoneAlerts, true);
});

test("voice: go to my phone, come back, use the phone camera", () => {
  installCompanion();
  installCameraVoice();
  const step = (t) => {
    const m = matchCommand(t);
    return m?.steps?.[0] ?? m;
  };
  const comp = (t) => {
    const s = step(t);
    return s?.action === "companion" ? `${s.args.op}:${s.args.arg ?? ""}` : null;
  };
  const cam = (t) => {
    const s = step(t);
    return s?.action === "camera" ? `${s.args.op}:${s.args.arg ?? ""}` : null;
  };
  assert.equal(comp("go to my phone"), "phone:handoff");
  assert.equal(comp("bot go over to my phone"), "phone:handoff");
  assert.equal(comp("come with me to my phone"), "phone:handoff");
  assert.equal(comp("come back from my phone"), "phone:back");
  assert.equal(comp("come back"), "show:", "plain come back still shows him");
  assert.equal(cam("use my phone camera"), "source:phone");
  assert.equal(cam("use the phone as the camera"), "source:phone");
  assert.equal(cam("use the pc camera"), "source:pc");
  assert.equal(cam("stop using the phone camera"), "source:pc");
});
