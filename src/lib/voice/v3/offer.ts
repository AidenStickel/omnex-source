// Fast Brain step 1, Task 0 (owner, 2026-12-28: "best guess, then ask"; "never go silent"): when nothing understood
// a request, Argus says what he heard and offers two or three likely commands as ONE short question:
// "I heard “arrange my windows”. Did you mean open settings, or what's new?" The answer can be the command's words,
// "the first one", "number two", or no. Pure. Tests: tests/ui/voiceOffer.test.mjs.
import { normalize } from "../text.ts";
import { NO_WORDS, type ChoiceOption } from "./choice.ts";

const ORD = [["first", "1", "one", "number one", "number 1"], ["second", "2", "two", "number two", "number 2"], ["third", "3", "three", "number three", "number 3"]];

/** Worth asking about: a real request (two words or more) and at least two commands that came close. */
export const worthOffering = (heard: string, choices: string[]) => normalize(heard).split(" ").filter(Boolean).length >= 2 && choices.filter((c) => !GENERIC.has(c)).length >= 2;
/** The stand-in ideas shown when nothing was close (commands.ts DEFAULT_SUGGESTIONS): not worth a question. */
const GENERIC = new Set(["help", "open settings", "new chat"]);

const quoteOf = (heard: string) => {
  const t = heard.trim().replace(/[.!?]+$/, "");
  return t.length > 60 ? `${t.slice(0, 59).trimEnd()}…` : t;
};

/** "I heard “…”. Did you mean A, B, or C?" */
export function offerQuestion(heard: string, choices: string[]): string {
  const c = choices.slice(0, 3);
  const list = c.length <= 2 ? c.join(", or ") : `${c.slice(0, -1).join(", ")}, or ${c[c.length - 1]}`;
  return `I heard “${quoteOf(heard)}”. Did you mean ${list}?`;
}

/** The answers that pick each choice ("c0", "c1", "c2") or say no ("no" comes first: it wins ties). */
export function offerOptions(choices: string[]): ChoiceOption[] {
  return [{ id: "no", words: NO_WORDS.filter((w) => w !== "stop") }, ...choices.slice(0, 3).map((c, i) => ({ id: `c${i}`, words: [normalize(c), ...ORD[i].flatMap((o) => (o.length > 2 ? [o, `the ${o}`, `the ${o} one`] : [o]))] }))];
}
