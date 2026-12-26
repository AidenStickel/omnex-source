// Camera: opt-in face recognition's math. A face picture becomes a list of numbers (an embedding, faceId.ts); two
// pictures of the same person give similar lists. A person matches when a new face is close enough to their setup
// pictures, and clearly closer than to anyone else's. The setup also measures, honestly, how well it can work: how
// alike your own pictures are (the same-person score), and with two or more people, how often each setup picture
// is told apart from the others. Pure: tests/ui/cameraPeople.test.mjs.

export interface Person {
  id: string;
  name: string;
  /** Setup pictures as embeddings (unit length). */
  embeds: number[][];
  /** The bar a face must reach to be them, from their setup pictures. */
  threshold: number;
  at: number;
}

export function unit(v: number[]): number[] {
  const n = Math.hypot(...v);
  return n > 0 ? v.map((x) => x / n) : v.map(() => 0);
}

export function cosine(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** How alike a face is to a person: the mean of its best `k` matches among their pictures (one odd picture
 *  neither makes nor breaks it). */
export function personScore(probe: number[], embeds: number[][], k = 3): number {
  if (!embeds.length) return 0;
  const s = embeds.map((e) => cosine(probe, e)).sort((a, b) => b - a);
  const top = s.slice(0, Math.min(k, s.length));
  return top.reduce((a, b) => a + b, 0) / top.length;
}

const quantile = (v: number[], q: number) => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  const i = Math.max(0, Math.min(s.length - 1, Math.floor(q * (s.length - 1))));
  return s[i];
};

export interface Quality {
  /** The average likeness between your own setup pictures (1 = identical). */
  same: number;
  /** A low one of them (10th percentile): the bar sits just under it. */
  low: number;
  /** The match bar for this person. */
  threshold: number;
  /** Each picture against the rest of yours (leave one out): the share that would pass the bar. */
  selfPass: number;
}

/** What the setup pictures say about one person. Fewer than 2 pictures can't be measured. */
export function quality(embeds: number[][], shift = 0): Quality | null {
  if (embeds.length < 2) return null;
  const pairs: number[] = [];
  for (let i = 0; i < embeds.length; i++) for (let j = i + 1; j < embeds.length; j++) pairs.push(cosine(embeds[i], embeds[j]));
  const same = pairs.reduce((a, b) => a + b, 0) / pairs.length;
  const low = quantile(pairs, 0.1);
  const threshold = Math.max(0.5, Math.min(0.97, low - 0.02 + shift));
  const pass = embeds.filter((e, i) => personScore(e, embeds.filter((_, j) => j !== i)) >= threshold).length;
  return { same, low, threshold, selfPass: pass / embeds.length };
}

export interface Match {
  id: string;
  name: string;
  score: number;
}

/** Who a face is: the best person when they reach their bar and lead the next person by `margin`; else null. */
export function match(probe: number[], people: Person[], shift = 0, margin = 0.02): { best: Match | null; scores: Match[] } {
  const scores = people.map((p) => ({ id: p.id, name: p.name, score: personScore(probe, p.embeds) })).sort((a, b) => b.score - a.score);
  const top = scores[0];
  const p = top ? people.find((x) => x.id === top.id) : undefined;
  const ok = !!top && !!p && top.score >= p.threshold + shift && (scores.length < 2 || top.score - scores[1].score >= margin);
  return { best: ok ? top : null, scores };
}

/** With two or more people: the share of all setup pictures whose nearest person (leaving that picture out) is
 *  the right one, and the average likeness between different people (lower is better). Null with fewer than two. */
export function separation(people: Person[]): { apart: number; cross: number } | null {
  const ppl = people.filter((p) => p.embeds.length >= 2);
  if (ppl.length < 2) return null;
  let right = 0;
  let n = 0;
  for (const p of ppl) {
    p.embeds.forEach((e, i) => {
      const own = personScore(e, p.embeds.filter((_, j) => j !== i));
      const other = Math.max(...ppl.filter((q) => q !== p).map((q) => personScore(e, q.embeds)));
      if (own > other) right++;
      n++;
    });
  }
  const cross: number[] = [];
  for (let a = 0; a < ppl.length; a++) for (let b = a + 1; b < ppl.length; b++) for (const e of ppl[a].embeds) for (const f of ppl[b].embeds) cross.push(cosine(e, f));
  return { apart: n ? right / n : 0, cross: cross.reduce((x, y) => x + y, 0) / Math.max(1, cross.length) };
}

/** A plain-words verdict for the setup screen (honest: a generic picture model, not a security lock). */
export function verdict(q: Quality | null): string {
  if (!q) return "Take a few more pictures to measure it.";
  if (q.selfPass < 0.7) return "Weak: your own pictures don't match each other well. Try better light and face the camera.";
  if (q.same > 0.97) return "Your pictures are nearly identical: turn your head a little between them so it learns more angles.";
  return q.selfPass >= 0.9 ? "Good: your pictures match each other well." : "Fair: it should know you most of the time.";
}

/** Rounds an embedding for storage (4 decimals keeps it accurate and the saved data small). */
export const compact = (v: number[]) => v.map((x) => Math.round(x * 10000) / 10000);

/** A safe id for a new person ("Sam" → "sam", "sam-2" when taken). */
export function personId(name: string, taken: string[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 20) || "person";
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}-${i}`;
  return id;
}

/** The part of the picture to embed for a face box: a little bigger than the box (forehead and chin), kept inside
 *  the picture. Null when the face is too small to be worth reading. */
export function cropOf(b: { x: number; y: number; w: number; h: number }, grow = 0.25): { left: number; top: number; right: number; bottom: number } | null {
  if (b.w < 0.04 || b.h < 0.04) return null;
  const c = (v: number) => Math.max(0, Math.min(1, v));
  const r = { left: c(b.x - (b.w * grow) / 2), top: c(b.y - (b.h * grow) / 2), right: c(b.x + b.w * (1 + grow / 2)), bottom: c(b.y + b.h * (1 + grow / 2)) };
  return r.right - r.left > 0.03 && r.bottom - r.top > 0.03 ? r : null;
}
