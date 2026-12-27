// Argus Hands (spec docs/superpowers/specs/2026-12-27-argus-jarvis.md, answers 6 and 12): the settings and the
// owner's defaults, the hard limits in every mode, the deterministic planner and the model's JSON, the plan → act
// loop with fake hands (auto, ask, explain, stop, pauses for the owner), game matching and the voice phrases.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeHands, encodeHands, HANDS_DEFAULTS, cleanKeys } from "../../src/lib/argus/hands/settings.ts";
import { checkStep, looksSecret, taskLimits } from "../../src/lib/argus/hands/safety.ts";
import { buildPrompt, matchElement, nameScore, parseAction, quickPlan, settingsPage, spokenKeys } from "../../src/lib/argus/hands/plan.ts";
import { clearRun, currentRun, resumeRun, runTask } from "../../src/lib/argus/hands/loop.ts";
import { matchGame, summarize } from "../../src/lib/argus/hands/games.ts";
import { handsLive } from "../../src/lib/argus/hands/live.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { CATALOG } from "../../src/lib/voice/catalog.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";
import { HANDS_GAMES, HANDS_SCREEN, installArgusHands } from "../../src/lib/voice/argusHandsCommands.ts";

const W = { title: "Settings", exe: "C:\\Windows\\ImmersiveControlPanel\\SystemSettings.exe" };
const el = (id, name, kind = "button", extra = {}) => ({ id, name, kind, x: 100 * id, y: 50, w: 80, h: 24, enabled: true, password: false, aid: "", ...extra });

// ---------- settings ----------

test("settings: fully on its own by default, every stop on, the local qwen4 model", () => {
  assert.equal(HANDS_DEFAULTS.mode, "auto", "the owner's default");
  assert.equal(HANDS_DEFAULTS.escStop, true);
  assert.equal(HANDS_DEFAULTS.cornerStop, true);
  assert.equal(HANDS_DEFAULTS.model, "ollama::qwen4:35b-a3b");
  const s = decodeHands({ "argus.handsMode": "yolo", "argus.handsVision": "0", "argus.handsMaxSteps": "999", "argus.discordMute": "ctrl+alt+m", "argus.discordDeafen": "banana", "argus.handsModel": "not a key" });
  assert.equal(s.mode, "auto", "unknown modes fall back");
  assert.equal(s.vision, false);
  assert.equal(s.maxSteps, 15);
  assert.equal(s.discordMute, "ctrl+alt+m");
  assert.equal(s.discordDeafen, "ctrl+shift+d");
  assert.equal(s.model, "ollama::qwen4:35b-a3b");
  assert.equal(decodeHands({ "argus.handsMode": "explain" }).mode, "explain");
  assert.equal(encodeHands("vision", false), "0");
  assert.equal(cleanKeys("Control + Shift + M"), "ctrl+shift+m");
  assert.equal(cleanKeys("m"), null, "a shortcut needs a modifier");
});

// ---------- the hard limits ----------

test("hard limits: passwords, payment, buying, sending, deleting and permission prompts are never done", () => {
  assert.equal(checkStep({ op: "type", name: "Password", kind: "edit", text: "x" }, W).level, "never");
  assert.equal(checkStep({ op: "type", name: "Email", kind: "edit", password: true, text: "x" }, W).level, "never");
  assert.equal(checkStep({ op: "type", name: "Notes", kind: "edit", text: "4111 1111 1111 1111" }, W).level, "never", "a card number");
  assert.equal(checkStep({ op: "type", name: "Search", kind: "edit", text: "hi" }, { title: "Sign in to your account", exe: "chrome.exe" }).level, "never");
  for (const name of ["Buy now", "Place order", "Checkout", "Send", "Post", "Delete", "Uninstall", "Allow"]) assert.equal(checkStep({ op: "click", name, kind: "button" }, W).level, "never", name);
  assert.equal(checkStep({ op: "click", name: "Yes", kind: "button" }, { title: "User Account Control", exe: "C:\\Windows\\System32\\consent.exe" }).level, "never");
  assert.equal(checkStep({ op: "keys", keys: "shift+delete" }, W).level, "never");
  // Risky only asks in "ask" mode; moving around is fine.
  assert.equal(checkStep({ op: "click", name: "Save", kind: "button" }, W).level, "risky");
  assert.equal(checkStep({ op: "click", name: "Night light", kind: "checkbox" }, W).level, "risky");
  assert.equal(checkStep({ op: "type", name: "File name", kind: "edit", text: "holiday" }, W).level, "risky");
  assert.equal(checkStep({ op: "click", name: "Bluetooth & devices", kind: "listitem" }, W).level, "ok");
  assert.equal(checkStep({ op: "click", name: "Sender", kind: "text" }, W).level, "ok", "whole words only");
  assert.equal(looksSecret("sk-abcdefghijklmnopqrstuv"), true);
  assert.equal(looksSecret("https://example.com/some/long/path/that/is/fine"), false);
  assert.match(taskLimits("buy the cheapest ticket and send it to my mom"), /won't buy anything or send or post anything/);
  assert.equal(taskLimits("find the bluetooth setting"), "");
});

// ---------- planning ----------

test("planner: settings pages and plain asks need no AI", () => {
  assert.deepEqual(settingsPage("find the bluetooth setting"), { page: "bluetooth", label: "Bluetooth" });
  assert.equal(settingsPage("find the night light settings").page, "nightlight");
  assert.equal(settingsPage("find bluetooth"), null, "only when a setting is asked for");
  assert.deepEqual(quickPlan("find the bluetooth settings").map((a) => a.do), ["open", "done"]);
  assert.deepEqual(quickPlan("click the save button")[0], { do: "click", target: "save" });
  assert.deepEqual(quickPlan("press control s")[0], { do: "keys", keys: "ctrl+s" });
  assert.deepEqual(quickPlan("type hello world in the search box")[0], { do: "type", target: "search", text: "hello world" });
  assert.equal(quickPlan("scroll down a lot")[0].lines, -10);
  assert.deepEqual(quickPlan("open notepad").map((a) => a.do), ["keys", "wait", "type", "wait", "keys", "done"]);
  assert.equal(quickPlan("open notepad and type hello"), null, "more than one thing goes to the model");
  assert.equal(quickPlan("rename these files to holiday 1 2 3"), null);
  assert.equal(spokenKeys("control shift m"), "ctrl+shift+m");
  assert.equal(spokenKeys("banana"), null);
});

test("planner: the model's JSON is checked, and names match by words", () => {
  assert.deepEqual(parseAction('<think>hmm</think>Sure: {"do":"click","id":3}'), { do: "click", id: 3 });
  assert.deepEqual(parseAction('{"do":"type","id":2,"text":"Report.pdf"}'), { do: "type", id: 2, text: "Report.pdf" });
  assert.deepEqual(parseAction('{"do":"keys","keys":"Ctrl + A"}'), { do: "keys", keys: "ctrl+a" });
  assert.equal(parseAction('{"do":"click"}'), null, "a click needs a target");
  assert.equal(parseAction('{"do":"format_disk"}'), null);
  assert.equal(parseAction("no json here"), null);
  assert.equal(nameScore("bluetooth", "Bluetooth & devices"), 85);
  const els = [el(1, "Save as"), el(2, "Save", "text"), el(3, "Save")];
  assert.equal(matchElement(els, "save").id, 3, "an exact button wins");
  assert.equal(matchElement(els, "print"), null);
  const p = buildPrompt("rename the file", { hwnd: 1, title: "Downloads", exe: "C:\\Windows\\explorer.exe", rect: [0, 0, 800, 600], uac: false, elements: [el(1, "report.pdf", "listitem"), el(2, "Password", "edit", { password: true })] }, ["Click report.pdf"]);
  assert.match(p, /\[1\] listitem "report.pdf"/);
  assert.match(p, /\(password\)/);
  assert.match(p, /explorer\.exe/);
  assert.match(p, /1\. Click report.pdf/);
});

// ---------- the loop with fake hands ----------

function fake(screens, answers = []) {
  const log = { acts: [], said: [], began: 0, ended: 0, finds: [] };
  let stopped = false;
  let i = 0;
  const deps = {
    begin: async () => void log.began++,
    end: async () => void log.ended++,
    stopped: async () => stopped,
    observe: async () => screens[Math.min(i, screens.length - 1)],
    act: async (a) => {
      log.acts.push(a);
      if (a.op !== "wait") i++;
      return "ok";
    },
    find: async (t) => (log.finds.push(t), { found: t === "gear icon", x: 500, y: 300 }),
    think: async () => answers.shift() ?? '{"do":"done","say":"All done."}',
    say: (t) => log.said.push(t),
    sleep: async () => {},
  };
  return { deps, log, stop: () => (stopped = true) };
}
const obs = (title, elements, extra = {}) => ({ hwnd: 1, title, exe: "C:\\app.exe", rect: [0, 0, 1000, 800], uac: false, elements, ...extra });
const AUTO = { mode: "auto", vision: true, maxSteps: 15 };

test("loop: a settings page opens with no AI, and the banner comes and goes", async () => {
  const f = fake([obs("Omnex", [])]);
  const out = await runTask("find the bluetooth setting", AUTO, f.deps);
  assert.equal(out.status, "done");
  assert.match(out.say, /Bluetooth settings/);
  assert.deepEqual(f.log.acts.map((a) => [a.op, a.page]), [["settings", "bluetooth"]]);
  assert.equal(f.log.began, 1);
  assert.equal(f.log.ended, 1);
});

test("loop: the model plans each step; auto mode clicks, fills a box through UI Automation and finishes", async () => {
  const s1 = obs("Downloads", [el(1, "report.pdf", "listitem")]);
  const s2 = obs("Downloads", [el(1, "report.pdf", "edit")]);
  const f = fake([s1, s1, s2, s2], ['{"do":"click","id":1}', '{"do":"keys","keys":"f2"}', '{"do":"type","id":1,"text":"holiday.pdf"}', '{"do":"keys","keys":"enter"}', '{"do":"done","say":"Renamed it."}']);
  const out = await runTask("rename report.pdf to holiday.pdf", AUTO, f.deps);
  assert.equal(out.status, "done");
  assert.equal(out.say, "Renamed it.");
  assert.deepEqual(f.log.acts.map((a) => a.op), ["click", "keys", "set", "keys"]);
  assert.deepEqual([f.log.acts[0].x, f.log.acts[0].y], [140, 62], "the control's center");
});

test("loop: a control without a name is found in a picture (local vision model)", async () => {
  const f = fake([obs("Game launcher", [])], ['{"do":"click","target":"gear icon"}', '{"do":"done"}']);
  const out = await runTask("change the launcher options", AUTO, f.deps);
  assert.equal(out.status, "done");
  assert.deepEqual(f.log.finds, ["gear icon"]);
  assert.deepEqual([f.log.acts[0].op, f.log.acts[0].x, f.log.acts[0].y], ["click", 500, 300]);
  const off = fake([obs("Game launcher", [])], ['{"do":"click","target":"gear icon"}', '{"do":"click","target":"gear icon"}', '{"do":"click","target":"gear icon"}']);
  const out2 = await runTask("change the launcher options", { ...AUTO, vision: false }, off.deps);
  assert.equal(out2.status, "stuck", "without pictures it gives up after three misses");
  assert.equal(off.log.finds.length, 0);
});

test("loop: hard limits pause in auto mode and hand that part to the owner", async () => {
  clearRun();
  const shop = obs("Cart", [el(1, "Place order")]);
  const f = fake([shop], ['{"do":"click","id":1}', '{"do":"done","say":"Finished."}']);
  const out = await runTask("finish my order", AUTO, f.deps);
  assert.equal(out.status, "paused");
  assert.match(out.say, /never buy/);
  assert.match(f.log.said[0] ?? "", /won't buy/, "said before it started");
  assert.equal(f.log.acts.length, 0, "nothing was clicked");
  assert.equal(currentRun().pending.kind, "yours");
  const done = await resumeRun(true, f.deps);
  assert.equal(done.status, "done");
  assert.equal(f.log.acts.length, 0, "carry on never clicks the buy button itself");
});

test("loop: ask mode asks before risky steps; go ahead runs it, no skips it", async () => {
  clearRun();
  const s = obs("Notepad", [el(1, "Save")]);
  const f = fake([s], ['{"do":"click","id":1}', '{"do":"done"}']);
  const out = await runTask("save this file", { ...AUTO, mode: "ask" }, f.deps);
  assert.equal(out.status, "paused");
  assert.match(out.say, /Next I'll click save\. Okay\?/);
  assert.equal(f.log.acts.length, 0);
  const r = await resumeRun(true, f.deps);
  assert.equal(r.status, "done");
  assert.deepEqual(f.log.acts.map((a) => a.op), ["click"]);
  clearRun();
  const g = fake([s], ['{"do":"click","id":1}', '{"do":"done","say":"Left it."}']);
  await runTask("save this file", { ...AUTO, mode: "ask" }, g.deps);
  const no = await resumeRun(false, g.deps);
  assert.equal(no.say, "Left it.");
  assert.equal(g.log.acts.length, 0);
});

test("loop: explain mode never touches the screen; stop ends a run at once; a UAC prompt is the owner's", async () => {
  const f = fake([obs("Desktop", [])], ["1. Right-click the desktop.\n2. Pick Personalize."]);
  const out = await runTask("change my wallpaper", { ...AUTO, mode: "explain" }, f.deps);
  assert.equal(out.status, "explained");
  assert.match(out.say, /Personalize/);
  assert.equal(f.log.acts.length + f.log.began, 0);
  const sp = await runTask("find the sound settings", { ...AUTO, mode: "explain" }, fake([]).deps);
  assert.match(sp.say, /Windows and I/);

  const g = fake([obs("Notepad", [el(1, "Font")])], ['{"do":"click","id":1}', '{"do":"click","id":1}', '{"do":"click","id":1}']);
  g.deps.act = async (a) => {
    g.log.acts.push(a);
    g.stop();
    return "ok";
  };
  const stopped = await runTask("change the font", AUTO, g.deps);
  assert.equal(stopped.status, "stopped");
  assert.equal(g.log.acts.length, 1, "nothing after the stop");
  assert.equal(g.log.ended, 1, "the banner goes");

  clearRun();
  const u = fake([obs("User Account Control", [], { uac: true })]);
  const p = await runTask("install the driver", AUTO, u.deps);
  assert.equal(p.status, "paused");
  assert.match(p.say, /permission prompt/);
  assert.equal(u.log.acts.length, 0);
});

test("loop: a step limit stops runaway plans", async () => {
  const f = fake([obs("App", [el(1, "Next page", "link")])], Array.from({ length: 30 }, () => '{"do":"click","id":1}'));
  const out = await runTask("read everything", { ...AUTO, maxSteps: 4 }, f.deps);
  assert.equal(out.status, "stuck");
  assert.match(out.say, /taken 4 steps/);
  assert.equal(f.log.acts.length, 4);
});

// ---------- games ----------

const GAMES = [
  { id: "riot:valorant", name: "VALORANT", store: "riot" },
  { id: "riot:league_of_legends", name: "League of Legends", store: "riot" },
  { id: "steam:730", name: "Counter-Strike 2", store: "steam", lastPlayed: 300 },
  { id: "steam:271590", name: "Grand Theft Auto V", store: "steam", lastPlayed: 100 },
  { id: "epic:Fortnite", name: "Fortnite", store: "epic" },
  { id: "steam:1", name: "Dark Souls III", store: "steam" },
  { id: "steam:2", name: "Dark Souls II", store: "steam" },
];

test("games: spoken names and nicknames find the right game", () => {
  assert.equal(matchGame(GAMES, "valorant").game.id, "riot:valorant");
  assert.equal(matchGame(GAMES, "league").game.id, "riot:league_of_legends");
  assert.equal(matchGame(GAMES, "cs2").game.id, "steam:730");
  assert.equal(matchGame(GAMES, "gta 5").game.id, "steam:271590");
  assert.equal(matchGame(GAMES, "dark souls 3").game.id, "steam:1");
  assert.equal(matchGame(GAMES, "dark souls").ambiguous.length, 2, "two close ones: it asks");
  assert.equal(matchGame(GAMES, "music"), null);
  assert.equal(matchGame(GAMES, "vs code"), null);
  assert.equal(matchGame([], "valorant"), null);
  assert.match(summarize(GAMES), /^You have 7 games: 4 on Steam, 2 on Riot and 1 on Epic\. Recently played: Counter-Strike 2 and Grand Theft Auto V\.$/);
  assert.match(summarize([]), /couldn't find any games/);
});

// ---------- voice phrases ----------

installCompanion({ "companion.on": "1" });
installCameraVoice();
installArgusHands();
const go = (said) => matchCommand(said);
const expect = (said, op, arg) => {
  const s = go(said);
  assert.ok(s, `no match for "${said}"`);
  assert.equal(s.action, "argus_hands", `"${said}" → ${s.action} ${JSON.stringify(s.args)}`);
  assert.equal(s.args.op, op, `"${said}" op`);
  if (arg !== undefined) assert.equal(s.args.arg, arg, `"${said}" arg`);
};

test("voice: every Hands example routes to Argus", () => {
  handsLive.games = GAMES;
  for (const e of [...HANDS_GAMES, ...HANDS_SCREEN]) expect(e.example, go(e.example).args.op);
  assert.ok(CATALOG.indexOf(HANDS_SCREEN[0]) > CATALOG.findLastIndex((e) => e.group !== "Argus hands"), "screen tasks sit at the very end");
});

test("voice: screen tasks, modes and settings", () => {
  expect("argus rename these files", "do", "rename these files");
  expect("rename these files", "do", "rename these files");
  expect("find the bluetooth setting", "do", "find the bluetooth settings");
  expect("open the night light settings", "do", "find the night light settings");
  expect("fill in this form", "do", "fill in this form");
  expect("tell me how to change my wallpaper", "explain", "change my wallpaper");
  assert.equal(go("show me how to change my wallpaper").action, "companion", "show me how is the companion's lesson");
  expect("work on your own", "mode", "auto");
  expect("ask me before risky steps", "mode", "ask");
  expect("just explain", "mode", "explain");
  expect("hands off", "stop");
  // Existing commands keep winning.
  assert.equal(go("rename this chat to trip plans").action, "chat_rename");
  assert.equal(go("open sound settings").action, "windows_settings");
  assert.equal(go("open chrome").action, "open_app");
  assert.notEqual(go("whats on my screen")?.action, "argus_hands");
  assert.notEqual(go("argus come here")?.action, "argus_hands");
  assert.equal(go("argus what time is it")?.action === "argus_hands", false, "a question isn't a screen task");
});

test("voice: stop, go ahead and no only while Argus works or waits", () => {
  assert.notEqual(go("stop").action, "argus_hands", "plain stop is voice control's own when Argus is idle");
  handsLive.working = true;
  expect("stop", "stop");
  expect("argus stop", "stop");
  handsLive.working = false;
  handsLive.pending = true;
  expect("go ahead", "approve");
  expect("carry on", "approve");
  expect("skip that", "deny");
  handsLive.pending = false;
  assert.notEqual(go("go ahead")?.action, "argus_hands");
});

test("voice: games by name, the last game, the list, and in-game keys", () => {
  handsLive.games = GAMES;
  expect("launch valorant", "launch", "riot:valorant");
  expect("play league", "launch", "riot:league_of_legends");
  expect("start cs2", "launch", "steam:730");
  expect("start my last game", "last");
  expect("what games do i have", "list");
  expect("record that", "clip");
  expect("mute discord", "mute");
  expect("deafen me on discord", "deafen");
  expect("whats my fps", "fps");
  expect("screenshot the game", "screenshot");
  // Not games: everything else stays as it was.
  assert.equal(go("launch vs code").action, "open_app");
  assert.notEqual(go("play music")?.action, "argus_hands");
  // A plain "screenshot" goes to the game only while one is in front.
  assert.notEqual(go("take a screenshot").action, "argus_hands");
  handsLive.inGame = true;
  expect("take a screenshot", "screenshot");
  handsLive.inGame = false;
});
