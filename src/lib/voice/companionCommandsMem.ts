// Companion voice commands for memory of you and lessons (owner's 7th and 10th answers, 2026-12-26): "what's my
// usual …", "forget that" (the moment he just brought up), "forget everything", "stop learning my routine", "show me
// how to …", "teach me about …", "quiz me [again] [on …]", "what lessons are there", and while a lesson runs:
// "next", "back", "repeat", "stop the lesson" and quiz answers (true / false, 1–4, a choice's words; thumbs and
// finger counts arrive as "yes" / "no" and digits). "Quiz me" alone stays the trivia game unless a lesson topic is
// due for review; "quiz me on history" stays trivia unless history is a lesson topic. "What do you remember about
// me?" is Part 1b's (recall), which now adds his own memory. Tests: tests/ui/companionMemVoice.test.mjs.
import type { ArgValue, Step } from "./commands.ts";
import type { CatalogEntry } from "./catalog.ts";
import { live } from "../companion/live.ts";

type Slots = Record<string, string>;
const N = "[hey] [crt bot|crt|robot|bot|companion|buddy] ";
const st = (action: string, args: Record<string, ArgValue>): Step => ({ action, args });
const op = (o: string, arg = "") => st("companion", arg ? { op: o, arg } : { op: o });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Companion", describe, example, phrases: phrases.map((p) => N + p), to });
/** "This", "that", "it" and "something" belong to other commands (the camera's "teach me about this", fun facts). */
const real = (t: string | undefined) => !!t && !/^(this|that|it|something|something new|something cool|me|this works|that works)$/.test(t.trim());

export const COMPANION_MEM: CatalogEntry[] = [
  // ---- memory of you ----
  E("what's my usual …", "whats my usual start time", ["(whats|what is) my usual {what}", "when do i usually {what}", "what do i usually {what}"], (s) => op("memusual", s.what ?? "")),
  E("stop learning my routine", "stop learning my routine", ["(stop|pause|quit) (learning|tracking|watching) my (routine|habits|schedule|day)", "(dont|do not) learn my (routine|habits|schedule)"], () => op("memlearn", "off")),
  E("learn my routine again", "start learning my routine again", ["(start|resume|keep) (learning|tracking) my (routine|habits|schedule) [again]", "learn my (routine|habits|schedule) [again]"], () => op("memlearn", "on")),
  E("forget everything", "forget everything about me", ["forget everything [you know] [about me]", "forget all about me", "(delete|erase|wipe|clear) (your|all your|all of your) memory [of me|about me]"], () => op("memwipe")),
  // ---- lessons ----
  E("show me how to …", "show me how to calibrate the camera", ["show me how to {task}", "(walk|take) me through {task}", "teach me how to {task}", "give me a tour of {task}"], (s) => (real(s.task) ? op("lessonshow", s.task) : null)),
  E("teach me about …", "teach me about volcanoes", ["teach me about {topic}", "(give me|do) a lesson (on|about) {topic}", "(a|start a) lesson (on|about) {topic}"], (s) => (real(s.topic) ? op("lessonteach", s.topic) : null)),
  E("quiz me again later", "quiz me again on volcanoes in 3 days", ["quiz me [again] (on|about) {topic} in {n} days"], (s) => (/^\d+$/.test(s.n ?? "") ? op("lessonagain", `${s.topic}|${s.n}`) : null)),
  E("quiz me again", "quiz me again on volcanoes", ["quiz me again", "quiz me again (on|about) {topic}", "(review|revise) {topic} with me", "(test|quiz) me on what (i|we) learned"], (s) => (s.topic && / in \d+ days$/.test(s.topic) ? null : op("lessonquiz", real(s.topic) ? s.topic : ""))),
  E("what lessons there are", "what lessons are there", ["what lessons (are there|do you have|can you do)", "(list|show me) [the|your|my] lessons", "what can you teach me"], () => op("lessonlist")),
  E("stop the lesson", "stop the lesson", ["(stop|end|quit|cancel) [the|this] lesson"], () => op("lessonstop")),
];

const sameTopic = (a: string, b: string) => {
  const x = a.replace(/s$/, "");
  const y = b.toLowerCase().replace(/^(the|a|an) /, "").replace(/s$/, "");
  return x === y || x.startsWith(y) || y.startsWith(x);
};

/** Context first: a lesson's next / back / repeat / stop and quiz answers, "forget that" right after he brought a
 *  moment up, and "quiz me" for a due lesson topic. `strip` takes the character's name off the front. */
export function memRule(strip: (n: string) => string) {
  return (raw: string): Step | null => {
    const n = strip(raw);
    if (live.lesson) {
      if (/^(stop|stop the lesson|stop lesson|end the lesson|quit|quit the lesson|enough|thats enough|cancel|cancel the lesson|stop the quiz|end the quiz|no more)$/.test(n)) return op("lessonstop");
      if (/^(next|next step|next one|go on|continue|done|im done|i did it|ok next|okay next|skip|skip it|skip this|skip this one|got it)$/.test(n)) return op("lessonnext");
      if (/^(repeat|again|say that again|repeat that|repeat the question|what|pardon|come again|one more time)$/.test(n)) return op("lessonrepeat");
      if (/^(back|go back|previous|last step|previous step|step back)$/.test(n)) return op("lessonback");
      if (live.quiz && n && n.split(" ").length <= 6) return op("lessonanswer", n);
    }
    const lm = live.lastMoment;
    if (lm && Date.now() - lm.at < 120000 && (!live.lastMemory || lm.at > live.lastMemory.at) && /^(forget that|forget it|never mind forget that|please forget that|dont remember that)$/.test(n)) return op("memforget");
    const q = n.match(/^quiz me(?: (?:on|about) (.+))?$/);
    if (q && !q[1] && live.lessonsDue.length) return op("lessonquiz", "");
    if (q?.[1] && live.lessonTopics.some((t) => sameTopic(t, q[1]))) return op("lessonquiz", q[1]);
    return null;
  };
}
