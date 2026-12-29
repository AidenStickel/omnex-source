// Voice control 3: answers to the short questions Omnex asks ("Did you mean …?", "Sure?", "Close all of them,
// just the front one, or should I list them?", "Save, don't save, or cancel?"). Natural words count: the owner
// says "yeah", "do it", "nope", "never mind", "the front one", "number two". No AI, no browser APIs.
// Tests: tests/ui/voice3Choice.test.mjs.
import { cleanTranscript, normalize } from "../text.ts";

export interface ChoiceOption {
  id: string;
  /** Whole phrases that pick this option (normalized words; matched as whole words anywhere in the answer). */
  words: string[];
}

export const YES_WORDS = ["yes", "yeah", "yep", "yup", "ya", "yes please", "sure", "confirm", "confirmed", "do it", "go ahead", "ok", "okay", "affirmative", "proceed", "please do", "correct", "right", "thats right", "exactly", "go for it", "absolutely", "of course", "i did", "yes i did", "that one"];
export const NO_WORDS = ["no", "nope", "nah", "cancel", "stop", "never mind", "nevermind", "dont", "do not", "abort", "negative", "wrong", "not that", "forget it", "no thanks"];

export const YES_NO: ChoiceOption[] = [
  { id: "no", words: NO_WORDS },
  { id: "yes", words: YES_WORDS },
];

/** "Close all, just the front one, or list them?" */
export const CLOSE_MANY: ChoiceOption[] = [
  { id: "cancel", words: ["cancel", "never mind", "nevermind", "none", "none of them", "stop", "nope", "no", "leave them", "forget it"] },
  { id: "list", words: ["list", "list them", "which ones", "what are they", "show them", "read them", "tell me"] },
  { id: "front", words: ["front", "the front one", "just this one", "this one", "just the front one", "just one", "only one", "the top one", "the active one", "the current one", "just that one", "one"] },
  { id: "all", words: ["all", "all of them", "every", "everything", "close all", "close them all", "all three", "all two", "both", "yes", "yeah", "do it", "sure"] },
];

/** "todo.txt has unsaved changes. Save, don't save, or cancel?" */
export const SAVE_CHOICE: ChoiceOption[] = [
  { id: "discard", words: ["dont save", "do not save", "discard", "throw it away", "no save", "without saving", "close without saving", "lose it", "delete changes"] },
  { id: "cancel", words: ["cancel", "never mind", "nevermind", "stop", "keep it open", "leave it", "dont close", "forget it"] },
  { id: "save", words: ["save", "save it", "yes", "yeah", "save and close", "save first", "keep changes", "sure"] },
];

const has = (n: string, phrase: string) => new RegExp(`(^| )${phrase.replace(/ /g, " +")}( |$)`).test(n);

/** The option an answer picks, or null when it doesn't pick one. Earlier options win ties (put "no" first). */
export function matchChoice(answer: string, options: ChoiceOption[]): string | null {
  const n = normalize(cleanTranscript(answer));
  if (!n) return null;
  // "no, I said open Godot" is a correction, not a plain no: the caller handles it.
  let best: { id: string; len: number; at: number } | null = null;
  options.forEach((o, at) => {
    for (const w of o.words) {
      if (!has(n, w)) continue;
      // Longer phrases beat shorter ones inside them ("dont save" beats "save").
      if (!best || w.length > best.len || (w.length === best.len && at < best.at)) best = { id: o.id, len: w.length, at };
    }
  });
  return (best as { id: string } | null)?.id ?? null;
}

/** A yes or no answer, or null. "no, I said …" counts as no here (the caller looks for the correction first). */
export const yesNo = (answer: string): "yes" | "no" | null => matchChoice(answer, YES_NO) as "yes" | "no" | null;

const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, last: -1 };
const NUMBERS: Record<string, number> = { one: 1, two: 2, to: 2, too: 2, three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** Which item of a read-out list was picked: "number 2", "the second one", "the one called budget", or a title word. */
export function pickFromList(answer: string, titles: string[]): number | null {
  const n = normalize(cleanTranscript(answer));
  if (!n || !titles.length) return null;
  const num = n.match(/\b(\d{1,2})\b/);
  if (num) {
    const i = Number(num[1]) - 1;
    return i >= 0 && i < titles.length ? i : null;
  }
  for (const [w, v] of Object.entries(ORDINALS)) if (has(n, w)) return v < 0 ? titles.length - 1 : v - 1 < titles.length ? v - 1 : null;
  const m = n.match(/^(?:number|the|option)?\s*(one|two|to|too|three|four|for|five|six|seven|eight|nine|ten)(?: one)?$/);
  if (m) {
    const i = NUMBERS[m[1]] - 1;
    return i < titles.length ? i : null;
  }
  // By name: the title sharing the most words with the answer.
  const words = n.replace(/^(the )?(one )?(called|named|with)\s+/, "").split(" ").filter((w) => w.length > 2 && !["the", "one", "called", "named", "window"].includes(w));
  let best = -1;
  let bestHits = 0;
  titles.forEach((t, i) => {
    const tn = normalize(t);
    const hits = words.filter((w) => has(tn, w)).length;
    if (hits > bestHits) {
      best = i;
      bestHits = hits;
    }
  });
  return best >= 0 ? best : null;
}

/** "no, I said open Godot" / "I meant notes" / "no, open Godot": the corrected command, or null. */
export function correctionOf(text: string): string | null {
  const t = cleanTranscript(text).trim();
  const m = t.match(/^(?:no|nope|nah|wrong|not that)[\s,.!]+(?:i (?:said|say|meant|mean)|it should (?:have been|be)|i wanted|i want)[\s,:]+(.+)$/i) ?? t.match(/^(?:i (?:said|meant)|i wanted)[\s,:]+(.+)$/i) ?? t.match(/^(?:no|nope|wrong)[\s,.!]+((?:open|close|play|start|launch|go to|switch to|show|set|turn|take|search|minimize|maximize)\b.+)$/i);
  const out = m?.[1]?.replace(/[.!?]+$/, "").trim();
  return out && normalize(out) ? out : null;
}

/** "wrong", "that's wrong", "undo": the last command did the wrong thing (undo it and ask what was meant). */
export const isWrong = (text: string): boolean => /^(?:no )?(?:wrong|thats wrong|that was wrong|thats not it|not that|undo|undo that|undo it)$/.test(normalize(text));
