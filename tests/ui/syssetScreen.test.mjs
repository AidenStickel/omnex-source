// Pill Tabs phase 2, P2-E: Clean Slate Settings (the category list) and System Health (stat tiles, clean-up line,
// server, downloads and storage panels), on the real components with fake Omnex parts.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
const G = 1024 ** 3;
const drive = (m, name, free, total) => ({ mountPoint: m, name, fileSystem: "NTFS", kind: "SSD", removable: false, readOnly: false, totalBytes: total * G, availableBytes: free * G, usedBytes: (total - free) * G });
const HW = { cpu: 22, memUsed: 21 * G, memTotal: 64 * G, cpuTempC: null, gpus: [{ name: "RX 6600", load: 40, usedMb: 6554, totalMb: 8192, heatC: 58 }] };

test("the shown category: a hub's gear puts its own first, the glove command adds one at the end", async () => {
  const { pickCategory } = await load("src/components/sysset/settingsGroups.ts");
  const ids = ["general", "appearance", "startup", "gloves", "data"];
  assert.equal(pickCategory(null, null, ids), "general", "nothing saved");
  assert.equal(pickCategory(["startup", "appearance"], "appearance", ids), "startup", "the gear's category comes first");
  assert.equal(pickCategory(["appearance", "gloves"], "appearance", ids), "gloves", "the glove command adds at the end");
  assert.equal(pickCategory(["appearance"], "appearance", ids), "appearance", "the one shown last time");
  assert.equal(pickCategory(["developer", "data"], null, ids), "data", "a hidden category (Simple mode) is skipped");
  assert.equal(pickCategory("bad", "startup", ids), "startup", "a broken list falls back to the last one shown");
});

test("health tiles: GPU heat, graphics memory, RAM and the system disk; a low disk warns", async () => {
  const { healthTiles, lowDisk, systemDrive } = await load("src/components/sysset/health.ts");
  const drives = [drive("G:\\", "Work", 412, 1863), drive("C:\\", "System", 8, 476)];
  const t = healthTiles(HW, drives);
  assert.deepEqual(t.map((x) => [x.label, x.value]), [["GPU", "58 °C"], ["VRAM", "6.4 / 8 GB"], ["RAM", "21 / 64 GB"], ["Disk C:", "8 GB free"]]);
  assert.equal(t[3].warn, true);
  assert.equal(t[3].sub, "Clean up");
  assert.equal(systemDrive(drives).mountPoint, "C:\\", "C: is the system disk even when listed second");
  assert.deepEqual(lowDisk(drives), { drive: "C:", free: "8 GB" });
  assert.equal(lowDisk([drive("C:\\", "System", 200, 476)]), null, "plenty of room: no clean-up line");
  const cpuOnly = healthTiles({ ...HW, gpus: [], cpuTempC: 61 }, []);
  assert.deepEqual(cpuOnly.map((x) => x.label), ["CPU", "RAM"], "no graphics card reading: CPU stands in");
  assert.deepEqual(healthTiles(null, []), []);
});

test("screen: the Settings list opens a category, searches every category and follows the glove command", async () => {
  localStorage.setItem("omnex.settingsOpen", JSON.stringify(["startup"]));
  localStorage.removeItem("omnex.settingsCat");
  const { SettingsList } = await load("src/components/sysset/SettingsList.tsx");
  const { SETTINGS_GROUPS } = await load("src/components/sysset/settingsGroups.ts");
  const groups = SETTINGS_GROUPS.filter((g) => g.id !== "advanced" && g.id !== "developer");
  const Host = () => {
    const [query, setQuery] = React.useState("");
    const searchRef = React.useRef(null);
    const boxRef = React.useRef(null);
    return h(SettingsList, { groups, query, setQuery, searchRef, boxRef, body: (id) => h("div", { className: "card" }, h("h3", null, `Cards of ${id}`)) });
  };
  const s = await render(h(Host), {});
  const cats = () => [...s.host.querySelectorAll(".ss-cats button")].map((b) => b.textContent);
  assert.equal(cats().length, groups.length, "every category is listed");
  assert.ok(!cats().includes("Advanced"), "Advanced only in Advanced mode");
  assert.equal(s.host.querySelector(".ss-grp h2").textContent, "Startup", "the gear's category opens");
  assert.match(s.text(), /Cards of startup/);
  assert.match(s.text(), /Each hub's gear opens its own category here/);

  await s.click("Privacy & spending");
  assert.equal(s.host.querySelector(".ss-grp h2").textContent, "Privacy & spending");
  assert.equal(s.host.querySelector(".ss-cats .on").getAttribute("aria-current"), "page");
  assert.equal(localStorage.getItem("omnex.settingsCat"), "privacy", "remembered");
  assert.deepEqual(JSON.parse(localStorage.getItem("omnex.settingsOpen")), ["privacy"]);

  const box = s.host.querySelector(".ss-find input");
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(box, "backup");
    box.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await settleUntil(() => s.host.querySelectorAll(".ss-grp").length > 1);
  const shown = [...s.host.querySelectorAll(".ss-grp h2")].map((x) => x.textContent);
  assert.ok(shown.includes("Backup") && shown.includes("Account & sync"), `every match shows: ${shown}`);
  assert.deepEqual(cats(), shown, "the list narrows to the matches");
  await s.click(s.host.querySelector(".ss-x"));
  assert.equal(s.host.querySelector(".ss-grp h2").textContent, "Privacy & spending");

  // The glove voice command adds "gloves" and asks to open Settings again.
  localStorage.setItem("omnex.settingsOpen", JSON.stringify(["privacy", "gloves"]));
  await React.act(async () => window.dispatchEvent(new window.CustomEvent("omnex:navigate", { detail: "settings" })));
  await settleUntil(() => s.host.querySelector(".ss-grp h2")?.textContent === "Gloves");
  assert.equal(s.host.querySelector(".ss-grp h2").textContent, "Gloves");
  await s.unmount();
});

test("screen: Settings in Clean Slate is the category list; a classic look keeps the folding list", async () => {
  localStorage.setItem("omnex.settingsOpen", JSON.stringify(["data"]));
  localStorage.removeItem("omnex.settingsCat");
  const { SettingsProvider } = await load("src/lib/settings.tsx");
  const { SettingsPage } = await load("src/pages/SettingsPage.tsx");
  const updater = { phase: "idle", update: null, message: "", checkNow() {}, openDialog() {} };
  const page = (raw) => render(h(SettingsProvider, null, h(SettingsPage, { version: "dev", updater, onNavigate() {}, onReplayIntro() {} })), { settings_get_all: raw, settings_set: null, center_location_warning: null });
  const slate = await page({ "ui.pillTabsApplied": "1" });
  await settleUntil(() => !!slate.host.querySelector(".ss-set"));
  assert.ok(slate.host.querySelector(".ss-side .ss-cats"), "the left category list");
  assert.equal(slate.host.querySelector(".ss-grp h2").textContent, "Data");
  assert.ok(slate.button("Delete all conversations"), "the category's own cards");
  assert.equal(slate.host.querySelector(".set-group"), null, "no folding list");
  await slate.unmount();
  const classic = await page({ "ui.pillTabsApplied": "1", "ui.theme": "linear" });
  await settleUntil(() => !!classic.host.querySelector(".set-group"));
  assert.equal(classic.host.querySelector(".ss-set"), null);
  assert.ok(classic.button("Expand all"));
  await classic.unmount();
});

test("screen: System Health draws the tiles, the clean-up line and the server, downloads and storage panels", async () => {
  const now = Date.now();
  const job = (id, name, state, extra = {}) => ({ id, kind: "model", source: "ollama", key: id, name, total: 466e6, done: 0, speed: 0, eta: null, pct: null, state, dest: null, error: null, phase: null, pausable: true, cancellable: true, capped: false, retry: null, queuedAt: now, startedAt: null, endedAt: null, ...extra });
  const snap = { active: [job("a", "qwen3.5:9b", "running", { total: 6.6e9, done: 4.1e9, speed: 24.6e6, eta: 180, pct: 62, startedAt: now }), job("b", "Whisper small.en", "queued")], history: [], net: 24.6e6, peak: 3e7, disk: 2e7, held: false, settings: { limitMbps: 0, pauseInGame: true } };
  const ov = { at: now, hosts: true, sync: { url: "https://pc.example:8443", reachable: true, latencyMs: 12, tailnet: true, localGateway: false }, docker: { installed: true, engineRunning: true, containers: 9, running: 9, unhealthy: [], stopped: [], project: "omnex" }, tailscale: { installed: true, state: "Running", connected: true, name: "This PC", dnsName: null, peersOnline: 2, peers: 2, health: [], serveOn: true, unsafeFunnel: false }, link: { host: true, running: true, port: 8787, serverPc: null }, backups: { found: true, count: 7, lastAt: now - 3600e3, scheduled: true }, alerts: [], incidents: [] };
  const { SystemHealth } = await load("src/components/sysset/SystemHealth.tsx");
  const opened = [];
  const went = [];
  const nav = (e) => went.push(e.detail);
  window.addEventListener("omnex:navigate", nav);
  const s = await render(h(SystemHealth, { ov, onServer: (t) => opened.push(t) }), { hw_now: HW, drives: [drive("C:\\", "System", 8, 476), drive("G:\\", "Work and caches", 412, 1863)], downloads_list: snap });
  await settleUntil(() => /8 GB free/.test(s.text()) && /Whisper small\.en/.test(s.text()));
  for (const want of ["58 °C", "RX 6600", "6.4 / 8 GB", "21 / 64 GB", "Disk C: has 8 GB free", "Your server", "Reachable", "Connected", "qwen3.5:9b", "62%", "Up next", "466 MB · AI model", "Work and caches · 412 GB free of 1863 GB"]) {
    assert.ok(s.text().includes(want), `shows ${want}`);
  }
  assert.equal(s.host.querySelectorAll(".ss-tile").length, 4);
  assert.equal(s.host.querySelectorAll(".ss-tile.warn").length, 1, "only the low disk warns");
  await s.click("Clean up");
  await s.click("Storage");
  assert.deepEqual(went, ["storage", "storage"]);
  await s.click("Open");
  await s.click("Reachable");
  assert.deepEqual(opened, ["overview", "sync"], "Open goes to the server's overview; a status opens its section");
  window.removeEventListener("omnex:navigate", nav);
  await s.unmount();
});
