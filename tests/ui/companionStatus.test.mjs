// Companion Part 1c (AI status and usage): the phrases (with or without the name; old meanings kept while it's
// off), the answers a question waits for, the words (plain times, nicknames only, never an "@"), the forecast,
// the card, job control and switching that ask first, the progress sign and working animation, throw to wake.
// Run: node --test tests/ui
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { forms, matchCommand } from "../../src/lib/voice/commands.ts";
import { compilePhrase } from "../../src/lib/voice/catalog.ts";
import "../../src/lib/voice/v3/teachActions.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { COMPANION_1C } from "../../src/lib/voice/companionCommands1c.ts";
import { rewriteSynonyms } from "../../src/lib/voice/v3/synonyms.ts";
import { busy, live, resetLive } from "../../src/lib/companion/live.ts";
import * as F from "../../src/lib/companion/statusFmt.ts";
import { WORK_STATE, progressSign, workingNow } from "../../src/lib/companion/statusLook.ts";
import { grabWakes } from "../../src/companion/decide.ts";
import { StateMachine } from "../../src/lib/companion/state.ts";
import { COMPANION_DEFAULTS, decodeCompanion } from "../../src/lib/companion/settings.ts";

installCompanion({ "companion.on": "1" });
beforeEach(() => {
  resetLive();
  live.on = true;
});

const op = (t) => {
  const s = matchCommand(t);
  return s?.action === "companion" ? [s.args.op, s.args.arg ?? ""] : s ? [s.action, ""] : null;
};

// ---------- phrases ----------

test("every Part 1c example matches its own entry", () => {
  for (const e of COMPANION_1C) {
    assert.ok(matchCommand(e.example), `no match: ${e.example}`);
    assert.ok(e.phrases.some((p) => compilePhrase(p).test(forms(e.example).n)), `not its own pattern: ${e.example}`);
  }
});

test("status questions, with or without the name", () => {
  const cases = {
    "how's my usage": ["status", "usage"], "vio how's my usage": ["status", "usage"], "am i close to my limit": ["status", "usage"],
    "what's claude doing": ["status", "doing|claude"], "axo what is codex working on": ["status", "doing|codex"], "what are my ais doing": ["status", "doing|claude"],
    "when does my limit reset": ["status", "resets"], "when is my next reset": ["status", "resets"], "when does the weekly limit reset": ["status", "resets"],
    "how are my code sessions": ["status", "code"], "how's the home ai": ["status", "home"], "how is lm studio doing": ["status", "home"],
    "what's running": ["status", "running"], "how much have i spent today": ["status", "spent"], "how much did ai cost me today": ["status", "spent"],
    "what did claude finish": ["status", "finished"], "which ai was best today": ["status", "best"], "how much did local save me": ["status", "saved"],
    "when should i start a big job": ["status", "bigjob"], "what did my ais do today": ["status", "recap"], "show me my status": ["status", "card"],
    "crt bot how's my usage": ["status", "usage"],
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(op(said), want, said);
});

test("job control and switching", () => {
  const cases = {
    "pause my jobs": ["jobs", "pause"], "resume the jobs": ["jobs", "resume"], "cancel the job": ["jobs", "stop"], "stop the code session": ["jobs", "stop"],
    "retry the failed jobs": ["jobs", "retry"], "retry failed": ["jobs", "retry"], "start the next job": ["jobs", "next"],
    "switch to my other claude account": ["switchacct", "claude-cli"], "use my other chatgpt account": ["switchacct", "codex-cli"], "switch to my other account": ["switchacct", "claude-cli"], "switch accounts": ["open_page", ""],
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(op(said), want, said);
});

test("old meanings stay while the companion is off", () => {
  live.on = false;
  assert.deepEqual(op("what's running"), ["automation_status", ""]);
  assert.deepEqual(op("how much have i spent today"), ["usage_today", ""]);
  assert.deepEqual(op("when do my limits reset"), ["limit_reset", ""]);
  // Questions that never meant anything else still work (and open the companion).
  assert.deepEqual(op("how's my usage"), ["status", "usage"]);
});

test("everyday wordings go through the synonyms", () => {
  assert.equal(rewriteSynonyms("am i running out of claude"), "hows my usage");
  assert.equal(rewriteSynonyms("how much vram is used"), "hows the home ai");
  assert.equal(rewriteSynonyms("did claude finish yet"), "what did claude finish");
});

test("a waiting question takes yes / no, and switch / pause / keep going at 98%", () => {
  assert.equal(op("yes")?.[0] === "statusask", false, "no question waits: yes means nothing here");
  live.ask = { kind: "confirm", op: "dostop", arg: "task:1", until: Date.now() + 20000 };
  assert.ok(busy(), "it keeps listening without the wake word");
  assert.deepEqual(op("yes"), ["statusask", "yes"]);
  assert.deepEqual(op("vio no thanks"), ["statusask", "no"]);
  live.ask = { kind: "details", op: "status", arg: "usage||full", until: Date.now() + 20000 };
  assert.deepEqual(op("tell me more"), ["statusask", "yes"]);
  live.ask = { kind: "limit98", op: "limitpick", arg: "claude-cli", until: Date.now() + 20000 };
  assert.deepEqual(op("switch"), ["limitpick", "switch"]);
  assert.deepEqual(op("pause it"), ["limitpick", "pause"]);
  assert.deepEqual(op("keep going"), ["limitpick", "keep"]);
  live.ask = { kind: "confirm", op: "dostop", arg: "task:1", until: Date.now() - 1 };
  assert.notDeepEqual(op("yes"), ["statusask", "yes"], "an old question has expired");
});

test("the Status settings decode with their defaults", () => {
  const d = decodeCompanion({});
  assert.equal(d.cardTime, "auto");
  assert.equal(d.statusDetail, "short");
  assert.equal(d.nearAt, "80,90,98");
  assert.equal(d.alertSound, "chime");
  assert.equal(d.checkIns, "alerts");
  assert.equal(d.recap, "night");
  assert.equal(d.summaries, "short");
  const s = decodeCompanion({ "companion.cardTime": "closed", "companion.nearAt": "70,85,95", "companion.checkIns": "bogus" });
  assert.equal(s.cardTime, "closed");
  assert.equal(s.nearAt, "70,85,95");
  assert.equal(s.checkIns, COMPANION_DEFAULTS.checkIns);
});

// ---------- words ----------

const NOW = new Date(2026, 11, 26, 13, 40).getTime(); // Saturday 1:40 PM
const H = 3600000;
const acct = (o) => ({ providerId: "claude-cli", id: null, label: "This computer's sign-in", active: false, signedIn: true, windows: [], ...o });
const win = (kind, percent, resetsAt) => ({ kind, label: kind === "seven_day" ? "Weekly (all models)" : "5-hour session", percent, resetsAt });
const snap = (o = {}) => ({ ...F.emptySnap(NOW), ...o });
const ACCTS = [
  acct({ id: null, label: "This computer's sign-in", active: true, windows: [win("five_hour", 54, NOW + 2 * H), win("seven_day", 22, NOW + 2 * 24 * H)] }),
  acct({ id: "a2", label: "owner.private@example.com", windows: [win("five_hour", 12, NOW + 4 * H), win("seven_day", 30, NOW + 3 * 24 * H)] }),
  acct({ id: "a3", label: "Work", windows: [win("five_hour", 80, NOW + H), win("seven_day", 60, NOW + 24 * H)] }),
  { providerId: "codex-cli", id: null, label: "This computer's sign-in", active: true, signedIn: true, windows: [{ kind: "secondary", label: "Weekly", percent: 40, resetsAt: NOW + 5 * 24 * H }] },
];

test("times read plainly", () => {
  assert.equal(F.clock(new Date(2026, 11, 26, 15, 40).getTime()), "3:40 PM");
  assert.equal(F.clock(new Date(2026, 11, 26, 0, 5).getTime()), "12:05 AM");
  assert.equal(F.inText(NOW + 25 * 60000, NOW), "in 25 min");
  assert.equal(F.inText(NOW + 2 * H, NOW), "in 2 h");
  assert.equal(F.inText(NOW + 3 * H + 20 * 60000, NOW), "in 3 h 20 min");
  assert.equal(F.whenText(NOW + 2 * H, NOW), "at 3:40 PM, in 2 h");
  assert.equal(F.whenText(new Date(2026, 11, 27, 9, 0).getTime(), NOW), "tomorrow at 9:00 AM");
  assert.equal(F.whenText(new Date(2026, 11, 28, 9, 0).getTime(), NOW), "on Monday at 9:00 AM");
  assert.equal(F.took(12 * 60000), "12 min");
  assert.equal(F.took(125 * 60000), "2 h 5 min");
});

test("nicknames only: never an email", () => {
  assert.equal(F.nick(ACCTS[0]), "Claude · Main");
  assert.equal(F.nick(ACCTS[1], 1), "Claude · Account 2");
  assert.equal(F.nick(ACCTS[2], 2), "Claude · Work");
  assert.equal(F.nick(ACCTS[3]), "ChatGPT · Main");
  assert.equal(F.scrub("Switched to someone@example.com today"), "Switched to an account today");
  const s = snap({ accounts: ACCTS });
  const all = [F.usageShort(s), F.usageFull(s), F.resetsLine(s), F.bestTime(s), JSON.stringify(F.cardData(s)), "question" in F.switchPlan(ACCTS, "claude-cli") ? F.switchPlan(ACCTS, "claude-cli").question : ""];
  for (const t of all) assert.ok(!t.includes("@"), `an @ slipped out: ${t}`);
});

test("usage sums up every account and names the best one", () => {
  const s = snap({ accounts: ACCTS });
  assert.equal(F.usageShort(s), "Claude: 3 accounts, best one 30% used. ChatGPT: 40% of the week.");
  const full = F.usageFull(s);
  assert.match(full, /Claude · Main \(in use\): 5-hour 54%, resets at 3:40 PM, in 2 h; weekly 22%/);
  assert.match(full, /Claude · Work: 5-hour 80%/);
  assert.equal(F.resetsLine(s), "Claude's 5-hour limit resets at 3:40 PM, in 2 h; weekly resets on Monday at 1:40 PM. ChatGPT's weekly limit resets on Thursday at 1:40 PM.");
  assert.match(F.usageShort(snap()), /can't see any plan usage/);
});

test("forecast math", () => {
  assert.equal(F.pacePerHour([[0, 10], [5 * 60000, 20]]), null, "under 10 minutes of readings");
  assert.equal(F.pacePerHour([[0, 10], [30 * 60000, 20]]), 20);
  assert.equal(F.pacePerHour([[0, 20], [30 * 60000, 10]]), null, "falling (a reset) isn't a pace");
  assert.equal(F.fullAt(NOW, 60, 20, null), NOW + 2 * H);
  assert.equal(F.fullAt(NOW, 60, 20, NOW + H), null, "resets before it fills");
  assert.equal(F.fullAt(NOW, 100, 20, null), null);
  assert.equal(F.fullAt(NOW, 50, 0, null), null);
  const s = snap({ accounts: ACCTS, pace: [{ ai: "claude-cli", kind: "five_hour", fullAt: new Date(2026, 11, 26, 16, 10).getTime() }, { ai: "codex-cli", kind: "secondary", fullAt: null }] });
  assert.equal(F.forecastLine(s), "At this pace you'll hit the Claude 5-hour limit around 4:10 PM");
  assert.equal(F.forecastLine(snap({ accounts: ACCTS })), "");
});

test("the best time for a big job", () => {
  const low = [acct({ active: true, windows: [win("five_hour", 20, NOW + H), win("seven_day", 30, NOW + 48 * H)] })];
  assert.match(F.bestTime(snap({ accounts: low })), /^Now is good: Claude is at 20%/);
  const busy5 = [acct({ active: true, windows: [win("five_hour", 70, NOW + 2 * H), win("seven_day", 30, NOW + 48 * H)] })];
  assert.equal(F.bestTime(snap({ accounts: busy5 })), "Right after the 3:40 PM reset (in 2 h). Claude is at 70% now.");
  const week = [acct({ active: true, windows: [win("five_hour", 10, NOW + 2 * H), win("seven_day", 95, NOW + 48 * H)] }), acct({ id: "x", label: "Spare", windows: [win("five_hour", 5, NOW + H), win("seven_day", 10, NOW + 48 * H)] })];
  assert.equal(F.bestTime(snap({ accounts: week })), "Claude's week is nearly used up. Switch to Claude · Spare (10% used) for a big job.");
});

const JOBS = [
  { id: "s1", kind: "code", ai: "claude", title: "Fix the login page", state: "run", pct: 40, since: NOW - 12 * 60000, at: NOW },
  { id: "t1", kind: "task", ai: "claude-cli", title: "Nightly report", state: "queued", pct: null, since: NOW, at: NOW },
  { id: "t2", kind: "task", ai: "claude-cli", title: "Translate docs", state: "fail", pct: null, since: NOW, at: NOW - 60000, error: "429 rate limit reached" },
  { id: "s2", kind: "code", ai: "codex", title: "Add tests", state: "done", pct: null, since: NOW - H, at: NOW - 30 * 60000, finished: "Added 12 tests; all pass." },
  { id: "a1", kind: "agent", ai: "claude", title: "Refactor billing", state: "need", pct: null, since: NOW - H, at: NOW },
];

test("jobs: running, doing, code sessions, finished, failures in plain words", () => {
  const s = snap({ jobs: JOBS });
  assert.equal(F.runningLine(s), "1 running: “Fix the login page” (Claude, 40% done, running 12 min). 1 needs you, 1 waiting in the queue.");
  assert.equal(F.doingLine(s), "Claude is working on “Fix the login page”, 40% done, running 12 min. 1 more session too.");
  assert.equal(F.doingLine(s, "codex"), "ChatGPT isn't working on anything right now.");
  assert.equal(F.codeLine(s), "Code sessions: 1 running, 1 need you, 1 done. “Fix the login page” is 40% done, running 12 min.");
  assert.equal(F.finishedLine(s, "short", NOW - 2 * H), "1 finished: “Add tests”.");
  assert.equal(F.finishedLine(s, "detailed", NOW - 2 * H), "1 finished: “Add tests”: Added 12 tests; all pass.");
  assert.match(F.finishedLine(s, "off", 0), /Summaries are off/);
  assert.equal(F.failLine(JOBS[2]), "“Translate docs” failed: it hit a usage limit. Switch account or wait for the reset, then retry.");
  assert.match(F.failLine({ ...JOBS[2], error: "network timeout" }), /the connection dropped\. Check the internet/);
  assert.equal(F.runningLine(snap({ automationOn: false })), "Nothing is running right now. Automation is paused.");
});

test("stop and switch ask first, naming the job and the account by nickname", () => {
  const stop = F.stopPlan(JOBS);
  assert.deepEqual(stop, { ref: "code:s1", question: "Stop the code session “Fix the login page”? Yes or no." });
  assert.deepEqual(F.stopPlan(JOBS.filter((j) => j.kind === "task")), { ref: "task:t1", question: "Stop the task “Nightly report”? Yes or no." });
  assert.equal(F.stopPlan([JOBS[3]]), null);
  const sw = F.switchPlan(ACCTS, "claude-cli");
  assert.equal(sw.question, "Switch Claude to Account 2 (30% used)? Yes or no.");
  assert.equal(sw.arg, "claude-cli|a2|Claude · Account 2");
  assert.match(F.switchPlan(ACCTS, "codex-cli").none, /only have one ChatGPT account/);
});

test("money, savings, the home AI and the router", () => {
  const m = { apiToday: 0.42, planValueToday: 6.6, tokensToday: 1234567, savedToday: 0.3, savedWeek: 2.1, savedMonth: 8 };
  assert.equal(F.moneyLine(m), "$0.42 of API today; your plans gave $6.60 of work. 1.2M tokens so far.");
  assert.equal(F.savedLine(m), "The home AI saved about $0.30 today, $2.10 this week and $8.00 this month.");
  const h = { model: "Qwen3 30B", onGpu: true, pcMode: "Code", tokPerS: 41.6, vramUsedMb: 22800, vramTotalMb: 24576, ramFree: 4 * 2 ** 30, ramTotal: 64 * 2 ** 30, answering: 1, waiting: 2, up: true };
  assert.equal(F.homeLine(h), "Qwen3 30B is loaded on the graphics card (Code mode), about 42 words a second. Graphics memory 22.3 of 24 GB, RAM 60 GB of 64 GB. Careful: graphics memory is nearly full and RAM is nearly full. It's answering 1, 2 waiting.");
  assert.match(F.homeLine({ ...h, vramUsedMb: 8000, ramFree: 40 * 2 ** 30, answering: 0, waiting: 0 }), /^Qwen3 30B is loaded on the graphics card \(Code mode\), about 42 words a second\.$/);
  assert.match(F.homeLine(null), /isn't running/);
  assert.equal(F.bestAiLine({ best: "qwen3-30b", bestRate: 0.86, cheapest: "haiku", busiest: "sonnet", busiestN: 14 }), "Qwen3-30b passed the most checks (at least 86%), haiku was the cheapest, sonnet answered the most (14).");
});

test("the card: bars per plan, the best account to switch to, jobs with %, money", () => {
  const c = F.cardData(snap({ accounts: ACCTS, jobs: JOBS, money: { apiToday: 0.42, planValueToday: 6.6, tokensToday: 0, savedToday: 0, savedWeek: 0, savedMonth: 0 } }));
  assert.equal(c.plans.length, 2);
  assert.equal(c.plans[0].name, "Claude");
  assert.equal(c.plans[0].sub, "Main · 3 accounts · best Account 2 30%");
  assert.deepEqual(c.plans[0].bars.map((b) => [b.label, b.pct]), [["5 h", 54], ["Week", 22]]);
  assert.equal(c.plans[0].bars[0].reset, "3:40 PM · 2 h");
  assert.deepEqual(c.plans[0].switchTo, { provider: "claude-cli", id: "a2", nick: "Claude · Account 2" });
  assert.deepEqual(c.jobs.map((j) => [j.title, j.state, j.pct]), [["Fix the login page", "run", 40], ["Nightly report", "queued", null], ["Translate docs", "fail", null], ["Refactor billing", "need", null]]);
  assert.equal(c.money, "$0.42 API · plans $6.60 of work");
  assert.ok(!JSON.stringify(c).includes("@"));
});

test("the progress sign and the working animation", () => {
  assert.deepEqual(progressSign(snap({ jobs: JOBS })), { label: "Fix the login page", pct: 40, text: "40%" });
  assert.equal(progressSign(snap({ jobs: [JOBS[1]] })), null, "nothing runs: no sign");
  const imp = { id: "improve", kind: "improve", ai: "local", title: "x", state: "run", pct: null, since: NOW - 23 * 60000, at: NOW };
  assert.deepEqual(progressSign(snap({ jobs: [imp] })), { label: "Improve", pct: null, text: "20 min" });
  assert.equal(workingNow(snap({ jobs: JOBS })), true);
  assert.equal(workingNow(snap({ jobs: [imp] })), false, "Improve runs on its own; the sign shows it");
  for (const id of ["vio", "axolotl", "cube", "crt"]) assert.ok(WORK_STATE[id], `${id} has a working animation`);
});

test("throw to wake: grabbing a sleeping companion wakes it; it lands, then stretches", () => {
  assert.equal(grabWakes(true, false), true);
  assert.equal(grabWakes(false, false), false);
  assert.equal(grabWakes(true, true), false, "a stopped copy does nothing");
  const sm = new StateMachine();
  sm.sleep(0);
  assert.ok(sm.asleep);
  sm.play("drag", 100);
  sm.wake(110);
  assert.equal(sm.asleep, false, "awake while carried");
  assert.equal(sm.cur, "drag", "still shown carried");
  sm.release(500, "thrown");
  sm.release(900, "drop");
  assert.equal(sm.cur, "drop");
  sm.update(900 + 800);
  assert.equal(sm.play("surprised", 1700), true);
  sm.update(1700 + 1300);
  assert.equal(sm.play("wake", 3000), true, "the wake stretch plays after it lands");
});
