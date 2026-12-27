// Lessons speak without lag (2026-12-27): lines are made ahead one at a time and in order, a failed line resolves
// null, clearing skips queued lines, and a lesson lists every line it will say. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { PreRender } from "../../src/lib/voice/v3/prerender.ts";
import { lessonLines, introLine, QUIZ_START, RIGHT, START_READY } from "../../src/lib/companion/lessons/prepare.ts";

const tick = () => new Promise((r) => setTimeout(r, 5));

test("lines are made one at a time, in the order they were queued", async () => {
  const pr = new PreRender();
  const log = [];
  let busy = 0;
  const synth = (s) => async () => {
    busy++;
    assert.equal(busy, 1, "never two at once");
    log.push(s);
    await tick();
    busy--;
    return `url:${s}`;
  };
  const a = pr.add("a", synth("a"));
  const b = pr.add("b", synth("b"));
  const c = pr.add("c", synth("c"));
  assert.deepEqual(await Promise.all([a, b, c]), ["url:a", "url:b", "url:c"]);
  assert.deepEqual(log, ["a", "b", "c"]);
});

test("the same line queues once, and get returns its audio", async () => {
  const pr = new PreRender();
  let n = 0;
  const s = async () => (n++, "x");
  pr.add("k", s);
  pr.add("k", s);
  assert.equal(await pr.get("k"), "x");
  assert.equal(n, 1);
  assert.equal(pr.get("missing"), undefined);
});

test("a failed line resolves null and the next still plays", async () => {
  const pr = new PreRender();
  const bad = pr.add("bad", async () => { throw new Error("server down"); });
  const good = pr.add("good", async () => "ok");
  assert.equal(await bad, null);
  assert.equal(await good, "ok");
});

test("clear forgets lines and skips the ones still queued", async () => {
  const pr = new PreRender();
  let made = 0;
  pr.add("1", async () => { await tick(); made++; return "1"; });
  const later = pr.add("2", async () => { made++; return "2"; });
  pr.clear();
  assert.equal(await later, null);
  assert.equal(pr.size, 0);
  await tick();
  assert.ok(made <= 1, "the queued line was skipped");
});

test("it keeps at most max lines", () => {
  const pr = new PreRender(3);
  for (const k of ["a", "b", "c", "d"]) pr.add(k, async () => k);
  assert.equal(pr.size, 3);
  assert.equal(pr.has("a"), false);
});

const L = {
  topic: "volcanoes", title: "Volcano", source: "Wikipedia", madeBy: "rules",
  steps: ["Volcanoes are openings in the crust.", "Magma rises from below."],
  quiz: [{ q: "Lava is cold.", kind: "tf", a: 0 }, { q: "What comes out?", kind: "mc", choices: ["Ice", "Lava", "Sand", "Wood"], a: 1 }],
};

test("a lesson lists every line it says, in speaking order, intro and first step first", () => {
  const lines = lessonLines(L, true);
  assert.equal(lines[0], introLine(L));
  assert.equal(lines[1], L.steps[0]);
  assert.ok(START_READY === 2);
  assert.ok(lines.indexOf(QUIZ_START) > lines.indexOf(L.steps[1]));
  assert.ok(lines.some((s) => s.startsWith("Question 1 of 2. Lava is cold.")));
  assert.ok(lines.includes(RIGHT));
  assert.ok(lines.includes("Not quite. It's number 2, Lava."));
  assert.equal(new Set(lines).size, lines.length, "no line twice");
});

test("a quiz on its own lists only the quiz lines", () => {
  const lines = lessonLines(L, false, false);
  assert.ok(!lines.includes(introLine(L)));
  assert.ok(lines[0].startsWith("Question 1 of 2."));
  assert.ok(lines[0].endsWith("Say true or false."));
});

import { speechChunks } from "../../src/lib/voice/v3/prerender.ts";
import { lessonExcerpt, proseParagraphs } from "../../src/lib/companion/lessons/prepare.ts";

test("short sentences go to the voice server together, long ones alone", () => {
  assert.deepEqual(speechChunks("Question 1 of 2. Which one? 1: 1985. 2: 1992. Say the number."), ["Question 1 of 2. Which one? 1: 1985. 2: 1992. Say the number."]);
  const long = "A".repeat(150) + ".";
  assert.deepEqual(speechChunks(`${long} Short one. ${long}`), [`${long} Short one.`, long], "joined only while it fits 180");
  const big = "B".repeat(200) + ".";
  assert.deepEqual(speechChunks(`${big} ${big}`), [big, big], "a long sentence goes alone");
  assert.deepEqual(speechChunks(""), []);
});

test("photo captions and scraps are dropped from articles; prose stays", () => {
  const ps = ["Augustine Volcano during its eruptive phase on January 24, 2006", "A volcano is a rupture in the crust of a planet that lets lava escape.", "See also", "On Earth, volcanoes are found where tectonic plates diverge or converge."];
  assert.deepEqual(proseParagraphs(ps), [ps[1], ps[3]]);
  assert.deepEqual(proseParagraphs(["Only a caption"]), ["Only a caption"]);
});

test("the home AI gets whole paragraphs, at most 2500 characters", () => {
  const p = "x".repeat(1000) + ".";
  const ex = lessonExcerpt([p, p, p, p]);
  assert.equal(ex.split("\n").length, 2);
  assert.ok(ex.length <= 2500);
  assert.equal(lessonExcerpt(["y".repeat(4000)]).length, 2500);
});

import { askLine } from "../../src/lib/companion/lessons/quiz.ts";

test("a choice that already ends in a period isn't read with two", () => {
  const line = askLine({ q: "Which?", kind: "mc", choices: ["A chain of islands.", "Ice"], a: 0 }, 0, 1, false);
  assert.ok(line.includes("1: A chain of islands. 2: Ice."), line);
  assert.ok(!line.includes(".."));
});
