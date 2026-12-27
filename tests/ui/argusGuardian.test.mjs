// Argus Guardian and away (spec 2026-12-27-argus-jarvis.md, answers 7a, 7b, 12 and 17): settings and the
// proactivity rule, health alerts and graphics-memory hogs, the gaming watch, the away tracker and the
// "While you were away" briefing, security alerts, the status-report summary and the spoken commands.
// Pure: no Tauri, no camera. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeGuardian, GUARDIAN_DEFAULTS, guardianKey, parseAllow, proactivityOf, PROACTIVITY_KEY } from "../../src/lib/argus/guardian/settings.ts";
import { alertStep, deliverHow, findHogs, healthAlerts, newAlertState } from "../../src/lib/argus/guardian/rules.ts";
import { GameWatch } from "../../src/lib/argus/guardian/gaming.ts";
import { AwayTracker, briefingText } from "../../src/lib/argus/guardian/away.ts";
import { newProgramAlerts, signinAlerts, startupAlerts } from "../../src/lib/argus/guardian/security.ts";
import { summaryLines } from "../../src/lib/argus/guardian/summary.ts";
import { describeGuardian, guardianStep } from "../../src/lib/argus/guardian/voiceActions.ts";

const GB = 1024;
function health(p = {}) {
  return {
    at: 0, cpuLoad: 12, cpuC: 55, tempSource: "LibreHardwareMonitor",
    gpu: { name: "AMD Radeon RX 6600", load: 30, usedMb: 4 * GB, totalMb: 8 * GB, heatC: 60, hotspotC: 70 },
    ramUsedMb: 20 * GB, ramTotalMb: 64 * GB,
    disks: [{ mount: "C:\\", freeGb: 120, totalGb: 931 }],
    gpuProcs: [], ramProcs: [], cpuProcs: [], game: null, fullscreen: false, tempNote: null,
    ...p,
  };
}
const cfg = (p = {}) => ({ ...GUARDIAN_DEFAULTS, ...p });

test("settings: defaults, per-PC keys, the allow list and the proactivity setting", () => {
  assert.equal(guardianKey("on"), "device.guardian.on", "per computer, never synced");
  const d = decodeGuardian({});
  assert.deepEqual(d, GUARDIAN_DEFAULTS);
  assert.equal(d.on && d.health && d.security && d.away && d.gaming, true, "everything on by default");
  assert.deepEqual(d.allowClose, [], "nothing may be closed without asking until the owner says so");
  const c = decodeGuardian({ [guardianKey("gpuTempC")]: "200", [guardianKey("health")]: "0", [guardianKey("allowClose")]: '["SignalRgb.exe"," ","x"]' });
  assert.equal(c.gpuTempC, 110, "clamped");
  assert.equal(c.health, false);
  assert.deepEqual(c.allowClose, ["signalrgb", "x"]);
  assert.deepEqual(parseAllow("not json"), []);
  assert.equal(PROACTIVITY_KEY, "argus.proactivity");
  assert.equal(proactivityOf({}), "matters");
  assert.equal(proactivityOf({ "argus.proactivity": "very" }), "very");
  assert.equal(proactivityOf({ "argus.proactivity": "nonsense" }), "matters");
});

test("hogs: big graphics-memory users, never the home AI, the game or Windows; allow list marked", () => {
  const h = health({
    gpuProcs: [
      { pid: 10, name: "SignalRgb.exe", mb: 3 * GB },
      { pid: 11, name: "ollama.exe", mb: 4 * GB },
      { pid: 12, name: "dwm.exe", mb: 1800 },
      { pid: 13, name: "chrome.exe", mb: 400 },
      { pid: 14, name: "Valorant-Win64-Shipping.exe", mb: 2500 },
    ],
    game: { pid: 14, name: "VALORANT", exe: "C:\\Riot Games\\VALORANT\\Valorant-Win64-Shipping.exe", launcher: "Riot" },
  });
  const hogs = findHogs(h, cfg({ allowClose: ["signalrgb"] }));
  assert.deepEqual(hogs.map((x) => x.name), ["SignalRgb.exe"]);
  assert.equal(hogs[0].allowed, true);
  assert.equal(findHogs(h, cfg())[0].allowed, false);
});

test("health alerts: graphics memory, heat, RAM and disk, with a hog named", () => {
  const ok = healthAlerts(health(), cfg());
  assert.deepEqual(ok, [], "a healthy PC says nothing");
  const h = health({
    gpu: { name: "RX 6600", load: 99, usedMb: 7.6 * GB, totalMb: 8 * GB, heatC: 97, hotspotC: 105 },
    cpuC: 92, ramUsedMb: 60 * GB, disks: [{ mount: "C:\\", freeGb: 1.5, totalGb: 931 }, { mount: "N:\\", freeGb: 8, totalGb: 2000 }],
    gpuProcs: [{ pid: 10, name: "SignalRgb.exe", mb: 3 * GB }],
    ramProcs: [{ pid: 20, name: "chrome.exe", mb: 9 * GB }],
  });
  const a = healthAlerts(h, cfg());
  const by = Object.fromEntries(a.map((x) => [x.key, x]));
  assert.match(by.gpuMem.text, /Graphics memory is 95% full \(7\.6 of 8 GB\)\. SignalRgb holds 3\.0 GB/);
  assert.equal(by.gpuMem.hogs[0].pid, 10);
  assert.equal(by.gpuHeat.level, "urgent", "10 degrees over the line is urgent");
  assert.match(by.gpuHeat.text, /97°C/);
  assert.equal(by.cpuHeat.level, "warn");
  assert.match(by.ram.text, /RAM is 94% used.*chrome/);
  assert.equal(by["disk:C:\\"].level, "urgent");
  assert.equal(by["disk:N:\\"].level, "warn");
  // A hog alone (memory not full yet) is a quiet note.
  const hogOnly = healthAlerts(health({ gpuProcs: [{ pid: 10, name: "SignalRgb.exe", mb: 3 * GB }] }), cfg());
  assert.equal(hogOnly[0].key, "hog:signalrgb");
  assert.equal(hogOnly[0].level, "info");
  // Health off: nothing.
  assert.deepEqual(healthAlerts(h, cfg({ health: false })), []);
});

test("alerts: said once, again after the cool-down while still true, and forgotten when fixed", () => {
  let st = newAlertState();
  const a = [{ key: "gpuHeat", level: "warn", text: "hot" }];
  let r = alertStep(st, a, 0);
  assert.equal(r.fresh.length, 1);
  r = alertStep(r.state, a, 60_000);
  assert.equal(r.fresh.length, 0, "not repeated within the cool-down");
  r = alertStep(r.state, a, 31 * 60_000);
  assert.equal(r.fresh.length, 1, "repeated after 30 minutes");
  r = alertStep(r.state, [], 32 * 60_000);
  r = alertStep(r.state, a, 33 * 60_000);
  assert.equal(r.fresh.length, 1, "fixed, then back: said at once");
  // Getting worse is said at once.
  r = alertStep(r.state, [{ key: "gpuHeat", level: "urgent", text: "very hot" }], 34 * 60_000);
  assert.equal(r.fresh.length, 1);
});

test("proactivity decides: speak, bubble only, log, or save for the briefing", () => {
  assert.equal(deliverHow("warn", "matters", { quiet: false, away: false }), "say");
  assert.equal(deliverHow("info", "matters", { quiet: false, away: false }), "log");
  assert.equal(deliverHow("info", "very", { quiet: false, away: false }), "say");
  assert.equal(deliverHow("warn", "asked", { quiet: false, away: false }), "log");
  assert.equal(deliverHow("urgent", "asked", { quiet: false, away: false }), "bubble", "only when asked: urgent things show, silently");
  assert.equal(deliverHow("warn", "matters", { quiet: true, away: false }), "bubble", "quiet mode: no voice");
  assert.equal(deliverHow("urgent", "very", { quiet: false, away: true }), "queue", "away: saved until the owner is back");
});

test("gaming watch: game start and stop, heat throttling, a full card and a new hog", () => {
  const w = new GameWatch();
  const game = { pid: 50, name: "Elden Ring", exe: "D:\\SteamLibrary\\steamapps\\common\\ELDEN RING\\Game\\eldenring.exe", launcher: "Steam" };
  const base = { game, gpuProcs: [{ pid: 50, name: "eldenring.exe", mb: 5 * GB }], cpuProcs: [{ pid: 50, name: "eldenring.exe", pct: 40 }] };
  let r = w.step(health(base), cfg(), 0);
  assert.deepEqual(r.events, [], "one reading isn't a game yet (a loading screen)");
  r = w.step(health(base), cfg(), 10_000);
  assert.deepEqual(r.events, ["start"]);
  assert.equal(w.playing, "Elden Ring");
  r = w.step(health({ ...base, gpu: { name: "RX 6600", load: 70, usedMb: 7.8 * GB, totalMb: 8 * GB, heatC: 88, hotspotC: 101 } }), cfg(), 20_000);
  const keys = r.alerts.map((a) => a.key);
  assert.ok(keys.includes("game:heat"), "throttling heat");
  assert.ok(keys.includes("game:mem"), "graphics memory nearly full");
  assert.match(r.alerts.find((a) => a.key === "game:heat").text, /88°C while you play Elden Ring/);
  // A program that wasn't there at the start takes the CPU for two readings.
  const hog = { ...base, cpuProcs: [...base.cpuProcs, { pid: 77, name: "MsMpEng.exe", pct: 35 }] };
  r = w.step(health(hog), cfg(), 30_000);
  assert.ok(!r.alerts.some((a) => a.key.startsWith("game:hog")), "one reading isn't enough");
  r = w.step(health(hog), cfg(), 40_000);
  assert.match(r.alerts.find((a) => a.key === "game:hog:msmpeng").text, /MsMpEng started using 35% of the CPU while you play/);
  // Stop: a short wrap-up line.
  w.step(health({ game: null }), cfg(), 50_000);
  r = w.step(health({ game: null }), cfg(), 60_000);
  assert.deepEqual(r.events, ["stop"]);
  assert.match(r.wrap, /Elden Ring: 1 min.*hottest graphics card 88°C/);
  assert.equal(w.playing, null);
  // Gaming watch off: no alerts.
  const off = new GameWatch();
  off.step(health(base), cfg({ gaming: false }), 0);
  assert.deepEqual(off.step(health(base), cfg({ gaming: false }), 10_000).alerts, []);
});

test("away: idle or leaving the camera = away; input or the main user's face = back", () => {
  const t = new AwayTracker();
  const c = cfg({ awayMins: 10 });
  let r = t.step({ idleSecs: 30, armed: false }, c, 0);
  assert.equal(t.state, "here");
  r = t.step({ idleSecs: 601, armed: false }, c, 1000);
  assert.deepEqual(r.events.map((e) => e.type), ["left"]);
  assert.equal(t.state, "away");
  r = t.step({ idleSecs: 2, armed: false }, c, 2000);
  assert.deepEqual(r.events.map((e) => e.type), ["back"]);
  // Camera: leaving counts once the keyboard has been still for a minute; sitting down again is back.
  r = t.step({ idleSecs: 70, presence: "leave", armed: false }, c, 3000);
  assert.equal(t.state, "away");
  r = t.step({ idleSecs: 80, presence: "arrive", armed: false }, c, 4000);
  assert.deepEqual(r.events.map((e) => e.type), ["back"]);
  // Playing with a controller (or watching full screen) moves no mouse: that isn't away.
  r = t.step({ idleSecs: 1800, armed: false, busy: true }, c, 5000);
  assert.equal(t.state, "here");
});

test("away: guarding the PC logs anyone who uses it; face recognition tells the owner from others", () => {
  const t = new AwayTracker();
  const c = cfg();
  let r = t.step({ idleSecs: 0, armed: true }, c, 0);
  assert.equal(t.state, "away", "\"guard my PC\" = away at once");
  r = t.step({ idleSecs: 600, armed: true }, c, 60_000);
  assert.deepEqual(r.events, []);
  r = t.step({ idleSecs: 1, armed: true }, c, 120_000);
  assert.equal(r.events[0].type, "intruder");
  assert.match(r.events[0].text, /Someone used the PC at .* while you were away/);
  assert.equal(t.state, "away", "input doesn't end guarding");
  r = t.step({ idleSecs: 1, armed: true }, c, 150_000);
  assert.deepEqual(r.events, [], "not logged again within 5 minutes");
  // The owner's face (face recognition) ends it.
  r = t.step({ idleSecs: 1, armed: true, people: { mode: "recognize", people: 1, who: "Owner" } }, c, 160_000);
  assert.deepEqual(r.events.map((e) => e.type), ["back"]);
  // An unknown face for 5 s while away (face recognition on) is logged.
  const u = new AwayTracker();
  u.step({ idleSecs: 700, armed: false }, c, 0);
  u.step({ idleSecs: 700, armed: false, people: { mode: "recognize", people: 1, who: "" } }, c, 1000);
  r = u.step({ idleSecs: 700, armed: false, people: { mode: "recognize", people: 1, who: "" } }, c, 7000);
  assert.match(r.events[0].text, /Someone you haven't set up was at the PC/);
  // Watching for people can be turned off.
  const v = new AwayTracker();
  v.step({ idleSecs: 0, armed: true }, cfg({ watchPresence: false }), 0);
  assert.deepEqual(v.step({ idleSecs: 1, armed: true }, cfg({ watchPresence: false }), 60_000).events, []);
});

test("briefing: one short paragraph, most serious first, counted and capped", () => {
  assert.equal(briefingText([]), "");
  const at = new Date(2026, 11, 27, 15, 12).getTime();
  const text = briefingText([
    { id: "1", at, kind: "health", level: "info", text: "SignalRgb holds 3.0 GB of graphics memory.", briefed: false },
    { id: "2", at, kind: "security", level: "warn", text: "New startup program: foo (not signed).", briefed: false },
    { id: "3", at, kind: "away", level: "urgent", text: "Someone used the PC at 3:12 PM while you were away.", briefed: false },
    { id: "4", at, kind: "health", level: "warn", text: "Graphics card at 88°C.", briefed: false },
    { id: "5", at, kind: "health", level: "warn", text: "Graphics card at 88°C.", briefed: false },
    { id: "6", at, kind: "game", level: "info", text: "a", briefed: false },
    { id: "7", at, kind: "game", level: "info", text: "b", briefed: false },
  ]);
  assert.match(text, /^While you were away: Someone used the PC at 3:12 PM while you were away\. New startup program/);
  assert.match(text, /Graphics card at 88°C \(twice\)/);
  assert.match(text, /and 3 more things in the Guardian log\.$/);
});

test("security alerts: new startup items, unsigned programs and failed sign-ins", () => {
  const s = startupAlerts({ first: false, total: 300, pending: [], note: null, fresh: [
    { key: "run|foo", kind: "run", name: "Foo", command: "C:\\Users\\x\\foo.exe", path: "C:\\Users\\x\\foo.exe", sig: "unsigned", signer: "" },
    { key: "service|bar", kind: "service", name: "Bar Service", command: "C:\\bar.exe", path: "C:\\bar.exe", sig: "signed", signer: "Bar Inc." },
  ] });
  assert.equal(s[0].level, "warn");
  assert.match(s[0].text, /New startup program: Foo \(Run key\), not signed\./);
  assert.equal(s[1].level, "info");
  assert.match(s[1].text, /New service: Bar Service, signed by Bar Inc\./);
  assert.deepEqual(startupAlerts({ first: true, total: 300, fresh: [], pending: [], note: null }), [], "the first look only saves the baseline");
  const n = newProgramAlerts([{ path: "C:\\Users\\x\\AppData\\Local\\Temp\\evil.exe", name: "evil.exe", sig: "unsigned", signer: "" }]);
  assert.match(n[0].text, /A program that isn't signed started for the first time: evil\.exe/);
  const now = Date.UTC(2026, 11, 27, 12);
  const fails = [0, 1, 2].map((i) => ({ at: now - i * 60_000, user: "Owner", kind: "Interactive", from: "" }));
  const sg = signinAlerts({ access: "ok", failed: fails }, now - 3600_000);
  assert.equal(sg[0].level, "urgent", "three in a few minutes");
  assert.match(sg[0].text, /3 failed sign-ins/);
  assert.deepEqual(signinAlerts({ access: "denied", failed: [] }, 0), []);
  assert.deepEqual(signinAlerts({ access: "ok", failed: fails }, now + 1), [], "only new ones");
});

test("summary for the status report: PC numbers, hogs, security and the away queue", () => {
  const lines = summaryLines(health({ gpuProcs: [{ pid: 10, name: "SignalRgb.exe", mb: 3 * GB }] }), cfg(), [
    { id: "1", at: 1, kind: "security", level: "warn", text: "x", briefed: false },
  ], 2);
  assert.match(lines[0], /^PC: CPU 12%, 55°C; graphics card 30%, 4\.0 of 8 GB, 60°C; RAM 20 of 64 GB\.$/);
  assert.match(lines[1], /SignalRgb holds 3\.0 GB of graphics memory/);
  assert.match(lines.join(" "), /2 new startup items are waiting for your review/);
  assert.match(lines.join(" "), /1 thing logged that you haven't heard yet/);
  assert.deepEqual(summaryLines(null, cfg({ on: false }), [], 0), ["Guardian is off."]);
});

test("spoken commands: report, hogs, closing one (asks first), guard, briefing, security check", () => {
  const s = (t) => guardianStep(t);
  // "how's my PC doing" stays with voice control's own PC status; "I'm back" / "I'm leaving" stay with the companion
  // (its welcome back now includes the Guardian's briefing).
  assert.equal(s("how's my PC doing"), null);
  assert.equal(s("I'm back"), null);
  assert.deepEqual(s("guardian status"), { action: "guardian_status", args: {} });
  assert.deepEqual(s("how are my temps"), { action: "guardian_status", args: {} });
  assert.deepEqual(s("give me a pc health report"), { action: "guardian_status", args: {} });
  assert.deepEqual(s("close hogs"), { action: "guardian_hogs", args: {} });
  assert.deepEqual(s("what's using my graphics card"), { action: "guardian_hogs", args: {} });
  assert.deepEqual(s("free up my gpu"), { action: "guardian_hogs", args: {} });
  assert.deepEqual(s("close the hog signal rgb"), { action: "guardian_close", args: { name: "signal rgb" } });
  assert.deepEqual(s("guard my pc"), { action: "guardian_away", args: { on: "1" } });
  assert.deepEqual(s("watch the computer while I'm gone"), { action: "guardian_away", args: { on: "1" } });
  assert.deepEqual(s("stop guarding"), { action: "guardian_away", args: { on: "0" } });
  assert.deepEqual(s("what happened while I was away"), { action: "guardian_brief", args: {} });
  assert.deepEqual(s("run a security check"), { action: "guardian_security", args: {} });
  assert.deepEqual(s("check my startup programs"), { action: "guardian_security", args: {} });
  assert.equal(s("close the window"), null, "ordinary commands stay with the others");
  assert.match(describeGuardian({ action: "guardian_close", args: { name: "signal rgb" } }), /Close signal rgb/);
  assert.equal(describeGuardian({ action: "open_page", args: {} }), null);
});
