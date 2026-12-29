// Changing your mind mid-sentence (Live conversation, step 2.4): "set a timer for five, no, ten minutes" means ten.
// The new words replace the same kind of thing in what came before: a number, a day, a time, a color, or the last
// words. The result only counts when it runs as a command (the same one as before, when that already ran). Commands
// that hold the owner's own words (notes, messages, typing) are left alone. Pure: tests/ui/convoCorrect.test.mjs.
import { numberWordsToDigits } from "../voice/everyday.ts";
import { normalize } from "../voice/text.ts";
import type { Decision } from "../voice/v3/resolve.ts";

const MARK = "(?:no wait|wait no|oh wait|no sorry|sorry no|no i mean|i mean|i meant|scratch that|make that|make it|or rather|rather|actually no|no actually|actually|no make it|no make that|wait|sorry|no)";
const SPLIT = new RegExp(`^(.+?) ${MARK} (.+)$`);
/** Their words are free text: "take a note that I said no" is not a correction. */
const FREE_TEXT = new Set(["new_note", "type_text", "send_message", "search", "web_search", "code_send", "new_chat"]);
const COLOR = "(?:red|green|blue|purple|violet|orange|yellow|white|pink|cyan|teal|magenta|gold)";
const DAY = "(?:today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)";
const UNIT = "(?:hours?|minutes?|mins?|seconds?|secs?|percent)";
const TIME = "\\d{1,2}(?: \\d{2})?(?: (?:am|pm|a m|p m))?";

/** Replaces the last match of `kind` in `a` with `b`. */
function swapLast(a: string, kind: string, b: string): string | null {
  const all = [...a.matchAll(new RegExp(`\\b${kind}\\b`, "g"))];
  const m = all[all.length - 1];
  return m ? `${a.slice(0, m.index)}${b}${a.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim() : null;
}

/** What the sentence may mean with the correction applied, best first. */
export function corrections(a: string, b: string): string[] {
  const out: (string | null)[] = [];
  const whole = (kind: string) => new RegExp(`^${kind}$`).test(b);
  if (whole(`\\d+(?:\\.\\d+)? ${UNIT}`)) out.push(swapLast(a, `\\d+(?:\\.\\d+)? ${UNIT}`, b), swapLast(a, "\\d+(?:\\.\\d+)?", b));
  else if (whole("\\d+(?:\\.\\d+)?")) out.push(swapLast(a, "\\d+(?:\\.\\d+)?", b));
  else if (whole(TIME)) out.push(swapLast(a, TIME, b));
  if (whole(COLOR)) out.push(swapLast(a, COLOR, b));
  if (whole(DAY)) out.push(swapLast(a, DAY, b));
  const prep = /^(at|in|on|to|for) (.+)$/.exec(b);
  if (prep) out.push(swapLast(a, `${prep[1]} (?:\\d+(?:\\.\\d+)? ${UNIT}|${TIME}|${DAY})`, b));
  // "open Chrome … Firefox": the new words take the place of as many last words, or of all after the first.
  const w = a.split(" ");
  const k = b.split(" ").length;
  for (const cut of new Set([k, k + 1, k - 1, w.length - 1, 1])) if (cut > 0 && cut < w.length) out.push([...w.slice(0, w.length - cut), b].join(" "));
  return [...new Set(out.filter((x): x is string => !!x))];
}

/** The corrected command, or null when the sentence has no correction in it. */
export function selfCorrect(text: string, decide: (t: string) => Decision): string | null {
  const n = numberWordsToDigits(normalize(text));
  const m = SPLIT.exec(n);
  if (!m || n.split(" ").length > 24) return null;
  const [a, b] = [m[1], m[2]];
  // More than one change of mind: the last one counts.
  const later = SPLIT.test(b) ? selfCorrect(`${a} no ${SPLIT.exec(b)![2]}`, decide) : null;
  if (later) return later;
  const before = decide(a);
  const was = before.kind === "run" && before.steps.length === 1 ? before.steps[0].action : null;
  if (was && FREE_TEXT.has(was)) return null;
  // The new part is a whole command of its own ("open Chrome, no, close Spotify").
  const own = decide(b);
  if (was && own.kind === "run" && !FREE_TEXT.has(own.steps[0].action) && b.split(" ").length > 1) return b;
  for (const c of corrections(a, b)) {
    const d = decide(c);
    if (d.kind !== "run" || d.steps.length !== 1 || d.steps[0].missing || FREE_TEXT.has(d.steps[0].action)) continue;
    if (was ? d.steps[0].action === was : new RegExp(`\\d|${COLOR}|${DAY}`).test(b)) return c;
  }
  return null;
}

const ABOUT = /^(?:and |ok |okay |so |now |then )*(?:(?:what|how) about|what if its|and|same for|do the same for|now for) (.+?)(?: then| instead| please)?$/;
/** Never repeated by a follow-up: their words are free text, or doing them again for something else is not harmless. */
const ONCE = new Set([...FREE_TEXT, "power", "window", "reminder", "emergency_stop", "press_keys", "press", "ui_press"]);

/** "What about tomorrow?", "and Denver?": the last thing asked, again, with the new words in it. `last`: the owner's
 *  last command or exact question. Null: not a follow-up of it (the chat answers with the conversation in view). */
export function followOn(text: string, last: string, decide: (t: string) => Decision, exact: (t: string) => boolean): string | null {
  const m = ABOUT.exec(numberWordsToDigits(normalize(text)));
  if (!m || !last || m[1].split(" ").length > 3) return null;
  const a = numberWordsToDigits(normalize(last)).replace(/ (?:please|now|right now)$/, "");
  const b = m[1].replace(/^(?:in|on|for|at) (?=\w)/, "");
  const was = decide(a);
  const action = was.kind === "run" && was.steps.length === 1 ? was.steps[0] : null;
  if (action && ONCE.has(action.action)) return null;
  const before = exact(a);
  if (!action && !before) return null;
  for (const c of [...corrections(a, b), `${a} ${b}`, `${a} in ${b}`, `${a} on ${b}`, `${a} for ${b}`]) {
    if (before) {
      if (exact(c)) return c;
      continue;
    }
    const d = decide(c);
    if (d.kind !== "run" || d.steps.length !== 1 || d.steps[0].missing || d.steps[0].action !== action!.action) continue;
    // The new words must be what changed ("what about Denver" isn't Boston again).
    if (JSON.stringify(d.steps[0].args) !== JSON.stringify(action!.args)) return c;
  }
  return null;
}
