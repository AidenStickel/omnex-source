// Model slots (tests: tests/ui/modelSlots.test.mjs): the shapes the Rust side sends (src-tauri/src/model_slots)
// and the small pure helpers the Models section, the quick switcher and voice share. No browser APIs here.

export type SlotKey = "thinking" | "hearing" | "speaking" | "wake" | "liveWords" | "fastVoice" | "eyes";
export type FitColor = "green" | "yellow" | "red";
export type Place = "gpu" | "partial" | "cpu" | "none";

export const SLOTS: { key: SlotKey; label: string; hint: string }[] = [
  { key: "thinking", label: "Thinking", hint: "Commands and planning" },
  { key: "hearing", label: "Hearing", hint: "Speech to text" },
  { key: "speaking", label: "Speaking", hint: "The main voice" },
  { key: "wake", label: "Wake word", hint: "Hears “Hey Omnex”" },
  { key: "liveWords", label: "Live words", hint: "Words while you talk" },
  { key: "fastVoice", label: "Fast voice", hint: "Short replies" },
  { key: "eyes", label: "Eyes", hint: "Pictures and the screen" },
];

export interface Ratings { accuracy: number; speed: number; quality: number; overall: number }
export interface SlotModel {
  id: string;
  slot: SlotKey | null;
  name: string;
  source: "omnex" | "lmstudio" | "ollama" | "huggingface";
  runtime: string;
  reference: string;
  sizeMb: number;
  vramMb: number;
  ramMb: number;
  license: string;
  ratings: Ratings;
  note: string;
  installed: boolean;
  loaded: boolean;
  discovered: boolean;
}
export interface Fit { color: FitColor; label: string; place: Place }
export interface Rec { model: SlotModel; fit: Fit; estMs: number; measured: boolean; score: number; reason: string; current: boolean }
export interface PlanRow { slot: SlotKey | null; model: string; place: Place; gpuPct: number; vramMb: number; reason: string }
export interface Plan { cardMb: number; othersMb: number; budgetMb: number; freeAfterMb: number; rows: PlanRow[]; summary: string }
export interface ModelSettings { context?: number | null; gpuLayers?: number | null; gpuPct?: number | null; threads?: number | null; quant?: string | null }
export interface TestResult { model: string; passed: number; total: number; ms: number; error?: string | null; skipped: boolean; notes: string[] }
export interface SwitchReport { slot: SlotKey | null; from?: string | null; to: string; before?: TestResult | null; after: TestResult; verdict: "better" | "same" | "worse" | "failed" | "untested"; applied: boolean; needsConfirm: boolean; message: string; at: number }
export interface SlotView { slot: SlotKey; label: string; main?: SlotModel | null; backup?: SlotModel | null; previous?: SlotModel | null; onBackup: boolean; note?: string | null; row: PlanRow; autoSettings: ModelSettings; settings: ModelSettings; last?: SwitchReport | null; recs: Rec[] }
export interface Preset { name: string; builtin: boolean; about: string; picks: Partial<Record<SlotKey, string>> }
export interface SlotNote { id: string; slot?: SlotKey | null; text: string; model?: string | null; at: number }
export interface Job { id: string; slot: SlotKey | null; model: string; stage: "downloading" | "checking" | "testing" | "done" | "failed"; pct: number; doneBytes: number; totalBytes: number; etaS?: number | null; line: string; report?: SwitchReport | null }
export interface SystemInfo { gpuName: string; gpuBrand: string; vramMb: number; vramUsedMb?: number | null; ramMb: number; ramFreeMb: number; cpu: string; cores: number; diskFreeMb: number; modelsDrive: string; accel: { cuda: boolean; vulkan: boolean; rocm: boolean; metal: boolean }; lmstudioUp: boolean; ollamaUp: boolean; gameMode: boolean; notes: string[] }
export interface Board { system: SystemInfo; slots: SlotView[]; plan: Plan; priority: SlotKey[]; presets: Preset[]; activePreset?: string | null; notes: SlotNote[]; auto: { onFailure: boolean; gameMode: boolean; byDifficulty: boolean }; game: boolean; catalogVersion: number; catalogUpdated: string; basis: string; jobs: Job[] }
export interface Offer { model: string; name: string; sizeMb: number; source: string; dest: string; freeMb: number; enoughSpace: boolean; question: string }

export const slotLabel = (k: SlotKey | null | undefined) => SLOTS.find((s) => s.key === k)?.label ?? "Model";

const SLOT_WORDS: [RegExp, SlotKey][] = [
  [/^(fast|quick|short) (voice|replies|reply voice)$/, "fastVoice"],
  [/^(live|streaming) (words|captions|transcript|text)$/, "liveWords"],
  [/^wake( word| phrase)?$/, "wake"],
  [/^(thinking|brain|commands?|planning|planner|thinker|ai)$/, "thinking"],
  [/^(hearing|ears|listening|speech to text|transcription|speech recognition|recognizer)$/, "hearing"],
  // Not plain "voice": "change the voice to …" belongs to the voice library.
  [/^(speaking|talking|main voice|speaking voice|text to speech|tts)$/, "speaking"],
  [/^(eyes|vision|seeing|pictures|screen reading)$/, "eyes"],
];

/** "hearing", "the brain", "live captions", "fast voice" → a slot (null when it isn't one). */
export function parseSlot(said: string): SlotKey | null {
  const w = said.toLowerCase().replace(/^(the|my|your) /, "").replace(/ (model|slot)$/, "").trim();
  for (const [re, key] of SLOT_WORDS) if (re.test(w)) return key;
  return null;
}

/** Words for matching: lowercase, letters and digits, "30 b" → "30b". */
export function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(\d+) (b|m|billion)\b/g, (_m, n: string, u: string) => `${n}${u === "billion" ? "b" : u}`)
    .split(" ")
    .filter(Boolean);
}

/** The model a spoken name means ("qwen 30b", "whisper turbo", "kokoro george"), best match first. */
export function resolveModel(query: string, recs: Rec[]): Rec | null {
  const q = tokens(query).filter((t) => !["the", "model", "a", "an"].includes(t));
  if (!q.length) return null;
  let best: { r: Rec; s: number } | null = null;
  for (const r of recs) {
    const mt = tokens(`${r.model.name} ${r.model.reference}`);
    const hit = q.filter((t) => mt.some((m) => m === t || (m.startsWith(t) && t.length >= 3))).length;
    const s = hit / q.length - mt.length * 0.001;
    if (hit > 0 && s >= 0.66 && (!best || s > best.s)) best = { r, s };
  }
  return best?.r ?? null;
}

/** "use the faster hearing model": quicker than the current one and not red; the best scored of those. */
export function fasterModel(recs: Rec[]): Rec | null {
  const cur = recs.find((r) => r.current);
  const pool = recs.filter((r) => !r.current && r.fit.color !== "red" && (!cur || r.estMs < cur.estMs));
  return pool.sort((a, b) => a.estMs - b.estMs || b.score - a.score)[0] ?? null;
}

/** "use the better hearing model": the top ranked one when it beats the current one. */
export function betterModel(recs: Rec[]): Rec | null {
  const cur = recs.find((r) => r.current);
  const top = recs.filter((r) => !r.current && r.fit.color !== "red").sort((a, b) => b.score - a.score)[0];
  return top && (!cur || top.score > cur.score) ? top : null;
}

export const ms = (n: number) => (n <= 0 ? "—" : n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(1)} s`);
export const size = (mb: number) => (mb <= 0 ? "—" : mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb} MB`);

/** "[######----] 60% · about 2 min left" (the owner's progress style). */
export function progressText(pct: number, etaS?: number | null): string {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  const filled = Math.round(p / 10);
  const bar = `[${"#".repeat(filled)}${"-".repeat(10 - filled)}] ${p}%`;
  if (etaS === null || etaS === undefined) return bar;
  if (etaS <= 0) return `${bar} · almost done`;
  return `${bar} · about ${etaS < 90 ? `${etaS} s` : `${Math.round(etaS / 60)} min`} left`;
}

/** Before → after for a switch report, in one line. */
export function beforeAfter(r: SwitchReport): string {
  const line = (t?: TestResult | null) => (!t ? "—" : t.skipped ? "not tested" : t.error ? "failed" : `${t.passed}/${t.total} right, ${ms(t.ms)}`);
  return r.before ? `Before: ${line(r.before)} → After: ${line(r.after)}` : `Test: ${line(r.after)}`;
}

export const PLACE_LABEL: Record<Place, string> = { gpu: "Card", partial: "Card + memory", cpu: "Processor", none: "Won't run" };
