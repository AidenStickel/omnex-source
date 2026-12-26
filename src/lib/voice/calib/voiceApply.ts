// Voice & command calibration: what each section learns from its samples. Pure (no browser, no Tauri): the
// voice tool (voiceTool.ts) calls these and writes the results into the existing stores (settings, the voice
// brain, the pronunciation list). Keep-only-if-better wherever it can be measured on the samples.
// Tests: tests/ui/voiceCalibrate.test.mjs.
import type { Step } from "../commands.ts";
import { checkEntry } from "../pronunciations.ts";
import { normalize, similarity } from "../text.ts";
import { addCorrection, addPhrasing, noteLearned, PHRASING_AFTER, type Brain } from "../v3/learning.ts";
import type { Decision } from "../v3/resolve.ts";
import { scoreItem, summarize, type TestRun } from "../v3/voiceTest.ts";
import { strictWake } from "../v3/wake.ts";

const sorted = (xs: number[]) => [...xs].filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
const median = (xs: number[]) => (xs.length ? sorted(xs)[Math.floor(xs.length / 2)] : 0);
const p90 = (xs: number[]) => (xs.length ? sorted(xs)[Math.min(xs.length - 1, Math.floor(xs.length * 0.9))] : 0);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);

// ---------- mic check ----------

/** The room (quiet levels), your voice (talking levels) and the boost to use (1–4, half steps). */
export function micAdvice(quiet: number[], talk: number[], gain: number): { floor: number; speech: number; ratio: number; gain: number } {
  const floor = quiet.length ? median(quiet) : 0.005;
  const speech = p90(talk);
  if (!talk.length || speech <= 0) return { floor, speech, ratio: 0, gain };
  const half = (v: number) => Math.round(v * 2) / 2;
  let next = gain;
  if (speech < 0.05) next = Math.min(4, half((gain * 0.09) / speech));
  else if (speech > 0.6) next = Math.max(1, half((gain * 0.3) / speech));
  return { floor, speech, ratio: speech / Math.max(floor, 0.001), gain: next };
}

// ---------- wake word ----------

/** One try of the wake step: what the engines heard, the phrase asked for, and whether it should wake. */
export interface WakeSample { text: string; alt?: string | null; phrase: string; wanted: boolean }

const wakes = (s: WakeSample, sens: number) => strictWake(s.text, s.phrase, sens).matched || (!!s.alt && strictWake(s.alt, s.phrase, sens).matched);

export function wakeHits(samples: WakeSample[], sens: number): { hits: number; wanted: number; falses: number; rate: number | null } {
  const yes = samples.filter((s) => s.wanted);
  const hits = yes.filter((s) => wakes(s, sens)).length;
  const falses = samples.filter((s) => !s.wanted && wakes(s, sens)).length;
  return { hits, wanted: yes.length, falses, rate: pct(hits, yes.length) };
}

/** The sensitivity (1 strict … 10 easy) that wakes for the owner's tries without waking for other talk. Kept
 *  only if it catches at least as many tries with no more false wakes; at least 3 tries are needed. */
export function chooseSensitivity(samples: WakeSample[], current: number): { value: number; before: number | null; after: number | null; kept: boolean } {
  const now = wakeHits(samples, current);
  if (now.wanted < 3) return { value: current, before: now.rate, after: now.rate, kept: false };
  const score = (s: number) => {
    const h = wakeHits(samples, s);
    return h.hits - 3 * h.falses;
  };
  let best = current;
  let bestScore = score(current);
  for (let s = 1; s <= 10; s++) {
    const sc = score(s);
    if (sc > bestScore) (best = s), (bestScore = sc);
  }
  const after = wakeHits(samples, best);
  if ((after.rate ?? 0) < (now.rate ?? 0) || after.falses > now.falses) best = current;
  const final = wakeHits(samples, best);
  return { value: best, before: now.rate, after: final.rate, kept: best !== current };
}

/** Misheard forms of the wake phrase ("hey on necks") heard at least twice and not caught at this sensitivity. */
export function learnWakeAlikes(samples: WakeSample[], phrase: string, existing: string[], sens = 4): string[] {
  const want = normalize(phrase);
  const first = want.split(" ")[0];
  const n = want.split(" ").length;
  const count = new Map<string, number>();
  for (const s of samples) {
    if (!s.wanted || normalize(s.phrase) !== want || wakes(s, sens)) continue;
    const t = normalize(s.text);
    if (!t || t.split(" ").length > n + 2 || t === want) continue;
    if (t.split(" ")[0] !== first && similarity(t, want) < 0.5) continue;
    count.set(t, (count.get(t) ?? 0) + 1);
  }
  const add = [...count].filter(([, c]) => c >= 2).map(([t]) => t);
  return [...new Set([...existing, ...add])].slice(-20);
}

// ---------- speech accuracy ----------

export interface Aligned { said: string | null; heard: string | null }

/** Word alignment (edit distance; extra heard words attach after the word before them). */
export function alignWords(said: string, heard: string): Aligned[] {
  const a = normalize(said).split(" ").filter(Boolean);
  const b = normalize(heard).split(" ").filter(Boolean);
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  const out: Aligned[] = [];
  let i = a.length;
  let j = b.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1] && d[i][j] === d[i - 1][j - 1]) out.push({ said: a[--i], heard: b[--j] });
    else if (j > 0 && d[i][j] === d[i][j - 1] + 1) out.push({ said: null, heard: b[--j] });
    else if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + 1) out.push({ said: a[--i], heard: b[--j] });
    else out.push({ said: a[--i], heard: null });
  }
  return out.reverse();
}

/** The names (app, project, custom words) the engine didn't write as one, with what it wrote instead. */
export function nameMisses(said: string, heard: string, words: string[]): { word: string; heardAs: string }[] {
  const s = normalize(said).split(" ").filter(Boolean);
  const h = ` ${normalize(heard)} `;
  const ops = alignWords(said, heard);
  const out: { word: string; heardAs: string }[] = [];
  for (const word of words) {
    const wt = normalize(word).split(" ").filter(Boolean);
    if (!wt.length || h.includes(` ${wt.join(" ")} `)) continue;
    const start = s.findIndex((_, i) => wt.every((t, k) => s[i + k] === t));
    if (start < 0) continue;
    const end = start + wt.length;
    const got: string[] = [];
    let si = 0;
    for (const op of ops) {
      if (op.said !== null) {
        const idx = si++;
        if (idx >= start && idx < end && op.heard) got.push(op.heard);
      } else if (si - 1 >= start && si - 1 < end && op.heard) got.push(op.heard);
    }
    out.push({ word, heardAs: got.join(" ") });
  }
  return out;
}

/** Respellings close to the name ("RovePlay" heard as "rove play") for the pronunciation list. */
export function pronunciationsFrom(misses: { word: string; heardAs: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of misses) {
    const n = m.heardAs.split(" ").filter(Boolean).length;
    if (!n || n > 3 || m.heardAs.toLowerCase() === m.word.toLowerCase()) continue;
    if (similarity(normalize(m.word).replace(/ /g, ""), normalize(m.heardAs).replace(/ /g, "")) < 0.6) continue;
    if (checkEntry(m.word, m.heardAs) === null) out[m.word] = m.heardAs;
  }
  return out;
}

export const MAX_PROMPT_WORDS = 60;

/** Hearing words: new ones first (they were just missed), then the earlier ones; no duplicates. */
export function mergePromptWords(existing: string[], add: string[], max = MAX_PROMPT_WORDS): string[] {
  const seen = new Set(existing.map((w) => w.toLowerCase()));
  const fresh: string[] = [];
  for (const w of add.map((x) => x.trim()).filter(Boolean)) if (!seen.has(w.toLowerCase())) (seen.add(w.toLowerCase()), fresh.push(w));
  return [...fresh, ...existing].slice(0, max);
}

/** Adds new pronunciations; the owner's own entries always win. */
export function mergePronunciations(existing: Record<string, string>, add: Record<string, string>): { words: Record<string, string>; added: string[] } {
  const words = { ...existing };
  const have = new Set(Object.keys(words).map((w) => w.toLowerCase()));
  const added: string[] = [];
  for (const [w, s] of Object.entries(add)) {
    if (have.has(w.toLowerCase()) || checkEntry(w, s) !== null) continue;
    have.add(w.toLowerCase());
    words[w] = s;
    added.push(w);
  }
  return { words, added };
}

// ---------- commands in your own words ----------

export interface CommandSample { goal: string; heard: string; learn: boolean }

const keyOf = (steps: Step[] | null) =>
  JSON.stringify((steps ?? []).map((s) => [s.action, Object.keys(s.args).sort().map((k) => [k, typeof s.args[k] === "string" ? normalize(String(s.args[k])) : s.args[k]])]));
export const sameSteps = (a: Step[] | null, b: Step[] | null) => !!a?.length && !!b?.length && keyOf(a) === keyOf(b);

/** Learns the owner's words for each goal at once (calibration is explicit teaching): a near miss of the goal's
 *  own words becomes a correction, other words a ready phrasing. Never learns over one of the owner's past
 *  commands that meant something else, nor for a goal it can't check. Accuracy before → after on the samples. */
export function learnCommands(
  brain: Brain,
  items: CommandSample[],
  o: { targetOf: (goal: string) => Step[]; decideWith: (b: Brain, text: string) => Step[] | null; now: number; testSet?: { said: string; meant: string }[] },
): { brain: Brain; learned: string[]; before: number | null; after: number | null; skipped: number } {
  let b = brain;
  const learned: string[] = [];
  let skipped = 0;
  const checkable: { item: CommandSample; target: Step[] }[] = [];
  const past = new Set((o.testSet ?? []).map((t) => normalize(t.said)));
  for (const item of items) {
    const target = o.targetOf(item.goal);
    if (!target.length) {
      skipped++;
      continue;
    }
    checkable.push({ item, target });
  }
  const right = (br: Brain) => checkable.filter((c) => c.item.heard.trim() && sameSteps(o.decideWith(br, c.item.heard), c.target)).length;
  const before = pct(right(b), checkable.length);
  for (const { item, target } of checkable) {
    const said = normalize(item.heard);
    if (!item.learn || !said || sameSteps(o.decideWith(b, item.heard), target)) continue;
    if (past.has(said)) {
      skipped++;
      continue;
    }
    const goal = normalize(item.goal);
    if (similarity(said, goal) >= 0.75) b = addCorrection(b, said, item.goal, "fix", o.now);
    else {
      b = addPhrasing(b, said, target, o.now, "watch");
      b = { ...b, phrasings: b.phrasings.map((p) => (p.said === said && !p.blocked ? { ...p, n: Math.max(p.n, PHRASING_AFTER) } : p)) };
      b = noteLearned(b, "phrasing", said, `“${said}” means “${item.goal}”`, o.now);
    }
    if (sameSteps(o.decideWith(b, item.heard), target)) learned.push(`“${said}” → ${item.goal}`);
  }
  return { brain: b, learned, before, after: pct(right(b), checkable.length), skipped };
}

// ---------- quick test ----------

export interface TestSample { said: string; heard: string; ms: number }

/** The 1-minute scorecard as a run of the voice test (same history, voice3/voicetest.json). */
export function testRunFrom(samples: TestSample[], decide: (text: string) => Decision, now: number): { run: TestRun; percent: number | null } {
  const run = summarize(samples.map((s) => scoreItem(s.said, s.heard, decide(s.heard), s.ms)), now);
  return { run, percent: pct(run.right, run.total) };
}
