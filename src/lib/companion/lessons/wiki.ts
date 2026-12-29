// Wiki lessons with quizzes, the runner (main window): "teach me about volcanoes" finds the article in your
// offline wikis (the Library's .zim archives, through Omnex's search), the home AI on this PC turns it into 3–5
// steps and 3–5 questions (or the rules do, quiz.ts), he teaches the steps one by one, then asks the questions out
// loud. Answer by voice, thumbs up / down (true / false) or a finger count (choice 1–4). The score sets the next
// review ("quiz me again on volcanoes in 3 days"). "Next", "repeat", "back" and "stop the lesson" work throughout.
import { invoke } from "@tauri-apps/api/core";
import { askHome } from "../../voice/homeAi";
import { loadCompanion, refreshFollow, tell } from "../cmdKit";
import { live } from "../live";
import { memNote } from "../memBus";
import { lessonCard, lessonPrepare, lessonSay, lessonUnprepare, listenOn, type Btn, type LessonCard } from "./card";
import { introLine, LESSON_AI_MS, lessonExcerpt, lessonLines, proseParagraphs, QUIZ_START, RIGHT, START_READY, START_WAIT_MS, wrongLine } from "./prepare";
import { readProgress, topicFor, writeProgress } from "./progress";
import { answerOf, askLine, buildLesson, dueTopics, dueWord, isRight, learned, LESSON_SYSTEM, parseLessonJson, rightLine, schedule, scoreLine, topicKey, type QuizQ, type WikiLesson } from "./quiz";

type Ev = { kind: "next" | "back" | "repeat" | "stop" | "timeout" } | { kind: "answer"; said: string };

let running = 0;
let card: LessonCard | null = null;
let captions = true;
let gestures = true;
let pending: ((e: Ev) => void) | null = null;

const fire = (e: Ev) => {
  const p = pending;
  pending = null;
  p?.(e);
};
const waitEv = (ms: number, my: number) =>
  new Promise<Ev>((done) => {
    const t = window.setTimeout(() => fire({ kind: "timeout" }), ms);
    pending = (e) => (window.clearTimeout(t), done(my === running ? e : { kind: "stop" }));
  });

export const wikiOn = () => running > 0 && !!card;

async function begin(): Promise<number> {
  const { stopGuided } = await import("./run");
  await stopGuided(true);
  await stopWiki(true);
  const s = await loadCompanion();
  captions = s.bubbleCaptions;
  gestures = s.lessonAnswers === "all";
  card = lessonCard("Lesson", (b: Btn) => fire({ kind: b === "stop" ? "stop" : b }));
  tell("wave");
  return ++running;
}

/** Finds the article: the Library hit whose title fits the topic best. */
async function findArticle(topic: string): Promise<{ file: string; path: string; title: string; archive: string; paragraphs: string[] } | null> {
  const r = await invoke<{ hits: { kind: string; title: string; refId?: string; ref_id?: string }[] }>("search_everything", { query: topic, kinds: ["library"], limit: 6 }).catch(() => null);
  const hits = (r?.hits ?? []).filter((h) => h.kind === "library" && (h.refId ?? h.ref_id ?? "").includes("#"));
  if (!hits.length) return null;
  const k = topicKey(topic).replace(/s$/, "");
  const best = hits.find((h) => topicKey(h.title).startsWith(k)) ?? hits[0];
  const ref = best.refId ?? best.ref_id ?? "";
  const cut = ref.indexOf("#");
  const a = await invoke<{ file: string; path: string; title: string; archive: string; paragraphs: string[] }>("library_article", { file: ref.slice(0, cut), path: ref.slice(cut + 1) }).catch(() => null);
  return a?.paragraphs?.length ? a : null;
}

/** Makes the lesson: the home AI first (with the setting on, and when it runs), else the rules. */
async function makeLesson(topic: string, a: NonNullable<Awaited<ReturnType<typeof findArticle>>>, ai: boolean): Promise<WikiLesson | null> {
  const base = { topic, title: a.title, source: a.archive, file: a.file, path: a.path };
  const prose = proseParagraphs(a.paragraphs);
  if (ai) {
    const out = await Promise.race([askHome(LESSON_SYSTEM, `Article: ${a.title}\n\n${lessonExcerpt(prose)}`), new Promise<null>((r) => window.setTimeout(() => r(null), LESSON_AI_MS))]).catch(() => null);
    const l = parseLessonJson(out, base);
    if (l) return l;
  }
  return buildLesson(base, prose);
}

/** "Teach me about …": the lesson, then its quiz. Returns what to say when it can't start. */
export async function teach(topic: string): Promise<string> {
  const t = topic.trim().replace(/[?.!]+$/, "");
  if (!t) return "What should I teach you about? Say “teach me about” and a topic.";
  // The setup (finding, writing, voice made ahead) takes up to a minute: it runs on its own so the voice command
  // answers at once (live 2026-12-27: waiting for it tripped voice control's watchdog and stopped him).
  void teachRun(t).catch(() => {});
  return "";
}

/** Ends a lesson that couldn't start and says why. */
async function cantStart(msg: string) {
  await stopWiki(true);
  await lessonSay(msg, captions);
}

async function teachRun(t: string): Promise<void> {
  const s = await loadCompanion();
  const my = await begin();
  live.lesson = "wiki";
  await refreshFollow(s);
  card?.set({ head: `Lesson: ${t}`, text: "Looking in your offline wikis…", buttons: ["stop"] });
  await lessonSay(`Let me look up ${t} in your offline wikis.`, captions);
  const a = await findArticle(t);
  if (my !== running) return;
  if (!a) return cantStart(`I couldn't find ${t} in your offline wikis. Add wikis on the Library page, then ask me again.`);
  card?.set({ head: `Lesson: ${a.title}`, text: s.lessonAi ? "Writing a short lesson with the home AI…" : "Making a short lesson…", buttons: ["stop"] });
  const lesson = await makeLesson(t, a, s.lessonAi);
  if (my !== running) return;
  if (!lesson) return cantStart(`The article on ${a.title} is too short for a lesson.`);
  writeProgress(learned(readProgress(), lesson, Date.now()));
  // Every line is made ahead, one at a time, so he speaks whole sentences at a normal pace (no streaming lag).
  card?.set({ head: `Lesson: ${lesson.title}`, text: "Getting my voice ready…", buttons: ["stop"] });
  await lessonPrepare(lessonLines(lesson, gestures), START_READY, START_WAIT_MS);
  if (my !== running) return;
  void runLesson(lesson, my);
}

async function runLesson(l: WikiLesson, my: number) {
  let i = 0;
  await lessonSay(introLine(l), captions);
  while (i < l.steps.length && my === running) {
    card?.set({ head: `${l.title} · ${i + 1} of ${l.steps.length}`, text: l.steps[i], wait: "Say “next”, “repeat” or “back”.", buttons: ["stop", "back", "repeat", "next"] });
    await lessonSay(l.steps[i], captions);
    void listenOn("Say next when you're ready");
    const e = await waitEv(9000, my);
    if (e.kind === "stop") return void stopWiki();
    if (e.kind === "back") i = Math.max(0, i - 1);
    else if (e.kind !== "repeat") i++;
  }
  if (my !== running) return;
  await lessonSay(QUIZ_START, captions);
  await runQuiz(l, my);
}

/** "Quiz me [on …]": a topic you learned (the most overdue when none is named). Returns what to say when it can't. */
export async function quiz(words: string): Promise<string> {
  const p = readProgress();
  const k = words.trim() ? topicFor(p, words) : dueTopics(p, Date.now())[0] ? topicKey(dueTopics(p, Date.now())[0].topic) : Object.values(p.topics).sort((a, b) => b.learnedAt - a.learnedAt)[0] ? topicKey(Object.values(p.topics).sort((a, b) => b.learnedAt - a.learnedAt)[0].topic) : null;
  const t = k ? p.topics[k] : null;
  if (!t) return words.trim() ? `We haven't had a lesson on ${words} yet. Say “teach me about ${words}”.` : "We haven't had a lesson yet. Say “teach me about” and a topic.";
  void quizRun(t.title, t.lesson).catch(() => {});
  return "";
}

async function quizRun(title: string, lesson: WikiLesson): Promise<void> {
  const s = await loadCompanion();
  const my = await begin();
  live.lesson = "quiz";
  await refreshFollow(s);
  const prep = lessonPrepare(lessonLines(lesson, gestures, false), 1, START_WAIT_MS);
  await lessonSay(`Quiz time: ${title}.`, captions);
  await prep;
  if (my !== running) return;
  void runQuiz(lesson, my);
}

async function runQuiz(l: WikiLesson, my: number) {
  live.lesson = "quiz";
  let right = 0;
  const qs = l.quiz;
  for (let i = 0; i < qs.length && my === running; i++) {
    const q = qs[i];
    const r = await askOne(q, i, qs.length, l.title, my);
    if (r === "stop") return void stopWiki();
    if (r) right++;
  }
  live.quiz = "";
  live.quizGest = false;
  if (my !== running) return;
  const p = readProgress();
  const k = topicKey(l.topic);
  const t = p.topics[k] ? schedule(p.topics[k], right, qs.length, Date.now()) : null;
  if (t) writeProgress({ ...p, topics: { ...p.topics, [k]: t } });
  memNote({ kind: "lesson", topic: k, title: l.title, score: right, of: qs.length, at: Date.now() });
  tell("play", right / qs.length >= 0.8 ? "excited" : "happy");
  const next = t ? ` I'll quiz you again on ${l.title} ${dueWord(t.due, Date.now())}.` : "";
  card?.set({ head: `${l.title} · quiz done`, text: `${scoreLine(right, qs.length)}${next}`, buttons: ["stop"] });
  await lessonSay(`${scoreLine(right, qs.length)}${next}`, captions);
  window.setTimeout(() => my === running && void stopWiki(true), 6000);
}

/** One question: asks, waits for an answer (two tries, 40 seconds each), says if it was right. */
async function askOne(q: QuizQ, i: number, of: number, title: string, my: number): Promise<boolean | "stop"> {
  live.quiz = q.kind;
  live.quizGest = gestures;
  const line = askLine(q, i, of, gestures);
  const show = (wait: string) => card?.set({ head: `${title} · question ${i + 1} of ${of}`, text: q.q, choices: q.kind === "mc" ? q.choices : undefined, wait, buttons: ["stop", "repeat"] });
  show(q.kind === "tf" ? (gestures ? "True or false: say it, or thumbs up / down." : "Say true or false.") : gestures ? "Say the number or hold up that many fingers." : "Say the number.");
  await lessonSay(line, captions);
  for (let tries = 0; tries < 3 && my === running; ) {
    void listenOn(q.kind === "tf" ? "True or false?" : "Which one?");
    const e = await waitEv(40000, my);
    if (e.kind === "stop") return "stop";
    if (e.kind === "repeat") {
      await lessonSay(line, captions);
      continue;
    }
    if (e.kind === "next" || e.kind === "timeout") {
      live.quiz = "";
      await lessonSay(`Let's skip that one. ${rightLine(q)}`, captions);
      return false;
    }
    if (e.kind !== "answer") continue;
    const a = answerOf(e.said, q);
    if (a === null) {
      tries++;
      await lessonSay(q.kind === "tf" ? "Say true or false." : `Say a number from 1 to ${q.choices?.length ?? 4}.`, captions);
      continue;
    }
    live.quiz = "";
    const ok = isRight(q, a);
    tell("play", ok ? "happy" : "sorry");
    await lessonSay(ok ? RIGHT : wrongLine(q), captions);
    return ok;
  }
  return false;
}

/** Voice: next / back / repeat / stop, and answers. Returns true when a wiki lesson or quiz took it. */
export function wikiEvent(kind: "next" | "back" | "repeat" | "stop" | "answer", said = ""): boolean {
  if (!pending) return false;
  fire(kind === "answer" ? { kind, said } : { kind });
  return true;
}

export async function stopWiki(quiet = false): Promise<void> {
  if (!card) return;
  running++;
  fire({ kind: "stop" });
  card?.remove();
  card = null;
  void lessonUnprepare().catch(() => {});
  live.quiz = "";
  live.quizGest = false;
  if (live.lesson === "wiki" || live.lesson === "quiz") live.lesson = "";
  await refreshFollow().catch(() => {});
  if (!quiet) await lessonSay("Okay, lesson stopped.", captions);
}
