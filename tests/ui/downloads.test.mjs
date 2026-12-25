// Downloads (Concept 1 "Steam Strip"): sizes, speeds, time left, the bar's text, the page's sections,
// the speed graph and how Retry/Resume run. Run: node --test tests/ui
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  barView, DOWNLOADS_PAGE, EMPTY_SNAPSHOT, estimate, finishedToday, formatBytes, formatDuration, formatSpeed, graphMax,
  graphPaths, initials, kindLabel, limitLabel, mergeSnapshot, percentOf, pushSample, resumeCall, sections, summaryLine,
  took, totalToday, verified,
} from "../../src/lib/downloads.ts";
import { HUBS, palettePages } from "../../src/lib/hubs.ts";
import { placeOf } from "../../src/lib/places.ts";
import { close, load, React, render } from "../screens/harness.mjs";

after(close);

const NOW = new Date(2026, 11, 25, 12, 0, 0).getTime();

function job(over = {}) {
  return {
    id: "j", kind: "model", source: "models", key: "models:j", name: "qwen3.5:4b", total: null, done: 0, speed: 0, eta: null, pct: null,
    state: "queued", dest: null, error: null, phase: null, pausable: true, cancellable: true, capped: true, retry: null,
    queuedAt: NOW, startedAt: null, endedAt: null, ...over,
  };
}
const snap = (over = {}) => ({ ...EMPTY_SNAPSHOT, ...over });

test("sizes, speeds and time left read plainly", () => {
  assert.equal(formatBytes(3_400_000_000), "3.4 GB");
  assert.equal(formatBytes(612_000_000), "612 MB");
  assert.equal(formatBytes(48_000), "48.0 KB");
  assert.equal(formatBytes(900), "900 B");
  assert.equal(formatBytes(null), "");
  assert.equal(formatSpeed(24_600_000), "24.6 MB/s");
  assert.equal(formatSpeed(0), "");
  assert.equal(formatDuration(55), "55 s");
  assert.equal(formatDuration(102), "1 min 42 s");
  assert.equal(formatDuration(120), "2 min");
  assert.equal(formatDuration(7500), "2 h 5 min");
  assert.equal(formatDuration(null), "");
});

test("percent comes from bytes, else the reported percent; done is full", () => {
  assert.equal(percentOf(job({ total: 200, done: 50 })), 25);
  assert.equal(percentOf(job({ pct: 40 })), 40);
  assert.equal(percentOf(job()), null);
  assert.equal(percentOf(job({ state: "done" })), 100);
  assert.equal(percentOf(job({ total: 100, done: 150 })), 100);
});

test("labels, icons and the speed limit names", () => {
  assert.equal(kindLabel("app"), "App");
  assert.equal(kindLabel("update"), "Omnex update");
  assert.equal(kindLabel("weird"), "File");
  assert.equal(initials("Docker Desktop"), "DD");
  assert.equal(initials("qwen3.5:4b"), "QW");
  assert.equal(initials("…"), "⤓");
  assert.equal(limitLabel(0), "No speed limit");
  assert.equal(limitLabel(7), "7 MB/s");
});

test("the page's sections: current, up next, failed and paused, finished", () => {
  const s = snap({
    active: [job({ id: "a", state: "running" }), job({ id: "b" }), job({ id: "c", state: "paused" })],
    history: [job({ id: "d", state: "done", endedAt: NOW - 1000 }), job({ id: "e", state: "failed", endedAt: NOW }), job({ id: "f", state: "cancelled", endedAt: NOW })],
  });
  const sec = sections(s);
  assert.equal(sec.current.id, "a");
  assert.deepEqual(sec.upNext.map((j) => j.id), ["b"]);
  assert.deepEqual(sec.failedPaused.map((j) => j.id), ["c", "e"]);
  assert.deepEqual(sec.finished.map((j) => j.id), ["d"]);
});

test("the summary line counts each group and today's size", () => {
  const s = snap({
    active: [job({ id: "a", state: "running" }), job({ id: "b" }), job({ id: "c" }), job({ id: "p", state: "paused" })],
    history: [
      job({ id: "d", state: "done", total: 2_000_000_000, endedAt: NOW - 60_000 }),
      job({ id: "y", state: "done", total: 5_000_000_000, endedAt: NOW - 2 * 86_400_000 }),
      job({ id: "e", state: "failed", endedAt: NOW }),
    ],
  });
  assert.equal(summaryLine(s, NOW), "1 downloading · 2 up next · 1 paused · 1 failed · 1 finished today (2.0 GB)");
  assert.equal(summaryLine(snap(), NOW), "Nothing downloading");
  assert.deepEqual(finishedToday(s.history, NOW), { count: 1, bytes: 2_000_000_000 });
  assert.match(summaryLine(snap({ active: [job()], held: true }), NOW), /Game mode/);
});

test("the bar shows name, percent, speed, time left and +N more", () => {
  const s = snap({ active: [job({ state: "running", total: 1000, done: 620, speed: 24_600_000, eta: 55 }), job({ id: "b" }), job({ id: "c" })] });
  const v = barView(s);
  assert.equal(v.busy, true);
  assert.equal(v.name, "qwen3.5:4b");
  assert.equal(Math.round(v.pct), 62);
  assert.equal(v.speed, "24.6 MB/s");
  assert.equal(v.left, "55 s left");
  assert.equal(v.more, 2);
  assert.equal(barView(snap()).note, "Nothing downloading");
  assert.equal(barView(snap({ history: [job({ state: "done", name: "sherpa-onnx" })] })).note, "Finished: sherpa-onnx");
  assert.equal(barView(snap({ active: [job()], held: true })).note, "Waiting for Game mode to end");
  assert.equal(barView(snap({ active: [job({ state: "running", phase: "Unpacking…" })] })).left, "Unpacking…");
});

test("events without history keep the last one", () => {
  const prev = snap({ history: [job({ id: "h", state: "done" })] });
  const next = { ...snap(), history: undefined };
  assert.equal(mergeSnapshot(prev, next).history.length, 1);
});

test("the speed graph keeps ten minutes and draws inside its box", () => {
  let list = [];
  for (let i = 0; i <= 700; i += 10) list = pushSample(list, { at: NOW - (700 - i) * 1000, net: 5_000_000, disk: 4_000_000 });
  assert.ok(list.every((s) => NOW - s.at <= 600_000), "older readings drop off");
  const max = graphMax(list);
  assert.equal(max, 6_000_000);
  const { line, area } = graphPaths(list, "net", 800, 100, NOW, max);
  assert.match(line, /^M/);
  assert.match(area, /Z$/);
  for (const [x, y] of line.slice(1).split(" L").map((p) => p.split(",").map(Number))) {
    assert.ok(x >= 0 && x <= 800 && y >= 0 && y <= 100, `${x},${y}`);
  }
  assert.deepEqual(graphPaths([], "net", 800, 100, NOW, 1), { line: "", area: "" });
  assert.equal(graphMax([]), 1_000_000);
});

test("today's total, estimates and time taken", () => {
  const s = snap({ active: [job({ done: 500 })], history: [job({ state: "done", total: 1000, endedAt: NOW })] });
  assert.equal(totalToday(s, NOW), 1500);
  assert.equal(estimate(job({ total: 1000, done: 0 }), 100), 10);
  assert.equal(estimate(job({ total: null }), 100), null);
  assert.equal(took(job({ startedAt: NOW - 19_000, endedAt: NOW })), "19 s");
  assert.equal(took(job()), "");
});

test("Resume uses the live queue; Retry runs the download's own command with a fresh progress channel", () => {
  assert.deepEqual(resumeCall(job({ state: "paused" })), { kind: "control" });
  const r = resumeCall(job({ state: "failed", endedAt: NOW, retry: { command: "installs_install", args: { id: "x" }, channel: "onProgress" } }));
  assert.deepEqual(r, { kind: "retry", command: "installs_install", args: { id: "x" }, channel: "onProgress" });
  assert.equal(resumeCall(job({ state: "failed", endedAt: NOW })), null, "nothing to retry with");
  assert.ok(verified(job({ state: "done" })));
  assert.ok(!verified(job({ state: "done", capped: false, source: "installs" })), "winget apps aren't checked by Omnex");
});

test("the Downloads page is reachable: Installs tabs, Settings place, Ctrl+K and App.tsx", () => {
  assert.ok(HUBS.find((h) => h.id === "installs").tabs.some((t) => t.id === DOWNLOADS_PAGE));
  assert.equal(placeOf(DOWNLOADS_PAGE)?.label, "Settings");
  assert.ok(palettePages(false, false).some((p) => p.id === DOWNLOADS_PAGE));
  const app = fs.readFileSync(new URL("../../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /page === "downloads"/);
  assert.match(app, /import\("\.\/pages\/DownloadsPage"\)/, "the page loads only when opened");
  assert.match(app, /<DownloadsBar/);
});

// ---------- screens ----------

test("screen: the bar and the page show real downloads and send their controls", async () => {
  const live = {
    ...EMPTY_SNAPSHOT,
    net: 24_600_000,
    peak: 41_200_000,
    active: [
      job({ id: "a", state: "running", total: 3_400_000_000, done: 2_108_000_000, speed: 24_600_000, eta: 55, dest: "G:/models/ollama", startedAt: NOW }),
      job({ id: "b", kind: "app", source: "installs", name: "Docker Desktop", total: 612_000_000 }),
    ],
    history: [
      job({ id: "f", state: "failed", name: "Kokoro voices", error: "Checksum didn't match", endedAt: NOW, retry: { command: "installs_install", args: { id: "voice-kokoro" }, channel: "onProgress" } }),
      job({ id: "d", state: "done", name: "sherpa-onnx", total: 384_000_000, startedAt: NOW - 19_000, endedAt: NOW, dest: "D:/AI/sherpa" }),
    ],
  };
  const { SettingsProvider } = await load("src/lib/settings.tsx");
  const { DownloadsBar } = await load("src/components/DownloadsBar.tsx");
  const { DownloadsPage } = await load("src/pages/DownloadsPage.tsx");
  const h = React.createElement;
  const s = await render(h(SettingsProvider, null, h(DownloadsBar), h(DownloadsPage)), {
    settings_get_all: {},
    downloads_list: live,
    downloads_control: null,
    downloads_open_folder: null,
    installs_install: "D:/AI",
  });
  const t = s.text();
  for (const want of ["qwen3.5:4b", "62%", "24.6 MB/s", "55 s left", "+1 more", "Get more in Installs", "Docker Desktop", "Kokoro voices", "Checksum didn't match", "sherpa-onnx", "Verified", "1 downloading · 1 up next · 1 failed"]) {
    assert.ok(t.includes(want), `shows ${want}`);
  }
  await s.click("❚❚ Pause");
  assert.deepEqual(s.sent("downloads_control").at(-1).args, { id: "a", action: "pause" });
  await s.click(s.host.querySelector('[aria-label="Move Docker Desktop to the top"]'));
  assert.deepEqual(s.sent("downloads_control").at(-1).args, { id: "b", action: "top" });
  await s.click("↻ Retry");
  const retry = s.sent("installs_install").at(-1);
  assert.equal(retry.args.id, "voice-kokoro");
  assert.ok(retry.args.onProgress, "a fresh progress channel");
  await s.click(s.host.querySelector('[aria-label="Open the folder of sherpa-onnx"]'));
  assert.deepEqual(s.sent("downloads_open_folder").at(-1).args, { id: "d" });
  await s.unmount();
});

test("after the last byte the bar says Unpacking, not a stuck 100% (owner, 2026-12-25: Kokoro sat at 100%)", () => {
  const v = barView(snap({ active: [job({ state: "running", name: "Kokoro 82M", total: 349_886_476, done: 349_886_476, speed: 0, phase: "Unpacking" })] }));
  assert.equal(Math.round(v.pct), 100);
  assert.equal(v.speed, "");
  assert.equal(v.left, "Unpacking…");
  const rs = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
  assert.match(rs("src-tauri/src/model_slots/fetch.rs"), /dltrack::phase\("Unpacking"\)/);
  assert.match(rs("src-tauri/src/voice_tts.rs"), /dltrack::phase\("Unpacking"\)/);
  assert.match(rs("src/pages/DownloadsPage.tsx"), /j\.phase \? \(/);
});
