// Argus JARVIS brain, Task 2: which abilities the model sees for one request. A small local model chooses best from a
// short list, so each request gets an always-on core set plus the abilities closest to what was said: by meaning
// (nomic-embed vectors, when the meaning model is running) and by plain words (each ability's own words, name and
// description), which also works with no model at all. Pure. Tests: tests/ui/brainLoop.test.mjs, brainRouting.test.mjs.
import type { Ability } from "./abilities.ts";

/** Always offered: the everyday things, the ways to ask, remember, look up and undo, and the screen. */
export const CORE = ["open_app", "close_app", "change_volume", "set_volume", "media_control", "play_music", "set_timer", "set_reminder", "open_website", "web_search", "remember", "recall", "search_my_stuff", "wiki_lookup", "ask_owner", "undo_last", "whats_new", "pc_status", "weather", "open_omnex_page",
  // Part 2: the screen, for anything no other ability covers (always in the fixed list, in this order).
  "screen_elements", "click_element", "type_text", "press_keys", "look_at_screen"];
export const PICK_MAX = 35;

/** The same abilities, in the same order, for every request: the core set, then the rest of the registry in its own
 *  order, up to `max`. A list that changes per request makes Ollama re-read it: ~18 s on the owner's 8 GB card,
 *  against 0.3 s when it stays the same (measured 2026-12-28). Other abilities are offered in the note (likelyNote). */
export function stableAbilities(all: Ability[], without?: Set<string>, max = PICK_MAX): Ability[] {
  const core = CORE.map((n) => all.find((a) => a.name === n)).filter((a): a is Ability => !!a && !without?.has(a.name));
  const have = new Set(core.map((a) => a.name));
  return [...core, ...all.filter((a) => !have.has(a.name) && !without?.has(a.name))].slice(0, max);
}

/** A short note naming the best-matching abilities that aren't in the fixed list, with their inputs, so the model can
 *  still call them by name (the loop finds any real ability in the whole registry). */
export function likelyNote(said: string, all: Ability[], offered: Ability[], o: PickOpts = {}, n = 6): string {
  const have = new Set(offered.map((a) => a.name));
  const extra = pickAbilities(said, all, { ...o, core: [] }).filter((a) => !have.has(a.name)).slice(0, n);
  if (!extra.length) return "";
  const sig = (a: Ability) => {
    const p = (a.params as { properties?: Record<string, { type?: string }> }).properties ?? {};
    return `${a.name}(${Object.entries(p).map(([k, v]) => `${k}: ${v.type ?? "any"}`).join(", ")})`;
  };
  return `Other abilities you can call by name for this request: ${extra.map((a) => `${sig(a)}: ${a.description}`).join("; ")}`;
}

/** Lowercase words, apostrophes dropped ("what's" → "whats"). */
export const norm = (t: string) => t.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9%.]+/g, " ").replace(/\s+/g, " ").trim();
const SMALL = new Set("a an the to of in on at for and or is are be it its this that my me i you your please can could would will just do does some any with from up down".split(" "));
const content = (t: string) => norm(t).split(" ").filter((w) => w.length > 2 && !SMALL.has(w));
const stem = (w: string) => w.replace(/(?:ing|ed|es|s)$/, "");

/** How well an ability's words match what was said (0 = not at all). */
export function wordScore(said: string, a: Ability): number {
  const n = ` ${norm(said)} `;
  let s = 0;
  for (const w of a.words ?? []) {
    const p = norm(w);
    if (p && n.includes(` ${p} `)) s += p.includes(" ") ? 3 : 2;
  }
  const said2 = new Set(content(said).map(stem));
  for (const w of a.name.split("_")) if (w.length > 2 && said2.has(stem(w))) s += 1.5;
  for (const w of new Set(content(a.description).map(stem))) if (said2.has(w)) s += 0.5;
  return s;
}

export const cosine = (a: number[], b: number[]) => {
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) (d += a[i] * b[i]), (x += a[i] * a[i]), (y += b[i] * b[i]);
  return x && y ? d / Math.sqrt(x * y) : 0;
};

/** The text an ability is embedded by (name, description and words). */
export const abilityText = (a: Ability) => `${a.name.replace(/_/g, " ")}: ${a.description} ${(a.words ?? []).join(", ")}`;

export interface PickOpts {
  /** The said sentence's meaning vector, and each ability's (by name). */
  query?: number[];
  vectors?: Map<string, number[]>;
  max?: number;
  core?: string[];
  /** Left out for this request (web lookups while knowledge is offline). */
  without?: Set<string>;
}

/** The core set, then the best matches, up to `max` (30). Best matches first among the extras. */
export function pickAbilities(said: string, all: Ability[], o: PickOpts = {}): Ability[] {
  const max = o.max ?? PICK_MAX;
  const out = (o.core ?? CORE).map((n) => all.find((a) => a.name === n)).filter((a): a is Ability => !!a && !o.without?.has(a.name));
  const have = new Set(out.map((a) => a.name));
  const scored = all
    .filter((a) => !have.has(a.name) && !o.without?.has(a.name))
    .map((a) => {
      const v = o.query && o.vectors?.get(a.name);
      return { a, s: wordScore(said, a) + (v ? Math.max(0, cosine(o.query!, v) - 0.3) * 20 : 0) };
    })
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s);
  // The best few go first, so a strong match isn't buried under the core set.
  const best = scored.slice(0, Math.max(0, max - out.length)).map((x) => x.a);
  return [...best.slice(0, 4), ...out, ...best.slice(4)].slice(0, max);
}

/** The ability a sentence most clearly means by words alone (the routing tests' deterministic picker). */
export function bestByWords(said: string, all: Ability[]): Ability | null {
  let top: Ability | null = null, s = 0;
  for (const a of all) {
    const x = wordScore(said, a);
    if (x > s) (s = x), (top = a);
  }
  return top;
}
