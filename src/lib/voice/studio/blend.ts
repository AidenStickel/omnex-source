// Voice Studio: blend weight math and mixing existing voices (tests: tests/ui/voiceStudioDesign.test.mjs).
// A "recipe" is a Kokoro mix ({bm_george: 0.5, …}) plus a speed. Kokoro voices and the voice lab's designed
// characters (library.json design.kokoro_mix) have one; cloned voices don't, so they can't be mixed.

export type Mix = Record<string, number>;
export const MAX_BLEND_VOICES = 5;

/** Positive weights only, the top 5, rounded to 3 decimals and adding up to exactly 1. */
export function normalizeWeights(m: Mix, max = MAX_BLEND_VOICES): Mix {
  const list = Object.entries(m).filter(([k, w]) => !!k && Number.isFinite(w) && w > 0).sort((a, b) => b[1] - a[1]).slice(0, max);
  const total = list.reduce((s, [, w]) => s + w, 0);
  if (!list.length || total <= 0) return {};
  // Thousandths as whole numbers, the rounding difference goes to the biggest weight.
  const units = list.map(([k, w]) => [k, Math.round((w / total) * 1000)] as [string, number]);
  const diff = 1000 - units.reduce((s, [, u]) => s + u, 0);
  units[0][1] += diff;
  const out: Mix = {};
  for (const [k, u] of units) if (u > 0) out[k] = u / 1000;
  return out;
}

export interface RecipeVoice {
  key: string;
  name: string;
  id?: string;
  engine?: string;
  design?: { kokoro_mix?: Mix; kokoro_speed?: number } | null;
}

export interface Recipe {
  mix: Mix | null;
  speed: number;
}

/** A voice's Kokoro recipe, or mix null when it has none (cloned and server voices). */
export function recipeFor(v: RecipeVoice): Recipe {
  if (v.engine === "kokoro" || v.key.startsWith("kokoro:")) {
    const id = v.id ?? v.key.slice("kokoro:".length);
    return { mix: { [id]: 1 }, speed: 1 };
  }
  const m = v.design?.kokoro_mix;
  if (m && typeof m === "object") {
    const n = normalizeWeights(m, 8);
    if (Object.keys(n).length) return { mix: n, speed: clampSpeed(v.design?.kokoro_speed ?? 1) };
  }
  return { mix: null, speed: 1 };
}

const clampSpeed = (s: number) => (Number.isFinite(s) ? Math.min(1.3, Math.max(0.7, s)) : 1);

export interface MixResult {
  ok: boolean;
  mix: Mix;
  speed: number;
  problems: string[];
}

/** Blends two or more voices with weights into one Kokoro recipe. */
export function mixRecipes(items: { voice: RecipeVoice; weight: number }[]): MixResult {
  const used = items.filter((i) => Number.isFinite(i.weight) && i.weight > 0);
  const problems: string[] = [];
  if (used.length < 2) problems.push("Pick two or more voices to mix.");
  const recipes = used.map((i) => ({ i, r: recipeFor(i.voice) }));
  for (const { i, r } of recipes) if (!r.mix) problems.push(`${i.voice.name} can't be mixed: it's a copied voice with no Kokoro recipe. Pick a Kokoro or designed voice.`);
  if (problems.length) return { ok: false, mix: {}, speed: 1, problems };
  const total = used.reduce((s, i) => s + i.weight, 0);
  const acc: Mix = {};
  let speed = 0;
  for (const { i, r } of recipes) {
    const share = i.weight / total;
    speed += r.speed * share;
    for (const [k, w] of Object.entries(r.mix!)) acc[k] = (acc[k] ?? 0) + w * share;
  }
  return { ok: true, mix: normalizeWeights(acc), speed: clampSpeed(speed), problems };
}
