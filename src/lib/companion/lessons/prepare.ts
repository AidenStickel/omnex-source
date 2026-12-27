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
