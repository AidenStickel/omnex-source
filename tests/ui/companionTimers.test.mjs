// Companion timers (Part 1b): the countdown sign, "remind me at 5 pm", and the focus timer (pomodoro 25/5).
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { BREAK_MS, WORK_MS, pomoLine, secondsUntil, signText, startPomo, tickPomo } from "../../src/lib/companion/ctimers.ts";

test("the sign reads like a clock", () => {
  assert.equal(signText(299000), "4:59");
  assert.equal(signText(299001), "5:00", "rounds up so it never shows 0:00 too early");
  assert.equal(signText(3723000), "1:02:03");
  assert.equal(signText(-5), "0:00");
});

test("remind me at a time", () => {
  const now = new Date(2026, 11, 26, 14, 0, 0); // 2 pm
  assert.equal(secondsUntil("5 pm", now), 3 * 3600);
  assert.equal(secondsUntil("5 30 pm", now), 3.5 * 3600);
  assert.equal(secondsUntil("17:45", now), 3.75 * 3600);
  assert.equal(secondsUntil("9 am", now), 19 * 3600, "passed today → tomorrow");
  assert.equal(secondsUntil("3", now), 3600, "no am/pm: the next 3 o'clock");
  assert.equal(secondsUntil("1", now), 11 * 3600, "1 pm has passed, so 1 am");
  assert.equal(secondsUntil("noon", now), 22 * 3600);
  assert.equal(secondsUntil("5 o'clock", now), 3 * 3600);
  assert.equal(secondsUntil("13 pm", now), null);
  assert.equal(secondsUntil("banana", now), null);
});

test("pomodoro: 25 minutes of work, 5 of break, round after round", () => {
  const t0 = 1_000_000;
  let p = startPomo(t0);
  assert.deepEqual(p, { phase: "work", endsAt: t0 + WORK_MS, round: 1 });
  assert.equal(tickPomo(p, t0 + 1000).changed, null);
  let r = tickPomo(p, t0 + WORK_MS);
  assert.equal(r.changed, "break");
  assert.equal(r.pomo.endsAt, t0 + WORK_MS + BREAK_MS);
  r = tickPomo(r.pomo, t0 + WORK_MS + BREAK_MS + 10);
  assert.equal(r.changed, "work");
  assert.equal(r.pomo.round, 2);
  // Asleep for an hour: skips ahead without a burst.
  r = tickPomo(startPomo(t0), t0 + 3600000);
  assert.ok(r.pomo.endsAt > t0 + 3600000);
  assert.equal(r.pomo.round, 3, "25 work, 5 break, 25 work, 5 break: round 3 at the hour");
  assert.match(pomoLine("break", 1), /Break time! Round 1 done/);
  assert.match(pomoLine("work", 2), /round 2/);
});
