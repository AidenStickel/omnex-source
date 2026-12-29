// Lessons (owner's 10th answer): guided lessons are valid data and move step by step on the right signals; wiki
// lessons come from the home AI's JSON or by rules; quiz answers by voice, thumbs and finger count are scored; and
// spaced review schedules the next quiz. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { backG, findGuided, needsHint, signalG, startG, validateGuided, HINT_MS } from "../../src/lib/companion/lessons/guided.ts";
import {
  answerOf, askLine, bestOf, buildLesson, dueIn, dueTopics, dueWord, isRight, learned, parseLessonJson, parseProgress, schedule, scoreLine, seeded, sentences, topicKey, INTERVAL_DAYS,
} from "../../src/lib/companion/lessons/quiz.ts";

const GUIDED = JSON.parse(readFileSync(new URL("../../src/lib/companion/lessons/guided.json", import.meta.url), "utf8"));
const DAY = 86400000;

test("the shipped guided lessons are valid and cover the six asked for (and a stretch)", () => {
  assert.deepEqual(validateGuided(GUIDED), []);
  const titles = GUIDED.map((g) => g.title);
  for (const t of ["Tour the Companion page", "Set up the camera and calibrate", "Use hand gestures for music", "Teach a new gesture", "Play a camera game", "Change how much he talks"]) assert.ok(titles.includes(t), t);
  assert.ok(GUIDED.some((g) => g.steps.some((s) => s.wait?.kind === "cam" && s.wait.ids.includes("pose:armsUp"))), "a stretch the camera checks");
  assert.ok(GUIDED.some((g) => g.steps.some((s) => s.wait?.kind === "cam" && s.wait.ids.includes("gesture:thumbsUp"))), "a thumbs up the camera checks");
  assert.ok(validateGuided([{ id: "x", title: "X", steps: [{ say: "hi", wait: { kind: "click" } }] }]).some((e) => /needs a target/.test(e)));
  assert.ok(validateGuided([{ id: "x", title: "X", steps: [{ say: "", wait: { kind: "warp" } }] }]).length >= 2);
  assert.ok(validateGuided("nope").length === 1);
});

test("step progression: each wait moves on only with its signal; next always moves on; back and hints", () => {
  const lesson = {
    id: "t", title: "T", about: "", words: [], steps: [
      { say: "one" },
      { say: "click it", target: "#b", wait: { kind: "click" } },
      { say: "see it", wait: { kind: "see", target: "#v" } },
      { say: "set it", wait: { kind: "setting", key: "companion.talk" }, hint: "move the slider" },
      { say: "thumbs", wait: { kind: "cam", ids: ["gesture:thumbsUp"] } },
      { say: "play", wait: { kind: "signal", name: "game:start" } },
      { say: "wait", wait: { kind: "time", ms: 3000 } },
    ],
  };
  let st = startG(lesson, 0);
  const step = (sig, now = 0) => (st = signalG(st, sig, now).st);
  step({ kind: "tick" });
  assert.equal(st.at, 0, "a next step waits for next");
  step({ kind: "next" });
  assert.equal(st.at, 1);
  step({ kind: "click", inTarget: false });
  assert.equal(st.at, 1, "a click elsewhere doesn't count");
  step({ kind: "click", inTarget: true });
  assert.equal(st.at, 2);
  step({ kind: "cam", id: "gesture:thumbsUp" });
  assert.equal(st.at, 2, "the wrong signal doesn't count");
  step({ kind: "see" });
  assert.equal(st.at, 3);
  st = { ...st, before: "2" };
  step({ kind: "setting", key: "companion.talk", value: "2" });
  assert.equal(st.at, 3, "the same value isn't a change");
  assert.equal(needsHint(st, st.stepAt + HINT_MS + 1, false), true, "stuck: the hint");
  assert.equal(needsHint(st, st.stepAt + HINT_MS + 1, true), false, "once");
  step({ kind: "setting", key: "companion.talk", value: "0" }, 100);
  assert.equal(st.at, 4);
  step({ kind: "cam", id: "gesture:thumbsDown" });
  assert.equal(st.at, 4);
  step({ kind: "cam", id: "gesture:thumbsUp" }, 200);
  assert.equal(st.at, 5);
  step({ kind: "signal", name: "game:end" });
  assert.equal(st.at, 5);
  step({ kind: "signal", name: "game:start" }, 1000);
  assert.equal(st.at, 6);
  step({ kind: "tick" }, 2000);
  assert.equal(st.at, 6, "time not up");
  st = backG(st, 2000);
  assert.equal(st.at, 5, "back one step");
  step({ kind: "next" }, 2000);
  step({ kind: "tick" }, 5100);
  assert.equal(st.done, true, "the last step's time ran out: done");
  assert.equal(signalG(st, { kind: "next" }, 6000).moved, false, "nothing after done");
});

test("show me how to …: the best fitting lesson", () => {
  assert.equal(findGuided(GUIDED, "calibrate the camera")?.id, "camera-setup");
  assert.equal(findGuided(GUIDED, "use hand gestures for music")?.id, "gestures-music");
  assert.equal(findGuided(GUIDED, "teach you a new gesture")?.id, "teach-gesture");
  assert.equal(findGuided(GUIDED, "make you talk less")?.id, "talk-level");
  assert.equal(findGuided(GUIDED, "play a camera game")?.id, "camera-game");
  assert.equal(findGuided(GUIDED, "bake bread"), null);
});

const ARTICLE = [
  "Volcanoes",
  "A volcano is a rupture in the crust of a planet that lets hot lava, volcanic ash and gases escape from a magma chamber below the surface.",
  "On Earth, volcanoes are most often found where tectonic plates are diverging or converging. Most are found underwater.",
  "The Mid-Atlantic Ridge has volcanoes caused by divergent tectonic plates. The Pacific Ring of Fire has volcanoes caused by convergent plates.",
  "Mount Vesuvius erupted in 79 AD and buried the Roman towns of Pompeii and Herculaneum. Krakatoa erupted in 1883 with one of the loudest sounds in history.",
  "Volcanic eruptions can cause lightning, earthquakes and tsunamis. Large eruptions can lower global temperatures for years, as Tambora did in 1815.",
];
const base = { topic: "volcanoes", title: "Volcano", source: "Wikipedia" };

test("wiki lessons: the home AI's JSON is checked; without it the rules build steps and a quiz", () => {
  const ai = JSON.stringify({ steps: ["A volcano lets lava escape.", "Most are on plate edges.", "Eruptions can change the climate."], quiz: [{ q: "Most volcanoes are underwater.", kind: "tf", a: true }, { q: "Where is the Ring of Fire?", kind: "mc", choices: ["Pacific", "Atlantic", "Indian", "Arctic"], a: 0 }, { q: "Vesuvius buried Pompeii.", kind: "tf", a: "true" }, { q: "bad", kind: "mc", choices: ["x"], a: 3 }] });
  const l = parseLessonJson(`<think>hmm</think>Here you go: ${ai}`, base);
  assert.equal(l.madeBy, "ai");
  assert.equal(l.steps.length, 3);
  assert.equal(l.quiz.length, 3, "the broken question is dropped");
  assert.equal(l.quiz[2].a, 1);
  assert.equal(parseLessonJson('{"steps":["one only here"],"quiz":[]}', base), null, "too little: rules instead");
  assert.equal(parseLessonJson("no json", base), null);
  const r = buildLesson(base, ARTICLE);
  assert.equal(r.madeBy, "rules");
  assert.ok(r.steps.length >= 3 && r.steps.length <= 5);
  assert.ok(r.quiz.length >= 3 && r.quiz.length <= 5);
  for (const q of r.quiz) {
    if (q.kind === "mc") assert.ok(q.choices.length === 4 && q.a >= 0 && q.a < 4 && q.q.includes("____"));
    else assert.ok(q.a === 0 || q.a === 1);
  }
  assert.deepEqual(buildLesson(base, ARTICLE), r, "the same article always makes the same lesson");
  assert.equal(buildLesson(base, ["Too short."]), null);
  assert.ok(sentences(ARTICLE).every((s) => s.length >= 30));
  assert.notEqual(seeded("a")(), seeded("b")());
});

test("quiz answers by voice, thumbs and finger count, and scoring", () => {
  const tf = { q: "Most volcanoes are underwater.", kind: "tf", a: 1 };
  const mc = { q: "Where is the Ring of Fire?", kind: "mc", choices: ["Pacific", "Atlantic", "Indian", "Arctic"], a: 0 };
  // Voice
  assert.equal(answerOf("true", tf), 1);
  assert.equal(answerOf("I think it's false", tf), 0);
  assert.equal(answerOf("nope", tf), 0);
  assert.equal(answerOf("pacific", mc), 0);
  assert.equal(answerOf("the second one", mc), 1);
  assert.equal(answerOf("the second 1", mc), 1, "voice control turns number words into digits");
  assert.equal(answerOf("number three", mc), 2);
  assert.equal(answerOf("D", mc), 3);
  assert.equal(answerOf("option one", mc), 0);
  assert.equal(answerOf("banana", mc), null);
  assert.equal(answerOf("five", mc), null, "only 1-4");
  assert.equal(answerOf("maybe", tf), null);
  // Thumbs arrive as yes / no, finger counts as digits (the gesture manager's context rules).
  assert.equal(answerOf("yes", tf), 1);
  assert.equal(answerOf("no", tf), 0);
  assert.equal(answerOf("3", mc), 2);
  assert.equal(answerOf("1", mc), 0);
  assert.equal(isRight(tf, 1), true);
  assert.equal(isRight(mc, 2), false);
  assert.equal(isRight(mc, null), false);
  assert.match(askLine(tf, 0, 3, true), /Question 1 of 3\. Most volcanoes are underwater\. True or false\? .*thumbs up for true/);
  assert.match(askLine(mc, 1, 3, true), /1: Pacific\. 2: Atlantic\..*fingers/);
  assert.doesNotMatch(askLine(mc, 1, 3, false), /fingers/, "voice only");
  assert.match(scoreLine(3, 3), /Perfect/);
  assert.match(scoreLine(1, 3), /again soon/);
});

test("progress and spaced review: learned, scheduled by score, due list, explicit days", () => {
  const now = Date.parse("2026-12-21T10:00:00");
  const lesson = buildLesson(base, ARTICLE);
  let p = learned({ topics: {}, guided: {} }, lesson, now);
  const k = topicKey("Volcanoes");
  assert.equal(k, "volcanoes");
  assert.equal(p.topics[k].due, now + DAY, "first review tomorrow");
  let t = schedule(p.topics[k], 3, 3, now);
  assert.equal(t.box, 1);
  assert.equal(t.due, now + INTERVAL_DAYS[1] * DAY, "a perfect quiz: again in 3 days");
  t = schedule(t, 2, 3, now);
  assert.equal(t.box, 1, "67% stays in its box");
  t = schedule(t, 0, 3, now);
  assert.equal(t.box, 0, "under half: back to tomorrow");
  for (let i = 0; i < 9; i++) t = schedule(t, 5, 5, now);
  assert.equal(t.box, 5, "tops out at 60 days");
  assert.equal(bestOf(t), "5/5");
  p = { ...p, topics: { [k]: dueIn(t, 3, now) } };
  assert.equal(dueWord(p.topics[k].due, now), "in 3 days");
  assert.deepEqual(dueTopics(p, now), []);
  assert.equal(dueTopics(p, now + 3 * DAY)[0].topic, "volcanoes");
  const back = parseProgress(JSON.stringify(p));
  assert.equal(back.topics[k].lesson.quiz.length, lesson.quiz.length);
  assert.deepEqual(parseProgress("{{"), { topics: {}, guided: {} });
});
