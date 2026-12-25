// Voice Studio: the project model and the glue between the script, voices, takes and export
// (tests: tests/ui/voiceStudioProject.test.mjs). The backend stores the project as JSON
// (src-tauri/src/voice_studio/projects.rs) and makes takes and exports from what these helpers build.
import { applyDirection, autoDelivery, clampLine, DEFAULT_LINE, prepareText, type Engine, type Expect, type LineSettings } from "./delivery.ts";
import type { DesignRecipe, EffectId } from "./design.ts";
import type { Queue } from "./queue.ts";
import { autoMap, characterNames, type MappableVoice, type ScriptLine } from "./script.ts";
import { checkTake, pickBest, type TakeCheck, type TakeMetrics, type TakeMode } from "./takes.ts";

export interface VoiceRef {
  engine: Engine;
  /** What the engine gets: "char:atlas", "clone:omnex-justin", "tara", "af_heart", a Chatterbox clip name, an ElevenLabs voice id. */
  voice: string;
  label: string;
  /** Kokoro recipe (designed voices), for fast Kokoro drafts of an Orpheus voice. */
  recipe?: DesignRecipe;
}

export interface Character {
  name: string;
  voice?: VoiceRef;
  effects: EffectId[];
}

export interface Take {
  id: string;
  file: string;
  seconds: number;
  metrics: TakeMetrics;
  check: TakeCheck;
  engine: string;
  voice: string;
  createdAt: number;
}

export interface Line extends ScriptLine {
  settings: LineSettings;
  /** "auto": Automatic delivery from the text; "manual": sliders, tags and the direction note. */
  mode: "manual" | "auto";
  /** Overrides the character's engine for this line. */
  engine?: Engine;
  takes: Take[];
  chosen?: string;
}

export interface ExportPrefs {
  target: "default" | "folder" | "godot";
  folder: string;
  godotProject: string;
  godotDir: string;
  format: "wav" | "mp3" | "ogg";
  subtitles: "none" | "srt" | "vtt" | "both";
  level: boolean;
  levelLufs: number;
  denoise: boolean;
  fadeIn: number;
  fadeOut: number;
  combined: boolean;
  gap: number;
  music: string;
  musicDb: number;
}

export interface Project {
  version: 1;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** Default engine (Orpheus unless picked otherwise). */
  engine: Engine;
  takeMode: TakeMode;
  takeCount: number;
  characters: Character[];
  lines: Line[];
  nextLine: number;
  queue?: Queue;
  export: ExportPrefs;
}

export const DEFAULT_EXPORT: ExportPrefs = {
  target: "default", folder: "", godotProject: "", godotDir: "res://audio/dialogue", format: "wav", subtitles: "none",
  level: true, levelLufs: -16, denoise: false, fadeIn: 0, fadeOut: 0, combined: false, gap: 0.4, music: "", musicDb: -14,
};

export function newProject(id: string, name: string, now: number): Project {
  return { version: 1, id, name: name.trim() || id, createdAt: now, updatedAt: now, engine: "orpheus", takeMode: "pick", takeCount: 3, characters: [], lines: [], nextLine: 1, export: { ...DEFAULT_EXPORT } };
}

/** Fills in anything an older or hand-edited project file lacks. */
export function normalizeProject(raw: unknown): Project | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Partial<Project>;
  if (typeof o.id !== "string" || !o.id) return null;
  const p = newProject(o.id, typeof o.name === "string" ? o.name : o.id, typeof o.createdAt === "number" ? o.createdAt : 0);
  const lines = Array.isArray(o.lines) ? o.lines.filter((l) => l && typeof l.text === "string" && typeof l.id === "string") : [];
  return {
    ...p,
    ...o,
    version: 1,
    engine: o.engine ?? "orpheus",
    takeMode: o.takeMode === "best" ? "best" : "pick",
    takeCount: Math.max(1, Math.min(6, Number(o.takeCount) || 3)),
    characters: Array.isArray(o.characters) ? o.characters.map((c) => ({ name: String(c.name), voice: c.voice, effects: Array.isArray(c.effects) ? c.effects : [] })) : [],
    lines: lines.map((l) => ({ ...l, character: l.character || "Narrator", settings: clampLine(l.settings ?? {}), mode: l.mode === "auto" ? "auto" : "manual", takes: Array.isArray(l.takes) ? l.takes : [] })),
    nextLine: Math.max(Number(o.nextLine) || 1, lines.length + 1),
    export: { ...DEFAULT_EXPORT, ...(o.export ?? {}) },
  };
}

/** Adds imported or typed lines (new ids, never reused) and any new characters. */
export function addLines(p: Project, lines: ScriptLine[], now: number): Project {
  let n = p.nextLine;
  const added: Line[] = lines.map((l) => ({ ...l, id: `l${n++}`, settings: { ...DEFAULT_LINE }, mode: l.direction ? "manual" : "auto", takes: [] }));
  return syncCharacters({ ...p, lines: [...p.lines, ...added], nextLine: n, updatedAt: now });
}

export function syncCharacters(p: Project): Project {
  const have = new Set(p.characters.map((c) => c.name.toLowerCase()));
  const extra = characterNames(p.lines).filter((n) => !have.has(n.toLowerCase())).map((name) => ({ name, effects: [] as EffectId[] }));
  return extra.length ? { ...p, characters: [...p.characters, ...extra] } : p;
}

export interface VoiceOption extends MappableVoice {
  key: string;
  engine: Engine;
  voice: string;
  name: string;
  group: string;
  styles: string[];
  gender?: string;
  description?: string;
  recipe?: DesignRecipe;
  /** Original (designed) or your own voice. */
  source?: string;
}

export interface StudioInfo {
  kokoro: boolean;
  kokoroVoices: string[];
  orpheus: boolean;
  orpheusFt: boolean;
  chatterbox: boolean;
  orpheusVoices: unknown;
  chatterboxVoices: string[];
}

type LibEntry = { id?: string; name?: string; gender?: string; styles?: unknown; description?: string; source?: string; design?: { kokoro_mix?: Record<string, number>; kokoro_speed?: number; pitch_semitones?: number; roughness?: number; effects?: string[]; lang?: string } };

const FT = ["tara", "leah", "jess", "leo", "dan", "mia", "zac", "zoe"];
const title = (s: string) => s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

function recipeOf(d: LibEntry["design"]): DesignRecipe | undefined {
  if (!d?.kokoro_mix || typeof d.kokoro_mix !== "object") return undefined;
  return { mix: d.kokoro_mix, lang: d.lang === "gb" ? "gb" : "us", speed: d.kokoro_speed ?? 1, pitchSemitones: d.pitch_semitones ?? 0, roughness: d.roughness ?? 0, effects: (d.effects ?? []) as EffectId[] };
}

/** Every voice the studio can use: library characters and clones (Orpheus), Orpheus's own voices, Kokoro and Chatterbox. */
export function voiceOptions(info: StudioInfo, library: unknown, eleven: { voiceId: string; name: string }[] = []): VoiceOption[] {
  const out: VoiceOption[] = [];
  const seen = new Set<string>();
  const add = (v: VoiceOption) => { if (!seen.has(v.key)) { seen.add(v.key); out.push(v); } };
  const libList: LibEntry[] = Array.isArray(library) ? library : Array.isArray((library as { voices?: unknown })?.voices) ? (library as { voices: LibEntry[] }).voices : [];
  for (const e of libList) {
    if (!e.id || /celebrity|actor|impersonation|soundalike/i.test(e.source ?? "")) continue;
    const styles = Array.isArray(e.styles) ? e.styles.map(String) : [];
    add({ key: `orpheus:char:${e.id}`, engine: "orpheus", voice: `char:${e.id}`, name: e.name || title(e.id), group: e.source === "own" ? "Your voices" : "Voice Library", styles, gender: e.gender, description: e.description, recipe: recipeOf(e.design), source: e.source });
  }
  const ov = (info.orpheusVoices ?? {}) as { clone_voices?: unknown; voices?: unknown };
  for (const c of Array.isArray(ov.clone_voices) ? ov.clone_voices : []) {
    if (typeof c !== "string") continue;
    const name = c === "clone:omnex-justin" ? "Justin (main)" : title(c.slice(6));
    add({ key: `orpheus:${c}`, engine: "orpheus", voice: c, name, group: "Cloned voices", styles: c === "clone:omnex-justin" ? ["main", "british"] : [] });
  }
  if (info.orpheusFt) for (const v of FT) add({ key: `orpheus:${v}`, engine: "orpheus", voice: v, name: title(v), group: "Orpheus voices", styles: [] });
  if (info.kokoro) for (const v of info.kokoroVoices) add({ key: `kokoro:${v}`, engine: "kokoro", voice: v, name: title(v.slice(3)), group: "Kokoro (fast)", styles: [v.startsWith("b") ? "british" : "american"], gender: v[1] === "f" ? "female" : "male", recipe: { mix: { [v]: 1 }, lang: v.startsWith("b") ? "gb" : "us", speed: 1, pitchSemitones: 0, roughness: 0, effects: [] } });
  for (const v of info.chatterboxVoices) if (v !== "default") add({ key: `chatterbox:${v}`, engine: "chatterbox", voice: v, name: title(v), group: "Chatterbox (copies a clip)", styles: [] });
  // Only listed when ElevenLabs is connected; every take with these costs money.
  for (const v of eleven) add({ key: `elevenlabs:${v.voiceId}`, engine: "elevenlabs", voice: v.voiceId, name: v.name, group: "ElevenLabs (costs money)", styles: [] });
  return out;
}

export const MAIN_VOICE: VoiceRef = { engine: "orpheus", voice: "clone:omnex-justin", label: "Justin (main)" };

/** Maps unmapped characters to voices (same name, then role words). */
export function autoMapCharacters(p: Project, voices: VoiceOption[]): Project {
  const existing: Record<string, string> = {};
  for (const c of p.characters) if (c.voice) existing[c.name] = `${c.voice.engine}:${c.voice.voice}`;
  const map = autoMap(p.characters.map((c) => c.name), voices, existing);
  return { ...p, characters: p.characters.map((c) => {
    if (c.voice) return c;
    const v = voices.find((x) => x.key === map[c.name]);
    return v ? { ...c, voice: { engine: v.engine, voice: v.voice, label: v.name, recipe: v.recipe } } : c;
  }) };
}

export interface TakeRequest {
  project: string;
  lineId: string;
  takeNo: number;
  engine: Engine;
  voice: string;
  text: string;
  recipe?: DesignRecipe;
  speed: number;
  pitch: number;
  energy: number;
  pauseBefore: number;
  pauseAfter: number;
  effects: string[];
}

export interface Prepared {
  req: TakeRequest;
  expect: Expect;
  /** The text with tags, before the engine's cleanup (for the auto-check's length estimate). */
  spoken: string;
  settings: LineSettings;
}

/**
 * What to ask the backend for one take. `draft` speaks with Kokoro (instant) using the voice's recipe when it
 * has one. Engine: draft → the line's → the character's → the project's.
 */
export function prepareTake(p: Project, line: Line, takeNo: number, draft = false): Prepared | { error: string } {
  const ch = p.characters.find((c) => c.name.toLowerCase() === line.character.toLowerCase());
  const ref = ch?.voice ?? (p.engine === "orpheus" ? MAIN_VOICE : undefined);
  if (!ref) return { error: `Pick a voice for ${line.character} first.` };
  let engine: Engine = line.engine ?? ref.engine ?? p.engine;
  let voice = ref.voice;
  let recipe = ref.recipe;
  if (draft) {
    if (!recipe && ref.engine !== "kokoro") return { error: `${ref.label} has no Kokoro recipe, so it can't be drafted. Use Orpheus for this voice.` };
    engine = "kokoro";
    if (ref.engine === "kokoro") recipe = undefined;
  }
  if (engine === "kokoro" && ref.engine !== "kokoro" && !recipe) return { error: `${ref.label} can't be spoken by Kokoro.` };
  const ENGINE_NAME: Record<string, string> = { orpheus: "Orpheus", kokoro: "Kokoro", chatterbox: "Chatterbox", elevenlabs: "ElevenLabs" };
  if (engine !== ref.engine && engine !== "kokoro") return { error: `${ref.label} is a${ref.engine === "orpheus" ? "n" : ""} ${ENGINE_NAME[ref.engine]} voice. Pick a${engine === "orpheus" || engine === "elevenlabs" ? "n" : ""} ${ENGINE_NAME[engine]} voice for ${line.character}, or use the character's engine.` };
  if (engine === "kokoro" && ref.engine === "kokoro") recipe = undefined;
  if (engine !== "kokoro") recipe = undefined;
  const d = line.mode === "auto" ? autoDelivery(line.text) : applyDirection(line.text, line.direction, line.settings);
  const settings = line.mode === "auto" ? { ...d.settings, pitch: line.settings.pitch } : d.settings;
  const text = prepareText(d.text, engine);
  if (!text) return { error: "The line has no words to say." };
  return {
    req: { project: p.id, lineId: line.id, takeNo, engine, voice, text, recipe, speed: settings.speed, pitch: settings.pitch, energy: settings.energy, pauseBefore: settings.pauseBefore, pauseAfter: settings.pauseAfter, effects: ch?.effects ?? [] },
    expect: d.expect,
    spoken: d.text,
    settings,
  };
}

/** A finished take, checked against the line's delivery. */
export function makeTake(out: { file: string; metrics: TakeMetrics; gate?: { ok: boolean | null; attempts: number } }, prep: Prepared, now: number): Take {
  const metrics: TakeMetrics = { ...out.metrics, gateOk: out.gate?.ok ?? null, gateAttempts: out.gate?.attempts };
  return { id: `t${now.toString(36)}`, file: out.file, seconds: metrics.seconds, metrics, check: checkTake(metrics, { text: prep.spoken, settings: prep.settings, expect: prep.expect }), engine: prep.req.engine, voice: prep.req.voice, createdAt: now };
}

export function updateLine(p: Project, lineId: string, f: (l: Line) => Line, now: number): Project {
  return { ...p, updatedAt: now, lines: p.lines.map((l) => (l.id === lineId ? f(l) : l)) };
}

/** Copies one line's takes and pick from `from` into `cur` (everything else in `cur` stays as it is). */
export function takeLineFrom(cur: Project, from: Project, lineId: string): Project {
  const src = from.lines.find((l) => l.id === lineId);
  if (!src || !cur.lines.some((l) => l.id === lineId)) return cur;
  return updateLine(cur, lineId, (l) => ({ ...l, takes: src.takes, chosen: src.chosen ?? l.chosen }), Date.now());
}

/** The take that will be exported: the one you picked, else the best one. */
export function chosenTake(l: Line): Take | null {
  return l.takes.find((t) => t.id === l.chosen) ?? pickBest(l.takes);
}

export interface ExportLine {
  id: string;
  key?: string;
  character: string;
  text: string;
  file: string;
  seconds: number;
}

/** Lines in script order that have a take, plus how many still have none. */
export function exportList(p: Project): { lines: ExportLine[]; missing: number } {
  const lines: ExportLine[] = [];
  let missing = 0;
  for (const l of p.lines) {
    const t = chosenTake(l);
    if (!t) { missing++; continue; }
    lines.push({ id: l.id, key: l.key, character: l.character, text: l.text, file: t.file, seconds: t.seconds });
  }
  return { lines, missing };
}

/** The mixing options as the backend's Fx. */
export function mixFx(e: ExportPrefs): Record<string, unknown> {
  return { effects: [], pitch: 0, speed: 1, gainDb: 0, roughness: 0, level: e.level, levelLufs: e.levelLufs, denoise: e.denoise, fadeIn: e.fadeIn, fadeOut: e.fadeOut, pauseBefore: 0, pauseAfter: 0 };
}
