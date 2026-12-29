// Voice control 3: the time rules (never stuck, 1 s "Still thinking…", give up at the hard limit, newer speech
// wins) and the stricter wake phrase. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeClock, GIVE_UP_MS, Generations, SLOW_MS, Watchdog, withBudget } from "../../src/lib/voice/v3/flow.ts";
import { strictWake, wakeAllowed, wakeRules } from "../../src/lib/voice/v3/wake.ts";

test("the home AI: “Still thinking…” after 1 s, a fallback at the hard limit, never a hang", async () => {
  const clock = new FakeClock();
  let slow = 0;
  const never = new Promise(() => {});
  const p = withBudget(never, { clock, onSlow: () => slow++ });
  await clock.tick(SLOW_MS - 1);
  assert.equal(slow, 0);
  await clock.tick(1);
  assert.equal(slow, 1, "still thinking at 1 s");
  await clock.tick(GIVE_UP_MS - SLOW_MS);
  assert.deepEqual(await p, { status: "timeout" });
});

test("a quick answer comes back before the 1 s mark; errors come back as errors", async () => {
  const clock = new FakeClock();
  let slow = 0;
  const r = await withBudget(Promise.resolve("plan"), { clock, onSlow: () => slow++ });
  assert.deepEqual(r, { status: "done", value: "plan" });
  await clock.tick(GIVE_UP_MS * 2);
  assert.equal(slow, 0);
  const e = await withBudget(Promise.reject(new Error("down")), { clock });
  assert.equal(e.status, "error");
});

test("newer speech supersedes a pending understanding", async () => {
  const clock = new FakeClock();
  const g = new Generations();
  const first = g.begin();
  let finish;
  const work = new Promise((r) => (finish = r));
  const p = withBudget(work, { clock, alive: () => g.current(first) });
  const second = g.begin();
  finish("old plan");
  assert.deepEqual(await p, { status: "superseded" });
  assert.equal(g.current(second), true);
  g.cancel();
  assert.equal(g.current(second), false, "stop cancels what's pending");
});

test("the watchdog returns a stuck busy state to listening, and leaves a finished one alone", async () => {
  const clock = new FakeClock();
  const w = new Watchdog(clock, 15000);
  let rescued = 0;
  let busy = true;
  w.arm(() => busy, () => rescued++);
  await clock.tick(14999);
  assert.equal(rescued, 0);
  await clock.tick(1);
  assert.equal(rescued, 1);
  w.arm(() => busy, () => rescued++);
  busy = false;
  await clock.tick(20000);
  assert.equal(rescued, 1);
  w.arm(() => true, () => rescued++);
  w.disarm();
  await clock.tick(20000);
  assert.equal(rescued, 1);
});

test("wake phrase: stricter by default, tunable, never while Omnex speaks, never its own voice or a video", () => {
  assert.ok(wakeRules(1).minScore > wakeRules(4).minScore && wakeRules(4).minScore > wakeRules(10).minScore);
  assert.equal(strictWake("Hey Omnex, open notes", "Hey Omnex").matched, true);
  assert.equal(strictWake("Hey Omnex, open notes", "Hey Omnex").rest, "open notes");
  assert.equal(strictWake("hey omnix", "Hey Omnex", 4).matched, true, "a close spelling at the default");
  // Inside a long sentence from a video.
  assert.equal(strictWake("and then he said to the crowd hey omnex is the best thing ever made in the world of software", "Hey Omnex").matched, false);
  assert.equal(strictWake("so yeah hey omnex open notes", "Hey Omnex", 1).matched, false, "strictest: must open the sentence");
  assert.equal(strictWake("so hey omnex open notes", "Hey Omnex", 9).matched, true, "easy: a word before is fine");
  // Omnex's own reply coming back through the speakers.
  assert.equal(strictWake("Hey Omnex is listening", "Hey Omnex", 4, "Hey Omnex is listening now").matched, false);
  assert.equal(wakeAllowed(true, 0, 10), false);
  assert.equal(wakeAllowed(false, 100, 50), false);
  assert.equal(wakeAllowed(false, 100, 150), true);
});
