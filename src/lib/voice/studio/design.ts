// Voice Studio: designing a new voice (tests: tests/ui/voiceStudioDesign.test.mjs).
// Words ("gruff old pirate, deep, slow, raspy") or sliders → VoiceParams → a Kokoro blend + pitch, roughness,
// speed and effects. The backend speaks a reference clip with that recipe, and Orpheus copies the clip, so the
// new voice is original (made from blended synthetic voices, never from a real person).
import { normalizeWeights, type Mix } from "./blend.ts";

export type Gender = "female" | "male" | "neutral";
export type Accent = "us" | "gb";
/** Character effects and rooms (ffmpeg presets in src-tauri/src/voice_studio/effects.rs). */
export const EFFECT_IDS = ["robot", "radio", "phone", "monster", "small_creature", "cave", "megaphone", "small_room", "hall", "outdoors", "helmet"] as const;
export type EffectId = (typeof EFFECT_IDS)[number];

export interface VoiceParams {
  gender: Gender;
  /** 0 child … 1 elderly. */
  age: number;
  /** -1 very deep … 1 very high. */
  pitch: number;
  accent: Accent;
  /** 0 calm … 1 very energetic. */
  energy: number;
  /** 0 smooth … 1 gravelly. */
  roughness: number;
  /** 0.7 … 1.3. */
  speed: number;
  effects: EffectId[];
}

export const DEFAULT_PARAMS: VoiceParams = { gender: "male", age: 0.45, pitch: 0, accent: "us", energy: 0.5, roughness: 0.1, speed: 1, effects: [] };

export const RANGES: Record<"age" | "pitch" | "energy" | "roughness" | "speed", [number, number]> = {
  age: [0, 1], pitch: [-1, 1], energy: [0, 1], roughness: [0, 1], speed: [0.7, 1.3],
};

/**
 * Kokoro v1.0 English voices: rough traits used to pick blends. These are listening estimates (not
 * published data): age 0–1, pitch -1–1, energy 0–1, rough 0–1.
 */
export const KOKORO_TRAITS: Record<string, { gender: "female" | "male"; accent: Accent; age: number; pitch: number; energy: number; rough: number }> = {
  af_alloy: { gender: "female", accent: "us", age: 0.45, pitch: 0, energy: 0.5, rough: 0.1 },
  af_aoede: { gender: "female", accent: "us", age: 0.35, pitch: 0.2, energy: 0.6, rough: 0.05 },
  af_bella: { gender: "female", accent: "us", age: 0.4, pitch: 0.1, energy: 0.7, rough: 0.05 },
  af_heart: { gender: "female", accent: "us", age: 0.35, pitch: 0.15, energy: 0.6, rough: 0.05 },
  af_jessica: { gender: "female", accent: "us", age: 0.3, pitch: 0.2, energy: 0.6, rough: 0.1 },
  af_kore: { gender: "female", accent: "us", age: 0.5, pitch: -0.2, energy: 0.4, rough: 0.15 },
  af_nicole: { gender: "female", accent: "us", age: 0.4, pitch: 0, energy: 0.2, rough: 0.2 },
  af_nova: { gender: "female", accent: "us", age: 0.3, pitch: 0.3, energy: 0.65, rough: 0.05 },
  af_river: { gender: "female", accent: "us", age: 0.45, pitch: -0.1, energy: 0.35, rough: 0.1 },
  af_sarah: { gender: "female", accent: "us", age: 0.45, pitch: 0.05, energy: 0.5, rough: 0.1 },
  af_sky: { gender: "female", accent: "us", age: 0.25, pitch: 0.45, energy: 0.6, rough: 0.05 },
  am_adam: { gender: "male", accent: "us", age: 0.5, pitch: -0.3, energy: 0.5, rough: 0.2 },
  am_echo: { gender: "male", accent: "us", age: 0.4, pitch: 0, energy: 0.5, rough: 0.1 },
  am_eric: { gender: "male", accent: "us", age: 0.45, pitch: -0.1, energy: 0.5, rough: 0.15 },
  am_fenrir: { gender: "male", accent: "us", age: 0.5, pitch: -0.5, energy: 0.6, rough: 0.5 },
  am_liam: { gender: "male", accent: "us", age: 0.25, pitch: 0.1, energy: 0.6, rough: 0.05 },
  am_michael: { gender: "male", accent: "us", age: 0.55, pitch: -0.4, energy: 0.5, rough: 0.2 },
  am_onyx: { gender: "male", accent: "us", age: 0.65, pitch: -0.7, energy: 0.4, rough: 0.35 },
  am_puck: { gender: "male", accent: "us", age: 0.3, pitch: 0.2, energy: 0.9, rough: 0.1 },
  am_santa: { gender: "male", accent: "us", age: 0.9, pitch: -0.5, energy: 0.7, rough: 0.4 },
  bf_alice: { gender: "female", accent: "gb", age: 0.45, pitch: 0, energy: 0.5, rough: 0.1 },
  bf_emma: { gender: "female", accent: "gb", age: 0.45, pitch: 0.05, energy: 0.5, rough: 0.05 },
  bf_isabella: { gender: "female", accent: "gb", age: 0.4, pitch: 0.1, energy: 0.55, rough: 0.05 },
  bf_lily: { gender: "female", accent: "gb", age: 0.3, pitch: 0.25, energy: 0.4, rough: 0.05 },
  bm_daniel: { gender: "male", accent: "gb", age: 0.45, pitch: -0.1, energy: 0.4, rough: 0.1 },
  bm_fable: { gender: "male", accent: "gb", age: 0.5, pitch: 0, energy: 0.6, rough: 0.15 },
  bm_george: { gender: "male", accent: "gb", age: 0.75, pitch: -0.6, energy: 0.4, rough: 0.3 },
  bm_lewis: { gender: "male", accent: "gb", age: 0.5, pitch: -0.3, energy: 0.5, rough: 0.2 },
};

type Rule = { re: RegExp; set: Partial<Omit<VoiceParams, "effects">>; effects?: EffectId[]; note?: string; archetype?: boolean };

/** Order matters: "very deep" before "deep". Each rule's first word that matched is reported. */
const RULES: Rule[] = [
  { re: /\b(woman|women|girl|lady|female|feminine|she|her|mother|mom|grandma|grandmother|queen|princess|witch|sister|aunt)\b/, set: { gender: "female" } },
  { re: /\b(man|men|boy|guy|gentleman|male|masculine|he|his|father|dad|grandpa|grandfather|king|prince|wizard|brother|uncle|sir)\b/, set: { gender: "male" } },
  { re: /\b(androgynous|neutral|nonbinary|non-binary|genderless|ageless)\b/, set: { gender: "neutral" } },
  { re: /\b(child|kid|little|toddler)\b/, set: { age: 0.1, pitch: 0.5 } },
  { re: /\b(young|teen|teenage|teenager|youthful)\b/, set: { age: 0.25 } },
  { re: /\b(middle-aged|middle aged|adult|mature)\b/, set: { age: 0.55 } },
  { re: /\b(old|elderly|aged|ancient|grandpa|grandma|grandfather|grandmother|wise|veteran)\b/, set: { age: 0.85 } },
  { re: /\bvery (deep|low)\b/, set: { pitch: -0.9 } },
  { re: /\b(deep|low|bass|baritone|booming|rumbling)\b/, set: { pitch: -0.6 } },
  { re: /\b(high|high-pitched|squeaky|shrill|piping|soprano)\b/, set: { pitch: 0.7 } },
  { re: /\bvery slow\b/, set: { speed: 0.75 } },
  { re: /\b(slow|slowly|drawling|drawl|measured|deliberate|unhurried)\b/, set: { speed: 0.85 } },
  { re: /\b(fast|quick|quickly|rapid|hurried|speedy|fast-talking)\b/, set: { speed: 1.15 } },
  { re: /\b(calm|soft|gentle|quiet|sleepy|tired|soothing|relaxed|mellow)\b/, set: { energy: 0.25 } },
  { re: /\b(energetic|excited|loud|hype|cheerful|bubbly|lively|enthusiastic|peppy|upbeat)\b/, set: { energy: 0.85 } },
  { re: /\b(menacing|sinister|cold|stern|serious)\b/, set: { energy: 0.45 } },
  { re: /\b(gruff|raspy|gravelly|gravel|rough|hoarse|husky|smoky|growly|croaky|scratchy)\b/, set: { roughness: 0.7 } },
  { re: /\b(smooth|silky|clear|crisp|velvety)\b/, set: { roughness: 0.05 } },
  { re: /\b(british|english|uk|posh|london|cockney|rp)\b/, set: { accent: "gb" } },
  { re: /\b(american|us|usa|southern|texan|new york)\b/, set: { accent: "us" } },
  { re: /\b(scottish|irish|welsh|australian|aussie|kiwi)\b/, set: { accent: "gb" }, note: "Kokoro has only American and British English, so the closest accent (British) is used." },
  { re: /\b(pirate|sailor|captain)\b/, set: { gender: "male", accent: "gb", roughness: 0.5 }, archetype: true },
  { re: /\b(knight|warrior|soldier|guard|blacksmith|dwarf|viking|barbarian)\b/, set: { gender: "male" }, archetype: true },
  { re: /\b(robot|robotic|android|cyborg|machine)\b/, set: {}, effects: ["robot"] },
  { re: /\b(radio|walkie-talkie|walkie|walkie talkie|intercom)\b/, set: {}, effects: ["radio"] },
  { re: /\b(phone|telephone|on the line)\b/, set: {}, effects: ["phone"] },
  { re: /\b(monster|demon|beast|ogre|troll|giant)\b/, set: { pitch: -0.7 }, effects: ["monster"] },
  { re: /\b(tiny|goblin|fairy|pixie|gnome|imp|small creature|critter|squirrel|mouse)\b/, set: { pitch: 0.6 }, effects: ["small_creature"] },
  { re: /\b(cave|cavern|echo|echoing|dungeon)\b/, set: {}, effects: ["cave"] },
  { re: /\b(megaphone|bullhorn|loudspeaker)\b/, set: {}, effects: ["megaphone"] },
  { re: /\b(helmet|space suit|spacesuit|mask)\b/, set: {}, effects: ["helmet"] },
  { re: /\b(hall|cathedral|church|throne room)\b/, set: {}, effects: ["hall"] },
];

export interface DescriptionResult {
  params: VoiceParams;
  matched: string[];
  notes: string[];
}

/** Zero-token mapping from words to settings; the local AI's answer (if any) is merged over it. */
export function parseDescription(text: string): DescriptionResult {
  const low = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, " ")} `;
  const p: VoiceParams = { ...DEFAULT_PARAMS, effects: [] };
  const matched: string[] = [];
  const notes: string[] = [];
  const explicit = new Set<keyof VoiceParams>();
  for (const r of RULES) {
    const m = r.re.exec(low);
    if (!m) continue;
    matched.push(m[1] ?? m[0].trim());
    for (const [k, v] of Object.entries(r.set) as [keyof VoiceParams, never][]) {
      if (r.archetype && explicit.has(k)) continue;
      if (r.archetype && k === "gender") notes.push(`"${m[1]}" usually means a male voice, so a male voice was picked; add "woman" for a female one.`);
      (p as unknown as Record<string, unknown>)[k] = v;
      if (!r.archetype) explicit.add(k);
    }
    for (const e of r.effects ?? []) if (!p.effects.includes(e)) p.effects.push(e);
    if (r.note && !notes.includes(r.note)) notes.push(r.note);
  }
  return { params: p, matched, notes };
}

export interface Validated {
  params: VoiceParams;
  errors: string[];
  /** Fields that were given and valid. */
  given: (keyof VoiceParams)[];
}

/** Checks any object against VoiceParams: wrong types keep the default, numbers are clamped. */
export function validateParams(raw: unknown): Validated {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const p: VoiceParams = { ...DEFAULT_PARAMS, effects: [] };
  const errors: string[] = [];
  const given: (keyof VoiceParams)[] = [];
  if ("gender" in o) {
    if (o.gender === "female" || o.gender === "male" || o.gender === "neutral") { p.gender = o.gender; given.push("gender"); }
    else errors.push(`gender must be female, male or neutral (got ${JSON.stringify(o.gender)})`);
  }
  if ("accent" in o) {
    if (o.accent === "us" || o.accent === "gb") { p.accent = o.accent; given.push("accent"); }
    else errors.push(`accent must be us or gb (got ${JSON.stringify(o.accent)})`);
  }
  for (const k of Object.keys(RANGES) as (keyof typeof RANGES)[]) {
    if (!(k in o)) continue;
    const v = o[k];
    const [lo, hi] = RANGES[k];
    if (typeof v !== "number" || !Number.isFinite(v)) { errors.push(`${k} must be a number from ${lo} to ${hi}`); continue; }
    if (v < lo || v > hi) errors.push(`${k} ${v} is outside ${lo} to ${hi}, so it was limited`);
    p[k] = Math.min(hi, Math.max(lo, v));
    given.push(k);
  }
  if ("effects" in o) {
    if (!Array.isArray(o.effects)) errors.push("effects must be a list");
    else {
      for (const e of o.effects) {
        if (typeof e === "string" && (EFFECT_IDS as readonly string[]).includes(e)) { if (!p.effects.includes(e as EffectId)) p.effects.push(e as EffectId); }
        else errors.push(`unknown effect ${JSON.stringify(e)}`);
      }
      given.push("effects");
    }
  }
  return { params: p, errors, given };
}

export function buildDesignPrompt(description: string): { system: string; user: string } {
  const system = [
    "You turn a description of a voice into settings. Reply with one JSON object only, no other text.",
    'Keys: "gender" ("female", "male" or "neutral"), "age" (0 child to 1 elderly), "pitch" (-1 very deep to 1 very high),',
    '"accent" ("us" or "gb"; use "gb" for any British Isles or Commonwealth accent), "energy" (0 calm to 1 very energetic),',
    '"roughness" (0 smooth to 1 gravelly), "speed" (0.7 slow to 1.3 fast), "effects" (a list using only these:',
    `${EFFECT_IDS.join(", ")}; usually empty).`,
    "Never base the voice on a real person, actor or famous character.",
  ].join(" ");
  return { system, user: `Voice description: ${description.slice(0, 600)}` };
}

export interface DesignAnswer {
  ok: boolean;
  params: VoiceParams;
  given: (keyof VoiceParams)[];
  errors?: string[];
}

/** Reads the local AI's answer: the first JSON object in it, validated. */
export function parseDesignAnswer(raw: string): DesignAnswer {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return { ok: false, params: { ...DEFAULT_PARAMS, effects: [] }, given: [], errors: ["No JSON in the answer."] };
  let obj: unknown;
  try {
    obj = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return { ok: false, params: { ...DEFAULT_PARAMS, effects: [] }, given: [], errors: ["The answer's JSON can't be read."] };
  }
  const v = validateParams(obj);
  return { ok: v.given.length > 0, params: v.params, given: v.given, errors: v.errors };
}

/** The keyword guess, with every valid field from the AI's answer on top. */
export function mergeParams(keyword: VoiceParams, ai: DesignAnswer): VoiceParams {
  if (!ai.ok) return keyword;
  const out: VoiceParams = { ...keyword, effects: [...keyword.effects] };
  for (const k of ai.given) (out as unknown as Record<string, unknown>)[k] = k === "effects" ? [...ai.params.effects] : ai.params[k];
  return out;
}

const r2 = (x: number) => Math.round(x * 100) / 100;

/** The 2–3 Kokoro voices closest to the settings (4 for a neutral voice: 2 of each), weighted by closeness. */
export function paramsToBlend(p: VoiceParams): { mix: Mix; basePitch: number } {
  const dist = (t: (typeof KOKORO_TRAITS)[string]) => Math.abs(p.age - t.age) + Math.abs(p.pitch - t.pitch) + 0.7 * Math.abs(p.energy - t.energy) + 0.5 * Math.abs(p.roughness - t.rough);
  const pickFrom = (gender: "female" | "male", n: number) => {
    let list = Object.entries(KOKORO_TRAITS).filter(([, t]) => t.gender === gender && t.accent === p.accent);
    if (list.length < n) list = Object.entries(KOKORO_TRAITS).filter(([, t]) => t.gender === gender);
    return list.map(([k, t]) => ({ k, t, d: dist(t) })).sort((a, b) => a.d - b.d || a.k.localeCompare(b.k)).slice(0, n);
  };
  const groups = p.gender === "neutral" ? [pickFrom("female", 2), pickFrom("male", 2)] : [pickFrom(p.gender, 3)];
  const raw: Mix = {};
  for (const g of groups) {
    const inv = g.map((x) => 1 / (x.d + 0.15));
    const tot = inv.reduce((s, w) => s + w, 0);
    g.forEach((x, i) => (raw[x.k] = (raw[x.k] ?? 0) + inv[i] / tot / groups.length));
  }
  // Drop a third voice that adds almost nothing.
  for (const [k, w] of Object.entries(raw)) if (w < 0.08) delete raw[k];
  const mix = normalizeWeights(raw);
  const basePitch = Object.entries(mix).reduce((s, [k, w]) => s + KOKORO_TRAITS[k].pitch * w, 0);
  return { mix, basePitch };
}

export interface DesignRecipe {
  mix: Mix;
  /** Lexicon for Kokoro: British voices read British spelling. */
  lang: Accent;
  speed: number;
  /** Pitch shift after Kokoro (ffmpeg), -6 … 6. */
  pitchSemitones: number;
  roughness: number;
  effects: EffectId[];
}

export function paramsToRecipe(p: VoiceParams): DesignRecipe {
  const { mix, basePitch } = paramsToBlend(p);
  const semis = Math.max(-6, Math.min(6, Math.round((p.pitch - basePitch) * 5 * 10) / 10));
  return { mix, lang: p.accent, speed: r2(p.speed), pitchSemitones: semis, roughness: r2(p.roughness), effects: [...p.effects] };
}

/** Original sentences for reference clips (about ten seconds each). */
const REFERENCE: Record<"calm" | "middle" | "lively", string> = {
  calm: "The lamps along the harbor were already lit when I came down the hill. I stopped for a moment to listen to the water, and then I walked on, slowly, toward the old stone bridge.",
  middle: "I packed the map, the lantern and two days of bread before the sun came up. If the weather holds, we should reach the river crossing by noon and the village before dark.",
  lively: "Come on, we have to hurry! The gates open in ten minutes, the whole town is already out there, and I am not missing the first show of the season for anything!",
};

export function referenceText(p: VoiceParams): string {
  return p.energy < 0.35 ? REFERENCE.calm : p.energy > 0.7 ? REFERENCE.lively : REFERENCE.middle;
}

/** "Old Pirate!" → "old-pirate", made unique against ids you already have. */
export function uniqueVoiceId(name: string, existing: string[]): string {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 34).replace(/-+$/, "") || "voice";
  const taken = new Set(existing.map((e) => e.toLowerCase()));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${Date.now() % 100000}`;
}
