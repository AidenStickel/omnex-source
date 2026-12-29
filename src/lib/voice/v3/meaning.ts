// Voice meaning ladder, rung 5: meaning-match. Every command's example phrases (built-ins, the owner's custom
// commands, learned wordings, app names, kept quiz wordings) are turned into vectors once by the embedding
// model in LM Studio (text-embedding-nomic-embed-text-v1.5, through Rust voice3_embed); a new phrase is matched
// to the closest example, so a wording nobody wrote a rule for still finds its command.
// - Rebuilt only when the example list changes (a hash), and only new phrases are embedded.
// - Kept in the voice store (kind "meanings") as int8 vectors in base64, so 3,000+ examples fit in 4 MB.
// - `second` is the closest *other* meaning, so two wordings of the same command never look like a tie.
// Loaded lazily (not in the start-up bundle). Tests: tests/ui/voiceMeaning.test.mjs.
import { invoke } from "@tauri-apps/api/core";
import { ACTIONS, matchCommand, type Step } from "../commands.ts";
import { CATALOG } from "../catalog.ts";
import type { LearnedStore } from "../learned.ts";
import type { Macro } from "../smart.ts";
import { normalize } from "../text.ts";
import { PHRASING_AFTER, type Brain } from "./learning.ts";

export type Source = "builtin" | "custom" | "learned" | "app" | "quiz";
/** `at`: when "train yourself" kept a practice wording (so "forget that" can take that run back). */
export interface Example { phrase: string; steps: Step[]; source: Source; at?: number }
export type Embed = (texts: string[]) => Promise<number[][]>;
export interface Match { best: Example; score: number; second: number; secondEx: Example | null }

/** One key per meaning: the same steps (action and arguments) are the same meaning. */
export const stepsKey = (steps: Step[]) => JSON.stringify(steps.map((s) => [s.action, Object.keys(s.args).sort().map((k) => [k, s.args[k]])]));

function fnv(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16);
}

const listHash = (ex: Example[]) => fnv(ex.map((e) => `${e.phrase}\u0001${stepsKey(e.steps)}`).join("\u0002"));

function unit(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

function toB64(bytes: Int8Array): string {
  const u = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(b64: string): Int8Array {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return new Int8Array(u.buffer);
}

export class MeaningIndex {
  private items: Example[] = [];
  private q: Int8Array = new Int8Array(0);
  private scale: number[] = [];
  private dims = 0;
  private hash = "";

  get size() {
    return this.items.length;
  }

  /** An example with this meaning key (stepsKey), for the owner's small model's answer. */
  exampleFor(key: string): Example | null {
    return this.items.find((e) => stepsKey(e.steps) === key) ?? null;
  }

  /** Every example (for training the small model). */
  examples(): Example[] {
    return this.items.slice();
  }

  /** The stored vector of example i, as numbers (for training). */
  vector(i: number): number[] {
    return Array.from(this.q.subarray(i * this.dims, (i + 1) * this.dims), (x) => x * this.scale[i]);
  }

  /** True when the examples differ from the ones the index was built from. */
  needsBuild(ex: Example[]): boolean {
    return listHash(ex) !== this.hash;
  }

  /** Embeds the phrases it doesn't have yet and rebuilds the index. */
  async build(ex: Example[], embed: Embed): Promise<void> {
    const have = new Map<string, { q: Int8Array; scale: number }>();
    this.items.forEach((e, i) => have.set(e.phrase, { q: this.q.subarray(i * this.dims, (i + 1) * this.dims), scale: this.scale[i] }));
    const todo = [...new Set(ex.map((e) => e.phrase).filter((p) => !have.has(p)))];
    const fresh = (todo.length ? await embed(todo) : []) ?? [];
    let dims = this.dims;
    todo.forEach((p, i) => {
      const v = unit(fresh[i] ?? []);
      dims ||= v.length;
      if (v.length !== dims) return;
      const max = Math.max(1e-9, ...v.map(Math.abs));
      have.set(p, { q: Int8Array.from(v, (x) => Math.round((x / max) * 127)), scale: max / 127 });
    });
    const kept = ex.filter((e) => have.get(e.phrase)?.q.length === dims);
    const q = new Int8Array(kept.length * dims);
    kept.forEach((e, i) => q.set(have.get(e.phrase)!.q, i * dims));
    this.items = kept.map((e) => ({ phrase: e.phrase, steps: e.steps, source: e.source }));
    this.scale = kept.map((e) => have.get(e.phrase)!.scale);
    this.q = q;
    this.dims = dims;
    this.hash = kept.length === ex.length ? listHash(ex) : "";
  }

  /** The closest example to a phrase's vector, and the closest example with a different meaning. */
  match(vec: number[]): Match | null {
    if (!this.items.length || vec.length !== this.dims) return null;
    const v = unit(vec);
    const d = this.dims;
    const scores = this.items.map((_, i) => {
      let s = 0;
      for (let k = 0, o = i * d; k < d; k++) s += this.q[o + k] * v[k];
      return s * this.scale[i];
    });
    let bi = 0;
    scores.forEach((s, i) => s > scores[bi] && (bi = i));
    const key = stepsKey(this.items[bi].steps);
    let si = -1;
    scores.forEach((s, i) => {
      if (stepsKey(this.items[i].steps) !== key && (si < 0 || s > scores[si])) si = i;
    });
    return { best: this.items[bi], score: scores[bi], second: si < 0 ? 0 : scores[si], secondEx: si < 0 ? null : this.items[si] };
  }

  /** The k closest meanings for a vector (one row per meaning, best first), for the brain view. */
  top(vec: number[], k = 5): { ex: Example; score: number }[] {
    if (!this.items.length || vec.length !== this.dims) return [];
    const v = unit(vec);
    const d = this.dims;
    const best = new Map<string, { ex: Example; score: number }>();
    this.items.forEach((e, i) => {
      let s = 0;
      for (let j = 0, o = i * d; j < d; j++) s += this.q[o + j] * v[j];
      s *= this.scale[i];
      const key = stepsKey(e.steps);
      const old = best.get(key);
      if (!old || s > old.score) best.set(key, { ex: e, score: s });
    });
    return [...best.values()].sort((a, z) => z.score - a.score).slice(0, k);
  }

  toStore(): string {
    return JSON.stringify({ v: 1, hash: this.hash, dims: this.dims, items: this.items.map((e) => [e.phrase, e.steps, e.source]), scale: this.scale, q: toB64(this.q) });
  }

  static fromStore(s: string): MeaningIndex {
    const ix = new MeaningIndex();
    try {
      const j = JSON.parse(s || "{}");
      if (j.v !== 1 || !Array.isArray(j.items)) return ix;
      const q = fromB64(String(j.q ?? ""));
      if (q.length !== j.items.length * j.dims || j.scale?.length !== j.items.length) return ix;
      ix.items = j.items.map(([phrase, steps, source]: [string, Step[], Source]) => ({ phrase, steps, source }));
      ix.q = q;
      ix.scale = j.scale;
      ix.dims = j.dims;
      ix.hash = String(j.hash ?? "");
    } catch {
      // a broken store is rebuilt
    }
    return ix;
  }
}

/** Actions a guess must never reach (starting practice, forgetting): no examples, always asked. */
export const NEVER_GUESS = new Set(["voice_teach", "forget_fact"]);

/** Every example phrase Omnex knows, one per phrase (earlier sources win). */
export function examplesFrom(o: { brain: Brain; macros: Macro[]; learned: LearnedStore; apps?: string[]; quiz?: Example[] }): Example[] {
  const out = new Map<string, Example>();
  const add = (phrase: string, steps: Step[] | null, source: Source) => {
    const p = normalize(phrase);
    if (!p || !steps?.length || steps.some((s) => s.missing || NEVER_GUESS.has(s.action)) || out.has(p)) return;
    out.set(p, { phrase: p, steps: steps.map((s) => ({ action: s.action, args: { ...s.args } })), source });
  };
  const one = (t: string) => {
    const s = matchCommand(t);
    return s ? [s] : null;
  };
  for (const a of ACTIONS) for (const e of a.examples) add(e, one(e), "builtin");
  for (const c of CATALOG) for (const e of [c.example, ...c.phrases.filter((p) => !/[{}]/.test(p))]) add(e, one(e), "builtin");
  for (const m of o.macros) {
    const steps = m.commands.map(one);
    if (steps.every(Boolean)) add(m.phrase, steps.flatMap((s) => s!), "custom");
  }
  for (const p of o.brain.phrasings) if (p.n >= PHRASING_AFTER) add(p.said, p.steps, "learned");
  for (const c of o.learned.commands) if (c.on && c.status !== "suggested") for (const ph of [c.phrase, ...(c.alts ?? [])]) add(ph, c.steps, "learned");
  for (const q of o.quiz ?? []) add(q.phrase, q.steps, "quiz");
  for (const app of (o.apps ?? []).slice(0, 400)) add(`open ${app}`, [{ action: "open_app", args: { name: normalize(app) } }], "app");
  return [...out.values()];
}

/** The embedding model in LM Studio (nomic wants a task prefix). Rejects when it isn't running. */
export const embedTexts: Embed = (texts) => invoke<number[][]>("voice3_embed", { texts: texts.map((t) => `classification: ${t}`) });
