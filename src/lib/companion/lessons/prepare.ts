// Lessons speak without lag (2026-12-27): every line a wiki lesson and its quiz will say, in the order it's said,
// so the voice can make them ahead. The lesson starts once the first lines are ready.
import { askLine, rightLine, type WikiLesson } from "./quiz.ts";

export const introLine = (l: WikiLesson) => `Here's a short lesson on ${l.title}, from ${l.source}.`;
export const QUIZ_START = "That's the lesson. Now a quick quiz!";
export const RIGHT = "That's right!";
export const wrongLine = (q: WikiLesson["quiz"][number]) => `Not quite. ${rightLine(q)}`;

/** The lesson's lines in speaking order: intro, steps, the quiz start, then each question with its "not quite". */
export function lessonLines(l: WikiLesson, gestures: boolean, withLesson = true): string[] {
  const out = withLesson ? [introLine(l), ...l.steps, QUIZ_START] : [];
  l.quiz.forEach((q, i) => {
    out.push(askLine(q, i, l.quiz.length, gestures));
    if (i === 0) out.push(RIGHT);
    out.push(wrongLine(q));
  });
  return [...new Set(out.map((s) => s.trim()).filter(Boolean))];
}

/** How many of the first lines must be ready before the lesson starts: the intro and the first step. */
export const START_READY = 2;
/** The longest wait for those first lines before the lesson starts anyway. */
export const START_WAIT_MS = 45000;

/** An article's prose: paragraphs that end like a sentence and aren't tiny (photo captions such as "Augustine
 *  Volcano during its eruptive phase on January 24, 2006" are dropped). All of them when none qualify. */
export function proseParagraphs(ps: string[]): string[] {
  const keep = ps.map((p) => p.trim()).filter((p) => p.length >= 40 && /[.!?]["'”)\]]?$/.test(p));
  return keep.length ? keep : ps;
}

/** The start of the article for the home AI, whole paragraphs up to `max` characters (short enough that a
 *  small model on the processor writes the lesson in well under the time limit). */
export function lessonExcerpt(ps: string[], max = 2500): string {
  let out = "";
  for (const p of ps) {
    if (out && out.length + 1 + p.length > max) break;
    out = out ? `${out}\n${p}` : p;
  }
  return out.slice(0, max);
}

/** How long the home AI may take to write a lesson before the rules make it. */
export const LESSON_AI_MS = 90000;
