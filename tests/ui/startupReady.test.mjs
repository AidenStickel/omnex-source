// Ready on open + Close (owner, 2026-12-27): the settings and their defaults, the page's own parts (Argus out, voice
// control listening), the "Systems coming online" checklist from the Rust rows, Argus's last line with the form of
// address, and the busy question's page side. Spec: docs/superpowers/specs/2026-12-27-ready-on-open.md.
import test from "node:test";
import assert from "node:assert/strict";
import {
  addressOf, allDone, busyReply, cameraRow, CLOSE_SWITCHES, COMMANDS, decodeFront, finalLine, frontWrites, lines, OPEN_SWITCHES, panelLines, switchOn,
} from "../../src/lib/startup/plan.ts";

const row = (key, group, state, detail = "", name = key) => ({ key, group, name, state, detail });

test("every switch defaults to the owner's answers and lives on this computer only", () => {
  for (const s of [...OPEN_SWITCHES, ...CLOSE_SWITCHES]) {
    assert.ok(s.key.startsWith("device."), `${s.key} never syncs`);
    assert.equal(s.def, true, `${s.key} is on by default`);
    assert.equal(switchOn({}, s), true);
    assert.equal(switchOn({ [s.key]: "0" }, s), false);
    assert.ok(s.label.length <= 48, "short labels");
  }
  assert.ok(!CLOSE_SWITCHES.some((s) => /lights|signalrgb/i.test(s.key)), "SignalRGB keeps running at close");
  assert.ok(COMMANDS.every((c) => c.key.startsWith("device.startup.") && !/[A-Z]:\\(OmnexWork|Apps)/.test(c.example)), "no personal paths in the app");
  const f = decodeFront({});
  assert.deepEqual(f, { on: true, argus: true, listen: true, camera: true, checklist: true, closeCamera: true });
  assert.deepEqual(decodeFront({ "device.startup.on": "0" }), { on: false, argus: false, listen: false, camera: false, checklist: false, closeCamera: true }, "the master switch");
});

test("Argus comes out and voice control listens for the wake word, writing only what changed", () => {
  const f = decodeFront({});
  assert.deepEqual(frontWrites(f, {}), [["companion.on", "1"], ["companion.character", "hologram"], ["device.voice.enabled", "1"], ["device.voice.start", "wake"]]);
  assert.deepEqual(frontWrites(f, { "companion.on": "1", "companion.character": "hologram", "device.voice.enabled": "1", "device.voice.start": "wake" }), []);
  assert.deepEqual(frontWrites(decodeFront({ "device.startup.argus": "0", "device.startup.listen": "0" }), {}), []);
});

test("the camera row: on, forced off (Argus and voice still on), switched off, or the reason", () => {
  const f = decodeFront({});
  assert.equal(cameraRow(f, false).state, "started");
  const forced = cameraRow(f, true);
  assert.equal(forced.state, "running");
  assert.match(forced.detail, /forced off/);
  assert.equal(cameraRow(decodeFront({ "device.startup.argus": "0", "device.startup.listen": "0", "device.startup.camera": "0" }), false).state, "off");
  assert.equal(cameraRow(f, false, "No camera found").state, "failed");
});

test("the checklist: one line per group, … while starting, ✓ when all run, ✗ with one short reason", () => {
  const rows = [
    row("speech", "voice", "running"),
    row("orpheus-model", "voice", "starting"),
    row("ollama", "brain", "started"),
    row("warm-quick", "brain", "loaded"),
    row("docker", "sync", "off"),
    row("tailscale", "sync", "off"),
    row("lights", "lights", "missing", "SignalRGB isn't installed.", "SignalRGB"),
    row("camera", "camera", "started"),
  ];
  const ls = lines(rows);
  assert.deepEqual(ls.map((l) => l.label), ["Voice", "Brain", "Camera", "Lights"], "a group switched off is left out");
  assert.deepEqual(panelLines(ls), ["Voice …", "Brain ✓", "Camera ✓", "Lights ✗ SignalRGB: SignalRGB isn't installed."]);
  assert.equal(allDone(ls), false);
  rows[1].state = "failed";
  rows[1].detail = "It didn't answer on port 8094 within 90 seconds. ".repeat(3);
  const done = lines(rows);
  assert.equal(allDone(done), true);
  assert.ok(panelLines(done)[0].length <= 90, "fits the panel's line");
  assert.equal(finalLine(done, ", sir"), "Systems ready, sir, except Voice and Lights.");
  assert.equal(finalLine(lines(rows.filter((r) => r.group !== "voice" && r.group !== "lights")), ", sir"), "All systems ready, sir.");
});

test("the form of address: sir, the first name, or nothing", () => {
  assert.equal(addressOf(undefined, ""), ", sir", "sir by default");
  assert.equal(addressOf("name", "Sam Smith"), ", Sam");
  assert.equal(addressOf("name", ""), "");
  assert.equal(addressOf("none", "Sam"), "");
  assert.equal(finalLine([], ""), "All systems ready.");
});

test("closing: the page reports builds and a playing song; Rust counts downloads", () => {
  assert.deepEqual(busyReply(true, false, true), { downloads: 0, builds: 1, song: true });
  assert.deepEqual(busyReply(true, true, false), { downloads: 0, builds: 2, song: false });
  assert.deepEqual(busyReply(false, false, false), { downloads: 0, builds: 0, song: false });
});
