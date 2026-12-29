// Companion games Part 5: hangman, word chain and riddles, the rules (state machines). Letters can be said plainly,
// with the radio alphabet ("echo") or by sound ("bee"); word chain checks the last letter, repeats and (strict) the
// known words, and he plays from his word list, ending on tough letters when strong; riddles give a hint after the
// first miss and the answer when you give up or run out of tries. Pure: tests/ui/games2Words.test.mjs.
import { matches, norm } from "./fuzzy.ts";

const NATO: Record<string, string> = {
  alpha: "a", alfa: "a", bravo: "b", charlie: "c", delta: "d", echo: "e", foxtrot: "f", golf: "g", hotel: "h", india: "i", juliet: "j",
  juliett: "j", kilo: "k", lima: "l", mike: "m", november: "n", oscar: "o", papa: "p", quebec: "q", romeo: "r", sierra: "s", tango: "t",
  uniform: "u", victor: "v", whiskey: "w", whisky: "w", xray: "x", "x ray": "x", yankee: "y", zulu: "z",
};
const SOUNDS: Record<string, string> = {
  ay: "a", bee: "b", be: "b", see: "c", sea: "c", cee: "c", dee: "d", ee: "e", eff: "f", ef: "f", gee: "g", jee: "g", aitch: "h", eye: "i",
  jay: "j", kay: "k", el: "l", ell: "l", em: "m", en: "n", oh: "o", owe: "o", pee: "p", pea: "p", queue: "q", cue: "q", are: "r", ar: "r",
  ess: "s", tee: "t", tea: "t", you: "u", yu: "u", vee: "v", "double u": "w", "double you": "w", ex: "x", why: "y", wye: "y", zee: "z", zed: "z",
};
const ASK = /^(?:(?:is there an?|is there|are there any|do you have an?|does it have an?|how about|what about|try|i guess|guess|the letter|letter|i pick|i choose|i say|maybe|um|uh|its|it is|an?)\s+)+/;

/** The letter in "e", "the letter q", "echo", "is there a t", "bee". Null when it isn't one. */
export function letterFrom(said: string): string | null {
  const n = norm(said).replace(ASK, "").replace(/\s+(?:please|maybe)$/, "").trim();
  if (/^[a-z]$/.test(n)) return n;
  return NATO[n] ?? SOUNDS[n] ?? null;
}

export type HangResult = "hit" | "miss" | "repeat" | "win" | "lose" | "invalid";

export class Hangman {
  guessed = new Set<string>();
  wrong = 0;
  state: "play" | "win" | "lose" = "play";
  readonly word: string;
  readonly maxWrong: number;
  constructor(word: string, maxWrong = 6) {
    this.word = word;
    this.maxWrong = maxWrong;
  }

  /** "_ p p _ _": the word with the letters not found yet hidden. */
  masked(): string {
    return [...this.word].map((c) => (/[a-z]/.test(c) && !this.guessed.has(c) ? "_" : c)).join(" ");
  }

  private solved = () => [...this.word].every((c) => !/[a-z]/.test(c) || this.guessed.has(c));

  /** A letter, or the whole word (a wrong word costs a life too). */
  guess(x: string): HangResult {
    if (this.state !== "play") return this.state;
    const g = norm(x).replace(/ /g, "");
    if (!g || !/^[a-z]+$/.test(g)) return "invalid";
    if (g.length === 1) {
      if (this.guessed.has(g)) return "repeat";
      this.guessed.add(g);
      if (this.word.includes(g)) {
        if (this.solved()) return (this.state = "win");
        return "hit";
      }
    } else if (g === this.word) {
      for (const c of this.word) this.guessed.add(c);
      return (this.state = "win");
    }
    this.wrong++;
    if (this.wrong >= this.maxWrong) return (this.state = "lose");
    return "miss";
  }
}

/** A word for the level: 1 short (3–6 letters), 2 middling (5–8), 3 long (7+). */
export function pickWord(words: readonly string[], level: number, rnd: () => number): string {
  const ok = (w: string) => (level <= 1 ? w.length >= 3 && w.length <= 6 : level === 2 ? w.length >= 5 && w.length <= 8 : w.length >= 7);
  const list = words.filter(ok);
  const from = list.length ? list : words;
  return from[Math.floor(rnd() * from.length) % from.length];
}

/** How common English words starting with each letter are (most first), to find tough last letters. */
const START_ORDER = "scpdtambrfehilgwonuvjkqyzx";

export type ChainWhy = "short" | "used" | "letter" | "unknown";

export class WordChain {
  used = new Set<string>();
  last = "";
  private dict: string[];
  readonly strict: boolean;
  constructor(words: readonly string[], strict: boolean) {
    this.dict = [...new Set(words)];
    this.strict = strict;
  }

  /** The letter the next word must start with ("" for the first word). */
  need(): string {
    return this.last ? this.last[this.last.length - 1] : "";
  }

  play(word: string): { ok: true } | { ok: false; why: ChainWhy } {
    const w = norm(word).replace(/ /g, "");
    if (!/^[a-z]+$/.test(w) || w.length < 3) return { ok: false, why: "short" };
    if (this.used.has(w)) return { ok: false, why: "used" };
    if (this.last && w[0] !== this.need()) return { ok: false, why: "letter" };
    if (this.strict && !this.dict.includes(w)) return { ok: false, why: "unknown" };
    this.used.add(w);
    this.last = w;
    return { ok: true };
  }

  /** Whether a word is one he knows. */
  knows = (w: string) => this.dict.includes(norm(w).replace(/ /g, ""));

  /** His word, or null when he has none left (he loses). Strong play (0..1) ends on letters that are hard to follow. */
  botMove(rnd: () => number, strength: number): string | null {
    const need = this.need();
    const cands = this.dict.filter((w) => !this.used.has(w) && (!need || w[0] === need));
    if (!cands.length) return null;
    let pick: string;
    if (rnd() < strength) {
      const starters = (c: string, not: string) => this.dict.filter((w) => w !== not && !this.used.has(w) && w[0] === c).length;
      const tough = (w: string) => starters(w[w.length - 1], w) * 30 + START_ORDER.indexOf(w[w.length - 1]) * -1;
      pick = [...cands].sort((a, b) => tough(a) - tough(b))[0];
    } else pick = cands[Math.floor(rnd() * cands.length) % cands.length];
    this.used.add(pick);
    this.last = pick;
    return pick;
  }
}

export interface RiddleLike { q: string; a: string; hint: string }
export type RiddleAnswer = { result: "right" } | { result: "wrong"; hint?: string } | { result: "hint"; hint: string } | { result: "reveal"; answer: string };

const GIVE_UP = /\b(give up|tell me|reveal|i dont know|no idea|pass|skip|what is it|whats the answer)\b/;
const HINT = /\b(hint|clue|help me)\b/;

export class RiddleRound {
  tries = 0;
  done = false;
  readonly r: RiddleLike;
  readonly maxTries: number;
  constructor(r: RiddleLike, maxTries = 3) {
    this.r = r;
    this.maxTries = maxTries;
  }

  answer(said: string): RiddleAnswer {
    const n = norm(said);
    const reveal = (): RiddleAnswer => ((this.done = true), { result: "reveal", answer: this.r.a.split("/")[0] });
    if (GIVE_UP.test(n)) return reveal();
    if (HINT.test(n)) return { result: "hint", hint: this.r.hint };
    if (matches(said, this.r.a)) {
      this.done = true;
      return { result: "right" };
    }
    this.tries++;
    if (this.tries >= this.maxTries) return reveal();
    return this.tries === 1 ? { result: "wrong", hint: this.r.hint } : { result: "wrong" };
  }
}
