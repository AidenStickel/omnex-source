// A fast lookup for learned voice commands, so matching stays about a millisecond with 10,000 of them.
// It gives exactly the answer of checking every phrase (tests/ui/voiceLearnedIndex.test.mjs compares the two):
// - Exact: a Map by phrase with spaces removed ("rove play" = "roveplay"); the earliest command wins.
// - Close: similarity is edit distance over the longer length, so a phrase can only reach `need` when its
//   length is near the spoken one and it shares enough letter pairs (the q-gram rule:
//   common pairs >= longer length - 1 - 2 x edits). Only those few phrases are compared letter by letter.
import { similarity } from "./text.ts";

export const squash = (s: string) => s.replace(/ /g, "");

interface Grams {
  /** pair -> [phrase number, times the pair is in it] */
  post: Map<string, { ids: number[]; counts: number[] }>;
  lens: Int32Array;
}

export interface LearnedIndex {
  phrases: string[];
  squashed: string[];
  bySquash: Map<string, number[]>;
  /** Only phrases longer than `shortLen` can match without being exact. */
  long: number[];
  plain: Grams;
  tight: Grams;
  shortLen: number;
  need: number;
}

function pairs(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i + 1 < s.length; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

function grams(list: string[], ids: number[]): Grams {
  const post: Grams["post"] = new Map();
  const lens = new Int32Array(list.length);
  for (const i of ids) {
    for (const [g, c] of pairs(list[i])) {
      let p = post.get(g);
      if (!p) post.set(g, (p = { ids: [], counts: [] }));
      p.ids.push(i);
      p.counts.push(c);
    }
  }
  for (const i of ids) lens[i] = list[i].length;
  return { post, lens };
}

/** Builds the lookup for phrases in order (earlier wins a tie). `shortLen` and `need` are the matcher's rules. */
export function buildIndex(phrases: string[], shortLen: number, need: number): LearnedIndex {
  const squashed = phrases.map(squash);
  const bySquash = new Map<string, number[]>();
  squashed.forEach((s, i) => {
    const l = bySquash.get(s);
    if (l) l.push(i);
    else bySquash.set(s, [i]);
  });
  const long = phrases.map((p, i) => (p.length > shortLen ? i : -1)).filter((i) => i >= 0);
  return { phrases, squashed, bySquash, long, plain: grams(phrases, long), tight: grams(squashed, long), shortLen, need };
}

/** Phrase numbers that might reach `need` against `q` (never leaves one out). */
function maybe(g: Grams, q: string, need: number, counts: Int32Array, touched: number[], out: Set<number>, long: number[]) {
  const L = q.length;
  const minCommon = Math.ceil(L * (2 * need - 1) - 1 - 1e-9);
  const lenOk = (M: number) => Math.abs(L - M) <= (1 - need) * Math.max(L, M) + 1e-9;
  if (need <= 0.5 || minCommon <= 0) {
    // The pair rule can't rule anything out here: look at every long phrase of a possible length.
    for (const i of long) if (lenOk(g.lens[i])) out.add(i);
    return;
  }
  for (const [p, qc] of pairs(q)) {
    const post = g.post.get(p);
    if (!post) continue;
    for (let k = 0; k < post.ids.length; k++) {
      const i = post.ids[k];
      if (counts[i] === 0) touched.push(i);
      counts[i] += Math.min(qc, post.counts[k]);
    }
  }
  for (const i of touched) {
    if (counts[i] >= minCommon && lenOk(g.lens[i])) out.add(i);
    counts[i] = 0;
  }
  touched.length = 0;
}

let scratch = new Int32Array(0);

/** The best phrase number for what was said (already normalized), or -1. */
export function lookup(idx: LearnedIndex, n: string): number {
  if (!n) return -1;
  const sq = squash(n);
  const exact = idx.bySquash.get(sq);
  if (exact) return exact[0];
  if (scratch.length < idx.phrases.length) scratch = new Int32Array(idx.phrases.length);
  const cands = new Set<number>();
  const touched: number[] = [];
  maybe(idx.plain, n, idx.need, scratch, touched, cands, idx.long);
  maybe(idx.tight, sq, idx.need, scratch, touched, cands, idx.long);
  let best = -1;
  let bestS = -1;
  for (const i of cands) {
    const s = Math.max(similarity(n, idx.phrases[i]), similarity(sq, idx.squashed[i]));
    if (s >= idx.need && (s > bestS || (s === bestS && i < best))) {
      best = i;
      bestS = s;
    }
  }
  return best;
}
