// What the owner asked Argus to DO in a sentence, and under which condition (Argus Brain 2, step 2.3). The command is
// always a piece of the owner's own sentence, found by plain code and run through the normal matcher: the local model
// never writes or picks a command, so nothing it read or made up can run. Pure: tests/ui/argusAgent.test.mjs.
import { normalize } from "../../voice/text.ts";
import { unwrap } from "../../voice/intent/plainer.ts";
import type { Step } from "../../voice/commands.ts";
import { readOnly } from "./tools.ts";

/** A clause → the steps it runs, or null when it is not a command. */
export type Resolve = (clause: string) => Step[] | null;

export interface Asked {
  /** The commands, in the owner's words, with their steps. */
  dos: { say: string; steps: Step[] }[];
  /** The "if" part in the owner's words ("" = none). */
  condition: string;
  /** "unless …": do it when the condition is NOT true. */
  negate: boolean;
  /** "When / once / after / whenever …": about later, which can't be checked now. */
  waits: boolean;
  /** Something asked for that no command does, or that a "don't" forbids: said honestly, never run. */
  cannot: string[];
  /** More conditions than one, "otherwise", or told as what someone else said: nothing is done, and he says so. */
  tangled: boolean;
  /** The rest: what to look up and answer. */
  question: string;
}

const NOW_IF = "if|unless|as long as|so long as|provided that|provided|assuming that|assuming|in case|in the event that|in the event of|only if|should";
const LATER = "whenever|when|once|after|before|while|until|as soon as|next time|every time";
const LEAD = new RegExp(`^(?:so |and |ok |okay |hey |please |argus )*(${NOW_IF}|${LATER}) (.+)$`);
const TRAIL = new RegExp(`^(.+?) (${NOW_IF}|${LATER}) (.+)$`);
const NOT = /\b(?:dont|do not|never|not|without|no need to|stop yourself)\b/;
/** A command starts with a doing-word; "did I set a timer" and "I opened it" don't. */
const VERB = /^(?:remind|set|open|close|turn|switch|play|pause|resume|skip|start|stop|launch|run|note|take|write|add|make|create|show|mute|unmute|dim|brighten|lower|raise|lock|restart|reboot|shut|minimize|maximize|put|cancel|send|wake|go|bring|next|previous|volume|lights|engage|activate|enable|disable|hide|move|snooze|clear|delete|empty|type|download|install|uninstall|buy|order|email|text|message|call|sleep|tell (?!me\b))/;

/** A clause that is a command of its own, told with a doing-word and no "don't". Lookups are not doing. */
function command(clause: string, resolve: Resolve): { say: string; steps: Step[] } | null {
  const c = unwrap(normalize(clause)).replace(/^(?:then|also|and|just|please|go ahead and) /, "");
  if (!VERB.test(c) || NOT.test(c)) return null;
  // "Note how cold it is" is a remark; "note that …" and "take a note …" are notes.
  if (/^note (?!that\b|down\b|to\b)/.test(c)) return null;
  const steps = resolve(c);
  return steps?.length && !steps.every(readOnly) ? { say: c, steps } : null;
}
const wantsDone = (clause: string) => VERB.test(unwrap(normalize(clause)).replace(/^(?:then|also|and|just|please) /, ""));

/** Commands in "a and b, then c"; what isn't one stays in `rest`. */
function split(text: string, resolve: Resolve): { dos: Asked["dos"]; cannot: string[]; rest: string } {
  const all = command(text, resolve);
  if (all) return { dos: [all], cannot: [], rest: "" };
  const dos: Asked["dos"] = [];
  const cannot: string[] = [];
  const rest: string[] = [];
  for (const part of text.split(/\s*[,;]\s*(?:and |then )?|\s+and then\s+|\s+then\s+|\s+and\s+(?=\w)/).filter((p) => normalize(p))) {
    const d = command(part, resolve);
    if (d) dos.push(d);
    else if (wantsDone(part)) cannot.push(unwrap(normalize(part)));
    else rest.push(part.trim());
  }
  return { dos, cannot, rest: rest.join(" and ") };
}

/** Reads the sentence. `resolve` says what a clause runs (the normal matcher and plainer wordings). */
export function readAsk(text: string, resolve: Resolve): Asked {
  const a = read(text, resolve);
  if (!a.dos.length) return a;
  const n = normalize(text);
  const nothing = { dos: [], cannot: [], condition: "", negate: false, waits: false, question: text.trim() };
  // "Did I pause the music and turn off the lights" asks; it doesn't tell.
  if (/^(?:(?:so|and|hey|ok|okay|argus|well) )*(?:did|do|does|have|has|had|was|were|am|why|how (?:do|did|would|can|could|come)|should (?:i|we)|would (?:it|i)|can i|could i|may i)\b/.test(n)) return { ...nothing, tangled: false };
  // Every "if" must be the one that was read. "The note says: if it rains …" and "if …, otherwise …" are not.
  const ifs = (n.match(/\b(?:if|unless|otherwise|or else|else|in case|as long as|so long as|provided|assuming|supposing|given that|in the event)\b/g) ?? []).length;
  const own = a.condition ? (a.waits || /^should\b/.test(n) ? 0 : 1) : 0;
  const outsideCond = n.replace(a.condition || "\u0000", " ");
  if (ifs > own || /\b(?:said|says|saying|told me|asked me|wrote|reads|quote)\b/.test(outsideCond)) return { ...nothing, tangled: true };
  return a;
}

function read(text: string, resolve: Resolve): Asked {
  const raw = text.trim().replace(/[.?!]+$/, "");
  const n = normalize(raw);
  const none = { condition: "", negate: false, waits: false, tangled: false };
  const cond = (word: string, condition: string) => ({ condition: condition.trim(), negate: word === "unless", waits: new RegExp(`^(?:${LATER})$`).test(word), tangled: false });
  const lead = LEAD.exec(n);
  if (lead && !(lead[1] === "should" && /^(?:i|we)\b/.test(lead[2]))) {
    // "if it rains, open …": at the comma, else at the first word from which the rest is a command.
    const parts = raw.split(/\s*,\s*(?:then\s+)?/);
    if (parts.length > 1) {
      for (let i = 1; i < parts.length; i++) {
        const s = split(parts.slice(i).join(", "), resolve);
        if (s.dos.length || s.cannot.length) return { ...cond(lead[1], normalize(parts.slice(0, i).join(" ")).replace(LEAD, "$2")), ...{ dos: s.dos, cannot: s.cannot, question: s.rest } };
      }
    }
    const w = lead[2].split(" ");
    let other = -1;
    for (let i = 1; i < w.length; i++) {
      // "I'd open a bakery", "they play music": someone doing it, not an order.
      if (/^(?:to|id|i|ill|im|we|wed|well|they|theyd|he|she|it|you|youd|would|could|should|might|may|will|must|a|an|the|my|your)$/.test(w[i - 1])) continue;
      // "if it rains don't open …": nothing to do.
      if (/(?:^| )(?:dont|do not|never|not)$/.test(w.slice(0, i).join(" "))) break;
      const tail = w.slice(i).join(" ");
      if (!wantsDone(tail) && w[i] !== "then" && w[i] !== "please") continue;
      const s = split(tail, resolve);
      if (s.dos.length) return { ...cond(lead[1], w.slice(0, i).join(" ").replace(/ (?:then|please)$/, "")), dos: s.dos, cannot: s.cannot, question: s.rest };
      if (other < 0 && s.cannot.length) other = i;
    }
    if (other > 0) return { ...cond(lead[1], w.slice(0, other).join(" ")), dos: [], cannot: [w.slice(other).join(" ")], question: "" };
    return { ...none, dos: [], cannot: [], question: raw };
  }
  const trail = TRAIL.exec(n);
  if (trail && wantsDone(trail[1])) {
    const s = split(trail[1], resolve);
    if (s.dos.length || s.cannot.length) return { ...cond(trail[2], trail[3]), dos: s.dos, cannot: s.cannot, question: s.rest };
  }
  // "check my calendar and if I'm free at 4 remind me …": the condition comes in the middle.
  const mid = new RegExp(`^(.+?)[\\s,]+(?:and|then|but)[\\s,]+((?:${NOW_IF}) .+)$`, "i").exec(raw);
  if (mid) {
    const r = read(mid[2], resolve);
    const s = split(mid[1], resolve);
    // Something to do before the "if" doesn't depend on it: too tangled to be sure, so it is only looked up.
    if (r.condition && !s.dos.length) return { ...r, question: [mid[1].trim(), r.question].filter(Boolean).join(" and ") };
  }
  return { ...none, ...(({ dos, cannot, rest }) => ({ dos, cannot, question: rest }))(split(raw, resolve)) };
}
