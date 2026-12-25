// N197 Setup wizard: the screen's rules. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  STEPS, EXTRAS, hardwareLines, speedLine, licenseLine, downloadBytes, canDownload, nextStep, errorAdvice, progressLine, choiceOf,
} from "../../src/lib/setupWizard.ts";

const choice = (id, over = {}) => ({
  id, name: id, params: "8B", downloadBytes: 5_027_783_488, memoryBytes: 6_027_783_488, place: "gpu", speedLow: 21, speedHigh: 39,
  fitsMemory: true, fitsDisk: true, license: "Apache 2.0: free for personal and business use.", licenseNote: "", ...over,
});
const scan = (over = {}) => ({
  hardware: { gpu: "AMD Radeon RX 6600", brand: "amd", vramMb: 8176, unified: false, ramBytes: 17_179_869_184, cores: 12, freeDisk: 412_300_000_000, folder: "D:\\Omnex Home AI" },
  recommendation: { pick: choice("qwen3-8b"), choices: [choice("qwen3-4b", { downloadBytes: 2_497_280_256 }), choice("qwen3-8b")], notes: [], blocked: null },
  running: [], engineProgram: null, engineBytes: 151_191_983, engineHint: null, downloaded: [],
  ...over,
});

test("five steps, in order: computer, model, download, test, extras", () => {
  assert.deepEqual(STEPS.map(s => s.id), ["computer", "model", "download", "test", "extras"]);
  assert.ok(STEPS.every(s => s.title.length > 0));
});

test("the computer step shows the card, its memory, the RAM and the free disk", () => {
  const lines = hardwareLines(scan().hardware);
  assert.deepEqual(lines.map(l => l.label), ["Graphics card", "RAM", "Free disk"]);
  assert.equal(lines[0].value, "AMD Radeon RX 6600, 8.6 GB");
  assert.equal(lines[1].value, "17.2 GB");
  assert.equal(lines[2].value, "412.3 GB free in D:\\Omnex Home AI");
});

test("no card: the screen says the processor runs the model", () => {
  const lines = hardwareLines({ ...scan().hardware, gpu: null, vramMb: null });
  assert.match(lines[0].value, /None found/);
  assert.match(lines[0].value, /processor/);
  assert.match(speedLine(choice("qwen3-4b", { place: "cpu", speedLow: 7, speedHigh: 12 })), /^About 7–12 words a second on the processor \(estimate\)$/);
  assert.equal(hardwareLines({ ...scan().hardware, freeDisk: null })[2].value, "Unknown");
});

test("8 GB and 24 GB cards: the speed line names the graphics card", () => {
  assert.equal(speedLine(choice("qwen3-8b")), "About 21–39 words a second on the graphics card (estimate)");
  const big = hardwareLines({ ...scan().hardware, gpu: "NVIDIA GeForce RTX 3090", vramMb: 24576 });
  assert.equal(big[0].value, "NVIDIA GeForce RTX 3090, 25.8 GB");
  assert.match(hardwareLines({ ...scan().hardware, gpu: "Apple silicon", vramMb: null, unified: true })[0].value, /shares the RAM/);
});

test("every model shows its license, plus any extra terms", () => {
  assert.equal(licenseLine(choice("a")), "License: Apache 2.0: free for personal and business use.");
  assert.equal(licenseLine(choice("b", { licenseNote: "Coding-assistant products need a separate license." })),
    "License: Apache 2.0: free for personal and business use. Coding-assistant products need a separate license.");
});

test("the download size adds the engine only when it's still needed and skips files already here", () => {
  assert.equal(downloadBytes(scan(), choice("qwen3-8b")), 5_027_783_488 + 151_191_983);
  assert.equal(downloadBytes(scan({ engineBytes: 0 }), choice("qwen3-8b")), 5_027_783_488);
  assert.equal(downloadBytes(scan({ engineBytes: 0, downloaded: ["qwen3-8b"] }), choice("qwen3-8b")), 0);
});

test("full disk: no download, with the reason; another model that fits is allowed", () => {
  const full = scan({ recommendation: { pick: null, choices: [choice("qwen3-1.7b", { fitsDisk: false })], notes: [], blocked: "Not enough free space. The smallest model needs about 3.0 GB." } });
  assert.deepEqual(canDownload(full, choiceOf(full, "qwen3-1.7b")), { ok: false, reason: "Not enough free space. The smallest model needs about 3.0 GB." });
  const s = scan();
  assert.deepEqual(canDownload(s, choiceOf(s, "qwen3-4b")), { ok: true });
  const tight = scan({ recommendation: { ...s.recommendation, choices: [choice("qwen3-14b", { fitsDisk: false })] } });
  assert.equal(canDownload(tight, choiceOf(tight, "qwen3-14b")).ok, false);
  assert.match(canDownload(tight, choiceOf(tight, "qwen3-14b")).reason, /free space/);
  assert.equal(canDownload(s, undefined).ok, false);
  // On a Mac without llama.cpp, the hint is the reason.
  const mac = scan({ engineHint: "Install llama.cpp first: brew install llama.cpp" });
  assert.deepEqual(canDownload(mac, choiceOf(mac, "qwen3-8b")), { ok: true });
});

test("a home AI that already runs skips the download; otherwise every step comes in order", () => {
  assert.equal(nextStep("computer", { useRunning: false }), "model");
  assert.equal(nextStep("model", { useRunning: false }), "download");
  assert.equal(nextStep("model", { useRunning: true }), "test");
  assert.equal(nextStep("download", { useRunning: false }), "test");
  assert.equal(nextStep("test", { useRunning: false }), "extras");
  assert.equal(nextStep("extras", { useRunning: false }), "extras");
});

test("lost connection, full disk and a stopped download each say what to do", () => {
  assert.match(errorAdvice("Omnex lost the connection to the home AI. Press Try again."), /AI & Setup/);
  assert.match(errorAdvice("Not enough free space: this needs about 6.0 GB and the drive has 2.0 GB free."), /another folder/);
  assert.match(errorAdvice("The download of Qwen3-8B-Q4_K_M.gguf stopped at 1200 of 5027 MB. Press Install again to resume."), /picks up where it stopped/);
  assert.match(errorAdvice("Couldn't reach the download: error sending request"), /internet/);
  assert.equal(errorAdvice("Something else"), "");
});

test("progress lines show the percent when there is one", () => {
  assert.equal(progressLine({ stage: "download", pct: 42.4, line: "Downloaded 2100 of 5027 MB" }), "42% · Downloaded 2100 of 5027 MB");
  assert.equal(progressLine({ stage: "start", pct: null, line: "Starting" }), "Starting");
  assert.equal(progressLine(null), "");
});

test("three extras: pictures, Library and phone, each opening its page", () => {
  assert.deepEqual(EXTRAS.map(e => [e.id, e.page]), [["pictures", "images"], ["library", "library"], ["phone", "server"]]);
  assert.ok(EXTRAS.every(e => e.title && e.about));
});
