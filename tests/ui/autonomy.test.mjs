// Autonomy (owner, 2026-12-28): the window's pure parts. The state label (STOP wins), when the Home Stop chip shows,
// usage and size text, "Argus, stop all work" / "resume work" by voice (first, so older "stop" phrases never catch
// them, and plain "stop" stays what it was), the Autonomy page in the System hub, and the worker's Inbox kinds.
// The Rust side (report parsing, dedupe, path checks) has its own tests in src-tauri/src/auto. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { agoIso, labRunning, reasonLabel, showHomeStop, sizeText, stateLabel, stateTone, usagePct, kindLabel, USAGE_CAP } from "../../src/lib/auto/api.ts";
import { autoNorm, autoReply, autoStep, describeAuto, installAutonomyCommands } from "../../src/lib/voice/autonomyCommands.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { pillHub, pillHubOf, pillPages } from "../../src/lib/pillHubs.ts";
import { KIND_ICON } from "../../src/lib/notify.ts";
import { kindTag } from "../../src/lib/pillHome.ts";

test("state label and tone: STOP wins over status.json", () => {
  assert.equal(stateLabel("working", false), "Working");
  assert.equal(stateLabel("waiting-install", false), "Waiting to install");
  assert.equal(stateLabel("working", true), "Stopped");
  assert.equal(stateLabel(undefined, false), "Not running");
  assert.equal(stateLabel("dancing", false), "Not running");
  assert.equal(stateTone("building", false), "ok");
  assert.equal(stateTone("building", true), "bad");
  assert.equal(stateTone("paused", false), "warn");
  assert.equal(stateTone("idle", false), "idle");
});

test("the Home Stop chip shows only while working, building or installing, and not stopped", () => {
  for (const s of ["working", "building", "installing"]) assert.ok(showHomeStop({ state: s, stopped: false }), s);
  for (const s of ["idle", "testing", "paused", "stopped", "handoff", "waiting-install", undefined]) assert.ok(!showHomeStop({ state: s, stopped: false }), String(s));
  assert.ok(!showHomeStop({ state: "working", stopped: true }));
  assert.ok(!showHomeStop(null));
});

test("usage, sizes, times, reasons, Lab", () => {
  assert.equal(USAGE_CAP, 70, "owner, 2026-12-28 (was 95)");
  assert.equal(usagePct(41.6), 42);
  assert.equal(usagePct(130), 100);
  assert.equal(usagePct("50"), null);
  assert.equal(usagePct(undefined), null);
  assert.equal(sizeText(1536), "1.5 KB");
  assert.equal(sizeText(3 * 1024 ** 3), "3.0 GB");
  assert.equal(sizeText(null), "");
  const now = Date.parse("2026-12-28T12:00:00Z");
  assert.equal(agoIso("2026-12-28T11:59:30Z", now), "just now");
  assert.equal(agoIso("2026-12-28T11:30:00Z", now), "30 min ago");
  assert.equal(agoIso("2026-12-28T06:00:00Z", now), "6 h ago");
  assert.equal(agoIso("2026-12-20T12:00:00Z", now), "8 days ago");
  assert.equal(agoIso("nonsense", now), "");
  assert.equal(reasonLabel("pre-update"), "Before an update");
  assert.equal(reasonLabel("manual"), "Backed up by you");
  assert.equal(reasonLabel("weekly_full"), "weekly full");
  assert.equal(kindLabel("approval"), "Needs your OK");
  assert.equal(kindLabel("weird"), "Note");
  assert.ok(labRunning({ pid: 4 }));
  assert.ok(!labRunning({ running: false }));
  assert.ok(!labRunning(null));
});

test("voice: stop all work and resume work", () => {
  const stop = ["Argus, stop all work", "stop all work", "stop all autonomous work", "pause the worker", "Hey Argus, please stop all the work now", "stop the worker", "pause all background work", "halt all work", "stop autonomy", "Argus stop all work right now"];
  for (const s of stop) assert.deepEqual(autoStep(s), { action: "auto_work", args: { op: "stop" } }, s);
  const resume = ["resume work", "Argus, resume work", "start working again", "resume the worker", "get back to work again", "unpause the worker", "start work again please", "resume autonomous work"];
  for (const s of resume) assert.deepEqual(autoStep(s), { action: "auto_work", args: { op: "resume" } }, s);
  for (const s of ["stop", "stop the music", "stop talking", "stop this turn", "emergency stop", "stop the timer", "work", "open the worker app", "resume the song", "start working on my essay"]) assert.equal(autoStep(s), null, s);
  assert.equal(autoNorm("Argus,  STOP all work!"), "argus stop all work");
  assert.equal(describeAuto({ action: "auto_work", args: { op: "stop" } }), "Stop all autonomous work");
  assert.equal(describeAuto({ action: "auto_work", args: { op: "resume" } }), "Resume the autonomous work");
  assert.equal(describeAuto({ action: "open_page", args: {} }), null);
  assert.match(autoReply("stop", true), /^Stopped\./);
  assert.match(autoReply("stop", false), /Already stopped/);
  assert.match(autoReply("resume", true), /may start again/);
});

test("voice: installed, the phrases beat every older rule; plain stop is unchanged", () => {
  const before = matchCommand("stop");
  installAutonomyCommands();
  installAutonomyCommands(); // once only
  assert.deepEqual(matchCommand("stop all work"), { action: "auto_work", args: { op: "stop" } });
  assert.deepEqual(matchCommand("pause the worker"), { action: "auto_work", args: { op: "stop" } });
  assert.deepEqual(matchCommand("start working again"), { action: "auto_work", args: { op: "resume" } });
  assert.deepEqual(matchCommand("stop"), before);
  assert.deepEqual(matchCommand("emergency stop"), { action: "emergency_stop", args: {} });
  assert.equal(matchCommand("open autonomy")?.args.page, "autonomy");
});

test("the Autonomy page lives in the System hub, after Server, in Simple mode too", () => {
  assert.equal(pillHubOf("autonomy")?.key, "system");
  const sys = pillHub("system");
  assert.equal(sys.pages[0].id, "server", "System still opens on Server");
  assert.deepEqual(pillPages(sys, false, false).map((p) => p.id), ["server", "autonomy", "installs", "downloads", "storage"]);
  const app = fs.readFileSync(new URL("../../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /import\("\.\/pages\/AutonomyPage"\)/, "the page loads lazily");
  assert.match(app, /page === "autonomy" && <AutonomyPage \/>/);
});

test("the worker's Inbox kinds: quiet notes and needs-you, both tagged WORKER", () => {
  assert.ok(KIND_ICON.auto && KIND_ICON.auto_needs);
  assert.equal(kindTag("auto"), "WORKER");
  assert.equal(kindTag("auto_needs"), "WORKER");
  const rust = fs.readFileSync(new URL("../../src-tauri/src/notify.rs", import.meta.url), "utf8");
  assert.match(rust, /"auto", "auto_needs"/, "Rust accepts both kinds");
  const inbox = fs.readFileSync(new URL("../../src/pages/InboxPage.tsx", import.meta.url), "utf8");
  assert.match(inbox, /\["auto", "Worker"/, "the Inbox has a Worker filter");
  assert.match(inbox, /import\("\.\.\/components\/auto\/AutoApprovals"\)/, "approvals card loads lazily");
});
