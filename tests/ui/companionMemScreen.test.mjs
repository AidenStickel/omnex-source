// Memory of you and Lessons on the real Companion page (fake Omnex parts): the cards, the Memory tab's chart, moments
// with delete, Pause learning and Delete all; the Lessons tab's lessons and topics; a guided lesson that rings the
// slider and moves on when you change it; and a wiki lesson from a fake offline wiki with a quiz answered by voice,
// a thumbs-style "yes" and a finger count, scored and scheduled. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

const DAY = 86400000;
const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function seedMemory() {
  const days = {};
  for (let i = 1; i <= 5; i++) {
    const d = new Date(Date.now() - i * DAY);
    days[key(d)] = { wd: d.getDay(), start: 540, end: 1020, breaks: [750], games: 0, focus: {}, active: { 9: 50, 10: 55, 14: 30 }, songs: [] };
  }
  const now = Date.now();
  const moments = [
    { id: "m1", kind: "record", text: "you set a new reaction speed record (245 ms)", at: now - DAY, weight: 4, mentions: 0, lastMention: 0 },
    { id: "m2", kind: "told", text: "you like green tea", at: now - 2 * DAY, weight: 2, memId: "mem7", mentions: 0, lastMention: 0 },
  ];
  localStorage.setItem("omnex.companion.memory", JSON.stringify({ v: 1, routine: { days }, moments, budget: { day: "", count: 0, lastAt: 0 }, offered: [], marks: [], moodDays: [], savedAt: now }));
}

function fake(init = {}) {
  const store = { "companion.on": "1", ...init };
  return {
    store,
    answers: {
      settings_get_all: () => ({ ...store }),
      settings_set: ({ key: k, value }) => void (store[k] = value),
      companion_show: null,
      app_show_main: null,
      memory_delete: null,
      memory_list: [],
      camera_models: [],
      library_shelf: { owned: [] },
    },
  };
}

test("Memory of you: card, routine chart, moments with delete, pause learning, delete all", async () => {
  seedMemory();
  window.confirm = async () => true;
  const f = fake();
  const { CompanionPage } = await load("src/pages/CompanionPage.tsx");
  const s = await render(h(CompanionPage), f.answers);
  await settleUntil(() => /moments remembered/.test(s.text()));
  assert.ok(s.host.querySelector('section[aria-label="Memory of you"]'), "the Memory card");
  assert.ok(s.host.querySelector('section[aria-label="Lessons"]'), "the Lessons card");
  assert.match(s.text(), /2 moments remembered/);
  assert.match(s.host.querySelector(".mem-chart svg").getAttribute("aria-label"), /usually starting around 9 AM/);

  await s.click("Memory");
  await settleUntil(() => /Your routine/.test(s.text()));
  assert.match(s.text(), /You usually sit down around 9 AM/);
  assert.match(s.text(), /You told me you like green tea/);
  assert.match(s.text(), /You set a new reaction speed record/);
  await s.click(s.host.querySelector('button[aria-label="Forget: You told me you like green tea"]'));
  await settle();
  assert.doesNotMatch(s.text(), /green tea/);
  assert.equal(JSON.parse(localStorage.getItem("omnex.companion.memory")).moments.length, 1, "saved");
  assert.equal(s.sent("memory_delete")[0]?.args.id, "mem7", "what you told him leaves Omnex's memory too");
  await s.click("Pause learning");
  assert.equal(f.store["companion.memLearn"], "0");
  assert.ok(s.button("Export"));
  await s.click("Delete all");
  await settle();
  assert.equal(JSON.parse(localStorage.getItem("omnex.companion.memory")).moments.length, 0);
  assert.match(s.text(), /No moments yet/);
  await s.unmount();
});

const ARTICLE = [
  "A volcano is a rupture in the crust of a planet that lets hot lava, volcanic ash and gases escape from a magma chamber below the surface.",
  "On Earth, volcanoes are most often found where tectonic plates are diverging or converging. Most are found underwater.",
  "The Mid-Atlantic Ridge has volcanoes caused by divergent tectonic plates. The Pacific Ring of Fire has volcanoes caused by convergent plates.",
  "Mount Vesuvius erupted in 79 AD and buried the Roman towns of Pompeii and Herculaneum. Krakatoa erupted in 1883 with one of the loudest sounds in history.",
  "Volcanic eruptions can cause lightning, earthquakes and tsunamis. Large eruptions can lower global temperatures for years, as Tambora did in 1815.",
];

test("Lessons: the list, a guided lesson that waits for the slider, a wiki lesson with a scored quiz", async () => {
  localStorage.removeItem("omnex.companion.lessons");
  const f = fake({ "companion.lessonAi": "0", "companion.talk": "2" });
  f.answers.search_everything = { hits: [{ kind: "library", title: "Volcano (Wikipedia)", refId: "wiki.zim#A/Volcano", snippet: "" }] };
  f.answers.library_article = { file: "wiki.zim", path: "A/Volcano", title: "Volcano", archive: "Wikipedia", date: "", paragraphs: ARTICLE };
  const { CompanionPage } = await load("src/pages/CompanionPage.tsx");
  const s = await render(h(CompanionPage), f.answers);
  await settleUntil(() => /guided lessons done/.test(s.text()));
  assert.match(s.text(), /0 of 7 guided lessons done/);

  // A guided lesson: the slider is ringed, the step waits for the setting to change, then Next finishes it.
  const ops = await load("src/lib/companion/lessons/lessonOps.ts");
  const lessonVoice = (op, arg) => React.act(async () => void (await ops.lessonVoice(op, arg)));
  const { live } = await load("src/lib/companion/live.ts");
  await lessonVoice("lessonshow", "make you talk less");
  await settleUntil(() => /step 1 of 2/.test(document.body.textContent));
  assert.equal(live.lesson, "guided");
  assert.match(document.querySelector(".lsn").textContent, /Change how much he talks · step 1 of 2/);
  assert.match(document.querySelector(".lsn").textContent, /Change the ringed setting/);
  await settleUntil(() => document.querySelector(".lsn-ring")?.style.display === "block");
  assert.equal(document.querySelector(".lsn-ring").style.display, "block", "the slider is ringed");
  const slider = s.host.querySelector('input[aria-label="How much it talks"]');
  f.store["companion.talk"] = "0";
  await settleUntil(() => /step 2 of 2/.test(document.body.textContent), 4000);
  assert.match(document.querySelector(".lsn").textContent, /step 2 of 2/, "the setting changed: next step");
  assert.ok(slider);
  await lessonVoice("lessonnext", "");
  await settleUntil(() => !document.querySelector(".lsn"));
  assert.equal(live.lesson, "");
  assert.ok(JSON.parse(localStorage.getItem("omnex.companion.lessons")).guided["talk-level"], "finished lessons are kept");

  // A wiki lesson from the fake wiki, built by rules; steps by "next", then the quiz.
  await lessonVoice("lessonteach", "volcanoes");
  await settleUntil(() => /Volcano · 1 of/.test(document.body.textContent));
  const prog = () => JSON.parse(localStorage.getItem("omnex.companion.lessons"));
  const lesson = prog().topics.volcanoes.lesson;
  assert.equal(lesson.madeBy, "rules");
  for (let i = 0; i < lesson.steps.length; i++) {
    await lessonVoice("lessonnext", "");
    await settle(20);
  }
  const { asking } = await load("src/lib/camera/botKit.ts");
  for (let i = 0; i < lesson.quiz.length; i++) {
    const q = lesson.quiz[i];
    await settleUntil(() => live.quiz === q.kind && new RegExp(`question ${i + 1} of`).test(document.body.textContent));
    assert.equal(await asking(), true, "the camera treats a quiz question as a question (thumbs and fingers answer)");
    // Answer every question right: true / false as a thumbs up / down arrives ("yes" / "no"), choices as a finger count.
    const said = q.kind === "tf" ? (q.a ? "yes" : "no") : String(q.a + 1);
    await lessonVoice("lessonanswer", said);
    await settle(20);
  }
  await settleUntil(() => (prog().topics.volcanoes.history ?? []).length === 1);
  const t = prog().topics.volcanoes;
  assert.equal(t.history[0].right, lesson.quiz.length, "all right");
  assert.equal(t.box, 1);
  assert.ok(t.due > Date.now() + 2 * DAY, "next review in 3 days");
  assert.match(document.body.textContent, /Perfect!/);
  await lessonVoice("lessonstop", "");
  await settle();

  await s.click("Lessons");
  await settleUntil(() => /Show me how/.test(s.text()));
  assert.ok(s.host.querySelector('button[aria-label="Start Tour the Companion page"]'));
  assert.ok(s.host.querySelector('button[aria-label="Quiz me on Volcano"]'));
  assert.match(s.text(), /best \d\/\d · review in 3 days/);
  await s.click(s.host.querySelector('button[aria-label="Remove Volcano"]'));
  await settle();
  assert.match(s.text(), /No topics yet/);
  await s.unmount();
});
