// Companion games Part 5: forgiving answer checks for the word and trivia games, said or typed. Lowercase, accents and
// punctuation don't matter, "I think it's…" and "the" are dropped, small typos pass (longer words allow more), number
// words equal digits, and an answer may list alternates ("Leonardo da Vinci/da Vinci"). A long list of guesses never
// counts. Pure: tests/ui/games2Words.test.mjs.

/** Lowercase, no accents or punctuation, "&" as "and", single spaces. */
export function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const UNITS: Record<string, number> = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const isNumWord = (w: string) => w in UNITS || w in TENS || w === "hundred" || w === "thousand" || w === "million";

/** The first number in what was said: digits ("42"), or number words ("one hundred and five"). Null when none. */
export function numberIn(s: string): number | null {
  const n = norm(s.replace(/(\d),(?=\d{3}\b)/g, "$1"));
  const d = /(?:^|\s)(-?\d+(?:\.\d+)?)(?:\s|$)/.exec(n.replace(/(\d) (\d)/g, "$1.$2"));
  if (d) return Number(d[1]);
  const words = n.split(" ");
  let i = words.findIndex(isNumWord);
  if (i < 0) return null;
  let total = 0;
  let cur = 0;
  for (; i < words.length; i++) {
    const w = words[i];
    if (w === "and" && i + 1 < words.length && isNumWord(words[i + 1])) continue;
    if (w in UNITS) cur += UNITS[w];
    else if (w in TENS) cur += TENS[w];
    else if (w === "hundred") cur = (cur || 1) * 100;
    else if (w === "thousand" || w === "million") {
      total += (cur || 1) * (w === "thousand" ? 1000 : 1_000_000);
      cur = 0;
    } else break;
  }
  return total + cur;
}

/** Edit distance (insert, delete, change one letter). */
export function lev(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/** How many typos a word or phrase of this length may have. */
const allowed = (len: number) => (len <= 4 ? 0 : len <= 6 ? 1 : len <= 9 ? 2 : 3);
/** Close enough: the same, or a few typos that keep the first letter ("geologist" isn't "biologist"). */
const digits = (s: string) => s.replace(/\D/g, "");
const close = (a: string, b: string) => a === b || (a[0] === b[0] && digits(a) === digits(b) && lev(a, b) <= allowed(Math.max(a.length, b.length)));
/** Inside a sentence a word must be nearly exact (one typo in a long word). */
const near = (a: string, b: string) => a === b || (b.length >= 6 && a[0] === b[0] && digits(a) === digits(b) && lev(a, b) <= 1);

const FILLER = /^(?:(?:um+|uh+|er+m?|hmm+|well|so|ok|okay|oh|maybe|perhaps|i think|i guess|i believe|i bet|i know|my answer is|my guess is|the answer is|answer|is it|it is|its|it was|thats|that is|is that|i say|i would say|id say|how about|could it be|it might be|it must be|i choose|i pick|i will go with|ill go with|go with|lets go with|final answer)\s+)+/;
const TAIL = /(?:\s+(?:i think|maybe|right|please|i guess|final answer))+$/;
const ARTICLE = /^(?:the|a|an)\s+/;

/** What was said with the "I think it's…" and a leading "the" taken off. */
export function core(s: string): string {
  return norm(s).replace(FILLER, "").replace(TAIL, "").replace(ARTICLE, "").trim();
}

const numeric = (s: string) => {
  const n = norm(s);
  return n !== "" && n.split(" ").every((w) => /^\d+$/.test(w) || isNumWord(w) || w === "and");
};

/** How far `said` is from `answer`'s nearest alternate (edits, after the fillers are dropped). */
export function distance(said: string, answer: string): number {
  const cs = core(said);
  return Math.min(...answer.split("/").map((alt) => lev(cs, core(alt))));
}

/** Whether `said` gives `answer` (alternates split by "/"). */
export function matches(said: string, answer: string): boolean {
  const cs = core(said);
  if (!cs) return false;
  const sw = cs.split(" ");
  for (const alt of answer.split("/")) {
    const ca = core(alt);
    if (!ca) continue;
    if (cs === ca || cs.replace(/ /g, "") === ca.replace(/ /g, "")) return true;
    if (numeric(alt)) {
      if (numberIn(cs) === numberIn(alt) && numeric(cs)) return true;
      continue;
    }
    // Typos: word by word when the word counts agree ("ming dynasty" isn't "qing dynasty"), else without spaces.
    const aw = ca.split(" ");
    if (aw.length === sw.length ? aw.every((w, k) => close(sw[k], w)) : close(cs.replace(/ /g, ""), ca.replace(/ /g, ""))) return true;
    // The answer's words, in order, inside a short sentence ("paris i reckon").
    if (sw.length > aw.length + 3) continue;
    for (let i = 0; i + aw.length <= sw.length; i++) if (aw.every((w, k) => near(sw[i + k], w))) return true;
  }
  return false;
}

const LETTERS: Record<string, number> = { a: 0, ay: 0, eh: 0, b: 1, bee: 1, be: 1, c: 2, see: 2, sea: 2, d: 3, dee: 3, e: 4, f: 5 };
const PLACES: Record<string, number> = { first: 0, one: 0, "1": 0, second: 1, two: 1, "2": 1, third: 2, three: 2, "3": 2, fourth: 3, four: 3, "4": 3, fifth: 4, five: 4, "5": 4 };

/** Which of `choices` was picked: by its words, a letter ("b"), a place ("the second one") or a number ("number
 *  four"). -1 when none. */
export function pickChoice(said: string, choices: string[]): number {
  const n = norm(said);
  const c = core(said);
  if (!n) return -1;
  // A choice said exactly wins first (so "four" picks the choice "4", not the fourth).
  const exact = choices.findIndex((ch) => core(ch) === c || (numeric(ch) && numeric(c) && numberIn(ch) === numberIn(c)));
  if (exact >= 0) return exact;
  const letter = /^(?:(?:option|answer|letter|choice|its|is it|i pick|i choose)\s+)?([a-z]+)$/.exec(n);
  if (letter && letter[1] in LETTERS && LETTERS[letter[1]] < choices.length) return LETTERS[letter[1]];
  const place = /\b(first|second|third|fourth|fifth|last)\b/.exec(n) ?? /^(?:(?:the\s+)?(?:number|option|choice)\s+)(one|two|three|four|five|[1-5])$/.exec(n);
  if (place) {
    const i = place[1] === "last" ? choices.length - 1 : PLACES[place[1]];
    if (i !== undefined && i < choices.length) return i;
  }
  return choices.findIndex((ch) => matches(said, ch));
}
