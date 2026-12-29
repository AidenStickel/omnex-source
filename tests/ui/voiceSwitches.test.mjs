// Voice page: one on/off switch for every voice setting, and the microphone/speaker choice (owner, 2026-12-25).
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { switchChange, switchRows } from "../../src/lib/voice/v3/allSwitches.ts";
import { applyVoiceSettings, audioSetup, micConstraints, parseGain, switchOn, SWITCHES } from "../../src/lib/voice/v3/switches.ts";
import { addCorrection, parseBrain, recordUse } from "../../src/lib/voice/v3/learning.ts";
import { remember } from "../../src/lib/voice/smart.ts";

const read = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("every switch is on by default and each one can be turned off", () => {
  applyVoiceSettings({});
  for (const s of SWITCHES) assert.equal(switchOn(s.id), true, s.id);
  applyVoiceSettings({ "device.voice.sw.sounds": "0", "device.voice.sw.bargeIn": "0" });
  assert.equal(switchOn("sounds"), false);
  assert.equal(switchOn("bargeIn"), false);
  assert.equal(switchOn("askAgain"), true);
  applyVoiceSettings({});
});

test("the Everything on/off list covers every voice setting with a label", () => {
  const rows = switchRows({ "device.voice.enabled": "1" });
  const ids = rows.map((r) => r.id);
  for (const id of ["enabled", "wake", "hotkey", "micButton", "followUp", "liveWords", "askAgain", "understand", "speak", "shortReplies", "fastQuick", "sounds", "bargeIn", "learnFixes", "memory", "autoCommands", "saveAudio"]) assert.ok(ids.includes(id), id);
  for (const r of rows) assert.ok(r.label && r.group, r.id);
  assert.equal(rows.find((r) => r.id === "enabled").on, true);
  assert.equal(rows.find((r) => r.id === "saveAudio").on, false, "recordings stay off by default");
  assert.equal(rows.find((r) => r.id === "speak").on, true);
});

test("a choice turns off to its off value and back on to what it was", () => {
  let raw = { "device.voice.speaking": "natural" };
  const off = switchChange(raw, "speak", false);
  assert.equal(off["device.voice.speaking"], "off");
  raw = { ...raw, ...off };
  assert.equal(switchRows(raw).find((r) => r.id === "speak").on, false);
  assert.equal(switchChange(raw, "speak", true)["device.voice.speaking"], "natural", "back to Kokoro, not the default");
  assert.equal(switchChange({ "device.voice.speaking": "off" }, "speak", true)["device.voice.speaking"], "server", "nothing remembered: the default voice");
  assert.equal(switchChange({ "device.voice.start": "wake" }, "wake", false)["device.voice.start"], "hotkey");
  assert.equal(switchChange({}, "understand", false)["device.voice.understanding"], "off");
});

test("plain switches and Omnex making commands by itself", () => {
  assert.deepEqual(switchChange({}, "sounds", false), { "device.voice.sw.sounds": "0" });
  assert.deepEqual(switchChange({}, "liveWords", false), { "device.voice.liveWords": "false" });
  assert.deepEqual(switchChange({}, "saveAudio", true), { "device.voice.saveAudio": "1" });
  const off = switchChange({ "device.voice.auto": JSON.stringify({ when: "daily", time: "08:00" }) }, "autoCommands", false);
  assert.equal(JSON.parse(off["device.voice.auto"]).when, "asked");
  assert.equal(JSON.parse(off["device.voice.auto"]).time, "08:00", "the rest is kept");
  const on = switchChange(off, "autoCommands", true);
  assert.equal(JSON.parse(on["device.voice.auto"]).when, "daily", "back to daily");
});

test("learning and memory stop when switched off", () => {
  const b = parseBrain("");
  applyVoiceSettings({ "device.voice.sw.learnFixes": "0", "device.voice.sw.memory": "0" });
  assert.equal(addCorrection(b, "tai pillow", "open notepad", "fix"), b);
  assert.equal(recordUse(b, [{ action: "open_page", args: { page: "notes" } }]), b);
  const mem = { last: null };
  assert.equal(remember(mem, [{ action: "open_page", args: { page: "notes" } }]), mem);
  applyVoiceSettings({});
  assert.notEqual(addCorrection(b, "tai pillow", "open notepad", "fix"), b);
});

test("the chosen microphone, the boost and the speaker", () => {
  assert.deepEqual(applyVoiceSettings({ "device.voice.micId": "yeti", "device.voice.micGain": "2.5" }), { micChanged: true, speakerChanged: false });
  assert.equal(audioSetup().micGain, 2.5);
  assert.deepEqual(micConstraints().deviceId, { exact: "yeti" });
  assert.equal(micConstraints("").deviceId, undefined, "empty = the system default");
  assert.equal(micConstraints().echoCancellation, true, "cleanup stays on");
  assert.deepEqual(applyVoiceSettings({ "device.voice.micId": "yeti", "device.voice.micGain": "2.5", "device.voice.speakerId": "hdmi" }), { micChanged: false, speakerChanged: true });
  assert.equal(parseGain("9"), 4);
  assert.equal(parseGain("0.2"), 1);
  assert.equal(parseGain(undefined), 1);
  applyVoiceSettings({});
});

test("the mic, the speaker and the switches are wired in", () => {
  const mic = read("src/lib/voice/v3/mic.ts");
  assert.match(mic, /micConstraints\(want\)/);
  assert.match(mic, /createGain\(\)[\s\S]*micGain/);
  assert.match(mic, /switchOn\("sounds"\)/);
  assert.match(read("src/lib/voice/v3/speaker.ts"), /routeOutput\(a\)/);
  const ctl = read("src/lib/voice/controller.ts");
  assert.match(ctl, /switchOn\("bargeIn"\)/);
  assert.match(ctl, /switchOn\("askAgain"\)/);
  const vc = read("src/components/VoiceControl.tsx");
  assert.match(vc, /applyVoiceSettings\(raw\)/);
  assert.match(vc, /switchOn\("hotkey"\)/);
  assert.match(vc, /switchOn\("micButton"\)/);
});

test("downloads: the voice line, the switch and the Voice page sheet", async () => {
  const { downloadLine, DOWNLOAD_DONE } = await import("../../src/lib/voice/v3/switches.ts");
  assert.equal(downloadLine({ name: "LM Studio", ok: true }), "LM Studio finished downloading.");
  assert.equal(downloadLine({ name: "qwen3.5:4b", ok: false }), "qwen3.5:4b didn't finish downloading.");
  assert.equal(downloadLine({}), "A download finished downloading.");
  assert.equal(DOWNLOAD_DONE, "omnex:download-done");
  assert.ok(switchRows({}).some((r) => r.id === "downloadVoice" && r.on));
  assert.match(read("src/components/VoiceControl.tsx"), /switchOn\("downloadVoice"\)/);
  const page = read("src/pages/VoicePage.tsx");
  assert.match(page, /SwitchesSheet/);
  assert.match(page, /ModelPickers/);
});

test("the voice pill sits above the Downloads bar, not over it", () => {
  assert.match(read("src/downloadsBar.css"), /body:has\(\.dl-bar\) \.vc-root \{ bottom: 60px; \}/);
});
