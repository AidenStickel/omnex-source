// Argus JARVIS brain (owner, 2026-12-28): goals with a spoken plan, background jobs that queue when they'd fight,
// the first-try score, and the get-to-know-me interview's kept lines.
// Run: node --test tests/ui/brainJobs.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { isGoal, JobBoard, objects, parsePlan, planHint, planLine, usesOf } from "../../src/lib/argus/brain/jobs.ts";
import { dayOf, noteTurn, scoreLine } from "../../src/lib/argus/brain/firstTry.ts";
import { keepLine, QUESTIONS } from "../../src/lib/argus/brain/interview.ts";

test("goals: big jobs and 'in the background', not single actions", () => {
  for (const t of ["get my game ready to show", "clean up my downloads", "can you organize my desktop", "research the best budget microphones", "back up my projects", "open spotify in the background while I work"]) assert.ok(isGoal(t), t);
  for (const t of ["open spotify", "turn it down", "what time is it", "clean"]) assert.ok(!isGoal(t), t);
  assert.ok(objects("no wait") && objects("hold on") && objects("Don't do that"));
  assert.ok(!objects("sounds good"));
});

test("the plan: parsed from the model, said in one line, given to the job's loop", () => {
  assert.deepEqual(parsePlan('{"steps":["Open the game project.","Run the build","Open the build folder"]}'), ["Open the game project", "Run the build", "Open the build folder"]);
  assert.equal(parsePlan("not json"), null);
  assert.equal(parsePlan('{"steps":[]}'), null);
  assert.equal(planLine(["Open the game project", "Run the build", "Open the build folder"], ", sir"), "Here's the plan, sir: first open the game project, then run the build, and finally open the build folder. Starting in a moment unless you object.");
  assert.equal(planLine(["Tidy the desktop"], ""), "Here's the plan: tidy the desktop. Starting in a moment unless you object.");
  assert.match(planHint(["a", "b"]), /1\. a 2\. b/);
});

test("jobs run side by side; two that need the same thing queue, then start in order", () => {
  const b = new JobBoard();
  assert.deepEqual(usesOf(["play_music", "change_volume", "open_app", null]), ["sound"]);
  const a = b.add("play a focus playlist", ["play music"], ["sound"], 1);
  const c = b.add("tidy my windows", ["snap"], ["windows"], 2);
  const d = b.add("turn the music down later", ["volume"], ["sound"], 3);
  assert.deepEqual(b.startable().map((j) => j.id), [a.id, c.id], "different things: both start; the second sound job waits");
  a.state = "running";
  c.state = "running";
  assert.equal(b.canStart(d), false);
  assert.match(b.status(), /2 jobs running.*1 waiting/);
  a.state = "done";
  assert.deepEqual(b.startable().map((j) => j.id), [d.id]);
  assert.equal(b.cancelAll(), 2);
  assert.equal(b.status(), "No jobs running.");
});

test("first-try score: a correction or the same request again within 30 s counts as a miss", () => {
  const t0 = new Date(2026, 11, 28, 10).getTime();
  let st = { days: {} };
  st = noteTurn(st, "open roveplay", t0);
  st = noteTurn(st, "no, I meant open godot", t0 + 5000);
  st = noteTurn(st, "open godot", t0 + 60_000);
  st = noteTurn(st, "turn it down", t0 + 120_000);
  st = noteTurn(st, "turn it down", t0 + 125_000);
  st = noteTurn(st, "what's new", t0 + 400_000);
  st = noteTurn(st, "what's new", t0 + 500_000);
  assert.deepEqual(st.days[dayOf(t0)], { n: 5, miss: 2 });
  assert.equal(scoreLine(st, t0 + 600_000), "Today 3 of 5 first try (60%). The last 7 days: 60% of 5.");
  assert.equal(scoreLine({ days: {} }, t0), "Nothing asked yet today.");
});

test("the interview keeps each answer as a memory; skip keeps nothing", () => {
  assert.ok(QUESTIONS.length >= 10);
  assert.equal(keepLine(QUESTIONS[2], "Valorant and Minecraft."), "The owner's games: Valorant and Minecraft");
  assert.equal(keepLine(QUESTIONS[2], "skip"), null);
  assert.equal(keepLine(QUESTIONS[2], ""), null);
});
