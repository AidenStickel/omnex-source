// Companion Part 1d: multi-step jobs show the plan, then go unless changed within a few seconds (risky steps still
// ask when they run). Which typed messages are Omnex commands (voice control's rules, no AI tokens), and the Code
// project and job status for coding requests.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { PLAN_SECS, PlanGate, planLine } from "../../src/lib/companion/chat/plan.ts";
import { agentSteps, codeJobStatus, pickEnv, planSteps } from "../../src/lib/companion/chat/agentSteps.ts";

/** Fake clock and timers: nothing waits for real time. */
function fakeTimers() {
  let now = 1000;
  const q = [];
  return {
    t: { set: (f, ms) => (q.push({ f, at: now + ms, on: true }), q.length - 1), clear: (i) => q[i] && (q[i].on = false), now: () => now },
    advance(ms) {
      now += ms;
      for (const x of q) if (x.on && x.at <= now) (x.on = false), x.f();
    },
  };
}

const steps = [{ text: "Open Chrome", risky: false }, { text: "Search for cats", risky: false }, { text: "Delete the note", risky: true }];

test("the plan goes by itself after the wait, once", () => {
  const ft = fakeTimers();
  let ran = 0;
  const g = new PlanGate(steps, PLAN_SECS, () => ran++, ft.t);
  assert.equal(PLAN_SECS, 4);
  assert.equal(g.state, "waiting");
  assert.equal(g.left(), 4);
  ft.advance(1500);
  assert.equal(g.left(), 3);
  assert.equal(ran, 0);
  ft.advance(2500);
  assert.equal(ran, 1);
  assert.equal(g.state, "going");
  assert.equal(g.left(), 0);
  g.goNow();
  ft.advance(10_000);
  assert.equal(ran, 1, "never runs twice");
  assert.ok(g.risky);
});

test("Change stops the countdown; Go now still runs it; Cancel never does", () => {
  const ft = fakeTimers();
  let ran = 0;
  const g = new PlanGate(steps, 4, () => ran++, ft.t);
  ft.advance(1000);
  g.change();
  assert.equal(g.state, "changed");
  ft.advance(10_000);
  assert.equal(ran, 0, "changed within the wait: nothing runs");
  g.goNow();
  assert.equal(ran, 1);

  const c = new PlanGate(steps, 4, () => ran++, ft.t);
  c.cancel();
  ft.advance(10_000);
  c.goNow();
  assert.equal(ran, 1, "cancelled: nothing runs");
  assert.equal(c.state, "cancelled");
});

test("a zero wait runs at once (on the next tick of the timer)", () => {
  const ft = fakeTimers();
  let ran = 0;
  new PlanGate(steps.slice(0, 2), 0, () => ran++, ft.t);
  ft.advance(0);
  assert.equal(ran, 1);
});

test("real timers: goes after the wait", async () => {
  let ran = 0;
  const g = new PlanGate(steps, 0.05, () => ran++);
  assert.equal(ran, 0);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(ran, 1);
  assert.equal(g.state, "going");
});

test("plan line", () => {
  assert.equal(planLine(steps), "Plan: Open Chrome → Search for cats → Delete the note (asks first)");
});

test("typed commands are found by voice control's rules; questions and chat steps go to the AI", () => {
  const one = agentSteps("open notepad");
  assert.equal(one?.length, 1);
  assert.equal(one[0].action, "open_app");
  const two = agentSteps("open notepad and then open calculator");
  assert.equal(two?.length, 2);
  assert.equal(planSteps(two).length, 2);
  assert.equal(agentSteps("what is the capital of france"), null);
  assert.equal(agentSteps("open notepad and then explain quantum physics to me"), null, "every part must be a command");
  assert.equal(agentSteps("new chat"), null, "chat steps never count");
  assert.equal(agentSteps(""), null);
  assert.equal(agentSteps("open notepad\nand more"), null);
  const shut = agentSteps("shut down the computer");
  if (shut) assert.ok(planSteps(shut)[0].risky, "power steps ask first");
});

test("Code project and job status", () => {
  const envs = [{ id: "a", name: "Omnex", lastUsed: 5 }, { id: "b", name: "RovePlay", lastUsed: 9 }];
  assert.equal(pickEnv(envs, "omnex").id, "a");
  assert.equal(pickEnv(envs, "rove").id, "b");
  assert.equal(pickEnv(envs, null).id, "b", "else the one used last");
  assert.equal(pickEnv([], "x"), null);
  assert.equal(codeJobStatus("finished"), "done");
  assert.equal(codeJobStatus("failed"), "failed");
  assert.equal(codeJobStatus("limited"), "failed");
  assert.equal(codeJobStatus("waiting"), "needs");
  assert.equal(codeJobStatus("running"), null);
});
