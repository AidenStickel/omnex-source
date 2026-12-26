// Companion Part 1c: the alerts it raises by itself. Near a limit at the thresholds setting (worried, then
// sweating), the weekly 95% warning, the 98% handoff offer, the 98% question while a job runs, a reset (cheer),
// jobs that finish, fail (plain words + Retry / Open it) or need you, quiet hours, check-ins and the daily recap.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { bandOf, checkInDue, deliver, moodFor, newWatch, parseNear, recapDue, watchStep } from "../../src/lib/companion/statusAlerts.ts";
import { emptySnap } from "../../src/lib/companion/statusFmt.ts";

const NOW = new Date(2026, 11, 26, 13, 40).getTime();
const H = 3600000;
const TH = [80, 90, 98];
const plan = (five, week, o = {}) => ({
  ...emptySnap(o.at ?? NOW),
  accounts: [{ providerId: "claude-cli", id: null, label: "This computer's sign-in", active: true, signedIn: true, windows: [{ kind: "five_hour", label: "5-hour session", percent: five, resetsAt: o.fiveReset ?? NOW + 2 * H }, { kind: "seven_day", label: "Weekly (all models)", percent: week, resetsAt: NOW + 48 * H }] }],
  jobs: o.jobs ?? [],
});
const run = (steps) => {
  let st = newWatch();
  const all = [];
  for (const s of steps) {
    const r = watchStep(st, s, TH);
    st = r.state;
    all.push(r.alerts);
  }
  return all;
};

test("thresholds read from the setting", () => {
  assert.deepEqual(parseNear("80,90,98"), [80, 90, 98]);
  assert.deepEqual(parseNear("95, 70,85"), [70, 85, 95]);
  assert.deepEqual(parseNear("nonsense"), [80, 90, 98]);
  assert.equal(bandOf(79, TH), 0);
  assert.equal(bandOf(80, TH), 1);
  assert.equal(bandOf(97.9, TH), 2);
  assert.equal(bandOf(99, TH), 3);
});

test("the mood follows usage: relaxed, worried, sweating", () => {
  assert.equal(moodFor(plan(40, 20), TH), "relaxed");
  assert.equal(moodFor(plan(82, 20), TH), "worried");
  assert.equal(moodFor(plan(91, 20), TH), "sweating");
  assert.equal(moodFor(plan(10, 99), TH), "sweating");
});

test("near a limit: once per threshold, worried then sweating", () => {
  const [a0, a1, a2, a3, a4] = run([plan(70, 20), plan(81, 20), plan(85, 20), plan(91, 20), plan(98.5, 20)]);
  assert.equal(a0.length, 0, "the first reading only takes a baseline");
  assert.deepEqual(a1.map((a) => [a.kind, a.level, a.react, a.urgent]), [["near", 1, "worried", false]]);
  assert.equal(a1[0].say, "Claude's 5-hour limit is at 81%.");
  assert.equal(a2.length, 0, "no repeat inside the same band");
  assert.deepEqual(a3.map((a) => [a.kind, a.level, a.react]), [["near", 2, "sweat"]]);
  assert.deepEqual(a4.map((a) => [a.kind, a.level, a.urgent]), [["near", 3, true]], "98% shows even in quiet hours");
});

test("98% with a job running asks: switch, pause or keep going", () => {
  const job = { id: "s1", kind: "code", ai: "claude", title: "Fix login", state: "run", pct: 40, since: NOW, at: NOW };
  const [, a] = run([plan(91, 20, { jobs: [job] }), plan(98, 20, { jobs: [job] })]);
  assert.equal(a.length, 1);
  assert.equal(a[0].kind, "limit98");
  assert.equal(a[0].say, "Claude's 5-hour limit is at 98% and “Fix login” is running. Switch account, pause the job, or keep going?");
  assert.deepEqual(a[0].actions.map((x) => x.arg), ["switch", "pause", "keep"]);
  assert.deepEqual(a[0].ask, { kind: "limit98", op: "limitpick", arg: "claude-cli" });
  assert.equal(a[0].urgent, true);
});

test("the weekly 95% warning and the 98% handoff offer (once per week)", () => {
  const [, w95, same, hand, again] = run([plan(10, 90), plan(10, 95.5), plan(10, 96), plan(10, 98.2), plan(10, 99)]);
  assert.deepEqual(w95.map((a) => a.kind), ["weekly95"]);
  assert.equal(w95[0].say, "Heads up: Claude's week is at 96%.");
  assert.equal(same.length, 0);
  assert.deepEqual(hand.map((a) => a.kind), ["handoff"]);
  assert.match(hand[0].say, /time for the handoff\. Write HANDOFF_NOW so the other account can carry on\. Want me to open the Usage page\?$/);
  assert.deepEqual(hand[0].ask, { kind: "confirm", op: "handoff", arg: "claude-cli" });
  assert.equal(hand[0].urgent, true);
  assert.equal(again.length, 0, "the handoff offer comes once");
  const [first] = run([plan(10, 98.4)]);
  assert.deepEqual(first.map((a) => a.kind), ["handoff"], "right after start-up too");
});

test("a limit reset cheers", () => {
  const [, reset] = run([plan(92, 30), plan(3, 30, { fiveReset: NOW + 7 * H })]);
  assert.deepEqual(reset.map((a) => [a.kind, a.react]), [["reset", "cheer"]]);
  assert.equal(reset[0].say, "Claude's 5-hour limit reset. Fresh start!");
  const [, quiet] = run([plan(20, 30), plan(2, 30, { fiveReset: NOW + 7 * H })]);
  assert.equal(quiet.length, 0, "a reset of a barely used window isn't worth a cheer");
});

test("jobs: finished, failed (plain words + Retry / Open it), needs you", () => {
  const j = (state, o = {}) => ({ id: "t1", kind: "task", ai: "claude-cli", title: "Translate docs", state, pct: null, since: NOW, at: NOW, ...o });
  const [, done] = run([plan(10, 10, { jobs: [j("run")] }), plan(10, 10, { jobs: [j("done")] })]);
  assert.deepEqual(done.map((a) => [a.kind, a.say, a.react]), [["done", "“Translate docs” finished!", "cheer"]]);
  const [, fail] = run([plan(10, 10, { jobs: [j("run")] }), plan(10, 10, { jobs: [j("fail", { error: "401 unauthorized" })] })]);
  assert.equal(fail[0].kind, "failed");
  assert.equal(fail[0].say, "“Translate docs” failed: it isn't signed in any more. Sign in again on the Accounts page, then retry.");
  assert.deepEqual(fail[0].actions.map((a) => [a.label, a.op, a.arg]), [["Retry", "retry", "task:t1"], ["Open it", "open", "task:t1"]]);
  const [, need] = run([plan(10, 10, { jobs: [] }), plan(10, 10, { jobs: [j("need", { kind: "code", id: "s9" })] })]);
  assert.deepEqual(need.map((a) => [a.kind, a.urgent]), [["needs", true]], "a new session that needs you");
  const [, old] = run([plan(10, 10), plan(10, 10, { jobs: [j("fail", { at: NOW - 3 * H })] })]);
  assert.equal(old.length, 0, "an old failure that just showed up isn't news");
});

test("quiet hours: silent, except 98% and needs you (shown, no sound)", () => {
  const near = { level: 1, urgent: false };
  const urgent = { level: 3, urgent: true };
  assert.deepEqual(deliver(near, true, "chime"), { show: false, speak: false, chime: 0 });
  assert.deepEqual(deliver(urgent, true, "chime"), { show: true, speak: false, chime: 0 });
  assert.deepEqual(deliver(near, false, "chime"), { show: true, speak: true, chime: 1 });
  assert.deepEqual(deliver(urgent, false, "voice"), { show: true, speak: true, chime: 0 }, "voice only: no chime");
});

test("check-ins and the daily recap", () => {
  assert.equal(checkInDue("alerts", 0, 0, 0, NOW), false);
  assert.equal(checkInDue("hourly", NOW - 59 * 60000, 0, 0, NOW), false);
  assert.equal(checkInDue("hourly", NOW - H, 0, 0, NOW), true);
  assert.equal(checkInDue("back", NOW - H, 900, 5, NOW), true, "back after 15 idle minutes");
  assert.equal(checkInDue("back", NOW - H, 120, 5, NOW), false, "a short pause isn't coming back");
  const nine = new Date(2026, 11, 26, 21, 0).getTime();
  assert.equal(recapDue("21:00", "", nine - 60000), false);
  assert.equal(recapDue("21:00", "", nine + 60000), true);
  assert.equal(recapDue("21:00", new Date(nine).toDateString(), nine + 60000), false, "once a day");
  assert.equal(recapDue("soon", "", nine), false);
});
