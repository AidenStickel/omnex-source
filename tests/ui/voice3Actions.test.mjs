// Voice control 3: the smart commands (facts, what's open, PC and Omnex status, what's playing, latest download,
// find a file, snap, close everything but Omnex, volume by a percent, bare "close"), the close plan, and the
// voice test's scoring. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCommand, describeStep, needsConfirm, parseAiActions } from "../../src/lib/voice/commands.ts";
import "../../src/lib/voice/v3/actions3.ts";
import { appLabel, choose, closedSay, listQuestion, planClose, shortTitle } from "../../src/lib/voice/v3/closeFlow.ts";
import { addRun, expected, parseHistory, scoreItem, summarize, TEST_PHRASES, weeklyDue } from "../../src/lib/voice/v3/voiceTest.ts";
import { resolve } from "../../src/lib/voice/v3/resolve.ts";
import { emptyBrain } from "../../src/lib/voice/v3/learning.ts";
import { emptyStore } from "../../src/lib/voice/learned.ts";
import { remember } from "../../src/lib/voice/smart.ts";

const m = (t) => matchCommand(t);
const is = (t, action, args = {}) => {
  const s = m(t);
  assert.ok(s, `no match for “${t}”`);
  assert.equal(s.action, action, `“${t}” → ${s.action} ${JSON.stringify(s.args)}`);
  for (const [k, v] of Object.entries(args)) assert.equal(s.args[k], v, `“${t}” ${k}`);
  assert.doesNotMatch(describeStep(s), /^Unknown action/);
  return s;
};

test("the smart commands are built-ins (zero tokens) with plain descriptions", () => {
  is("remember my game project is RovePlay", "remember_fact", { key: "my game project", value: "RovePlay" });
  is("forget my game project", "forget_fact", { key: "my game project" });
  is("what apps are open", "whats_open");
  is("how many chrome windows are open", "whats_open", { name: "chrome" });
  is("how is my pc doing", "pc_status");
  is("how is omnex doing", "omnex_status");
  is("what's playing", "whats_playing");
  is("open my latest download", "latest_download");
  is("find the file called budget", "find_file", { name: "budget" });
  is("snap chrome to the left", "snap_window", { side: "left", name: "chrome" });
  is("snap it to the right", "snap_window", { side: "right" });
  is("close everything except omnex", "close_others");
  is("volume up 20 percent", "volume", { op: "up", level: "20" });
  is("play lo-fi", "play_media", { query: "lo fi" });
  is("play lofi on youtube", "play_media", { query: "lofi", app: "youtube" });
  assert.equal(m("play").action, "media", "plain play is the media key");
  assert.equal(m("play the music").action, "media");
  const bare = is("close", "window");
  assert.equal(bare.missing, "name");
  assert.equal(bare.ask, "Close which app?");
  assert.equal(needsConfirm(m("close everything except omnex")), true, "risky: asks once");
  // The home AI may plan them too (same allowlist).
  assert.equal(parseAiActions(JSON.stringify({ actions: [{ action: "pc_status", args: {} }] })).ok, true);
});

test("“close” guesses the app just used, else asks", () => {
  const memory = remember({}, [{ action: "open_app", args: { name: "notepad" } }]);
  const d = resolve("close it", { brain: emptyBrain(), memory, macros: [], learned: emptyStore() });
  assert.equal(d.kind, "run");
  assert.equal(d.steps[0].args.name, "notepad");
});

test("the close plan: one saved window closes, several ask, unsaved asks, none says so", () => {
  const w = (id, title, unsaved = false) => ({ id, title, exe: "notepad", unsaved });
  assert.deepEqual(planClose("notepad", []), { kind: "none", say: "No Notepad window is open." });
  assert.equal(planClose("notepad", [w(1, "todo.txt - Notepad")]).kind, "one");
  const u = planClose("notepad", [w(1, "*todo.txt - Notepad", true)]);
  assert.equal(u.kind, "unsaved");
  assert.equal(u.question, "todo.txt has unsaved changes. Save, don't save, or cancel?");
  const many = planClose("notepad", [w(1, "a.txt - Notepad"), w(2, "*b.txt - Notepad", true), w(3, "c.txt - Notepad")]);
  assert.equal(many.question, "You have 3 Notepad windows open. Close all of them, just the front one, or should I list them?");
  assert.equal(listQuestion(many.wins), "1: a.txt. 2: b.txt. 3: c.txt. Which one? Say a number or a name, or “all”.");
  assert.deepEqual(choose(many.wins, "front").close.map((x) => x.id), [1]);
  assert.deepEqual(choose(many.wins, "all").unsaved.map((x) => x.id), [2]);
  assert.deepEqual(choose(many.wins, 2).close.map((x) => x.id), [3]);
  assert.equal(shortTitle("● main.rs - omnex - Visual Studio Code"), "main.rs - omnex");
  assert.equal(appLabel("vs code", []), "Vs Code");
  assert.equal(closedSay("Notepad", 3, []), "Closed 3 Notepad windows.");
  assert.equal(closedSay("Notepad", 0, ["*todo.txt - Notepad"]), "todo.txt is asking whether to save. Answer it on screen.");
});

test("test with my voice: about 30 commands, each with a known result; scoring and the weekly trend", () => {
  assert.ok(TEST_PHRASES.length >= 30);
  for (const p of TEST_PHRASES) assert.ok(expected(p).length, `“${p}” must be a command`);
  const ctx = { brain: emptyBrain(), memory: {}, macros: [], learned: emptyStore() };
  const right = scoreItem("open notepad", "Open Notepad.", resolve("Open Notepad.", ctx), 160);
  const wrong = scoreItem("open notepad", "Tai Pillow", resolve("Tai Pillow", ctx), 150);
  assert.equal(right.right, true);
  assert.equal(wrong.right, false);
  const run = summarize([right, wrong], 1000);
  assert.deepEqual([run.right, run.total, run.medianMs], [1, 2, 160]);
  let h = parseHistory("");
  assert.equal(weeklyDue(h, 0), true);
  h = addRun(h, run);
  assert.equal(parseHistory(JSON.stringify(h)).runs.length, 1);
  assert.equal(weeklyDue(h, 1000 + 86_400_000), false);
  assert.equal(weeklyDue(h, 1000 + 8 * 86_400_000), true);
});

test("the scorecard: one 0–10 score per area with the 9.5 target, from what was measured", async () => {
  const { scorecard, speedScore, addSnapshot, snapshot, parseSnapshots, TARGET } = await import("../../src/lib/voice/v3/scorecard.ts");
  assert.equal(TARGET, 9.5);
  assert.equal(speedScore(250), 10);
  assert.equal(speedScore(500), 9.5);
  assert.equal(speedScore(1100), 8);
  const day = { total: 10, ok: 9, wrong: 1, unsure: 1, notFound: 0, ms: [200, 300, 400], rescued: 0, yes: 3, no: 1 };
  const areas = Object.fromEntries(scorecard(day, { at: 0, right: 29, total: 30, medianMs: 150, items: [] }).map((a) => [a.id, a.score]));
  assert.deepEqual(areas, { hearing: 9.7, speed: 10, stuck: 10, askAgain: 7.5, success: 9 });
  const empty = scorecard({ total: 0, ok: 0, wrong: 0, unsure: 0, notFound: 0, ms: [] }, null);
  assert.ok(empty.every((a) => a.score === null), "nothing measured: no made-up score");
  let s = addSnapshot([], snapshot("2026-12-24", scorecard(day, null)));
  s = addSnapshot(s, snapshot("2026-12-24", scorecard(day, null)));
  assert.equal(parseSnapshots(JSON.stringify(s)).length, 1, "one per day");
});

test("the editable ask-first list: add, drop, but power and deleting always ask", async () => {
  const { asksFirst, askRows, parseAskRules, toggleAsk, LOCKED } = await import("../../src/lib/voice/v3/askFirst.ts");
  let r = parseAskRules("");
  assert.equal(asksFirst({ action: "open_app", args: { name: "x" } }, r), false);
  assert.equal(asksFirst({ action: "window", args: { op: "close", name: "x" } }, r), false);
  r = toggleAsk(r, "open_app", true);
  assert.equal(asksFirst({ action: "open_app", args: { name: "x" } }, r), true, "added");
  r = toggleAsk(r, "power", false);
  assert.equal(asksFirst({ action: "power", args: { op: "restart" } }, r), true, "locked");
  r = toggleAsk(r, "macro_create", true);
  r = toggleAsk(r, "macro_create", false);
  assert.deepEqual(parseAskRules(JSON.stringify(r)).always, ["open_app"]);
  assert.deepEqual(parseAskRules(JSON.stringify({ never: ["power", "bogus"] })).never, [], "locked or unknown are ignored");
  assert.ok(askRows(r).some((x) => x.id === "power" && x.locked && x.asks));
  assert.ok(LOCKED.has("close_others"));
});
