// Omnex's portable brain (src-tauri/src/brain): what Omnex learned, kept apart from any one model. These
// helpers only shape what the Brain card shows; ranking, tests, switching and encryption run in Rust.

export type Part = "memory" | "voice" | "behavior" | "skills";
export const PARTS: { id: Part; label: string }[] = [
  { id: "memory", label: "Memory and facts" },
  { id: "voice", label: "Voice commands and fixes" },
  { id: "behavior", label: "How it behaves" },
  { id: "skills", label: "Skills learned" },
];

export type Settings = { thinking: string; temperature: number | null; maxTokens?: number };
export type Tune = { settings: Settings; style: string };
export type ModelRef = { providerId: string; model: string };
export type Choice = { model: ModelRef; tune: Tune };
export type Score = { benchPassed: number; benchCounted: number; voicePassed: number; voiceCounted: number; errors: number; percent: number; seconds: number };
export type TestRow = { id: string; at: number; providerId: string; model: string; kind: string; tune: Tune; score: Score };
export type Try = { tune: Tune; score: Score | null; error: string | null };
export type Plan = { id: string; from: Choice | null; to: ModelRef; old: Score | null; tries: Try[]; best: number | null; verdict: "better" | "same" | "worse" | "untested"; offer: boolean; at: number };
export type Item = { part: Part; kind: string; key: string; text: string; weight: number; updatedAt: number; localOnly: boolean; projectId: string | null };
export type Pack = { text: string; tokens: number; budget: number; included: string[]; leftOut: number; perPart: Record<string, number> };
export type Overview = {
  parts: Record<string, [number, number]>;
  items: number;
  inChats: boolean;
  active: Choice | null;
  previous: Choice | null;
  tests: TestRow[];
  plan: Plan | null;
  running: boolean;
  finetune: { pairs: number; offer: boolean; minPairs: number; minDays: number };
};
export type Feasibility = { local: boolean; verdict: string; steps: string[] };
export type FinetuneStatus = {
  hardware: { gpu: string; brand: string; vramMb: number; ramMb: number; cuda: boolean; rocm: boolean; trainer: string | null };
  feasibility: Feasibility;
  pairs: number;
  skipped: Record<string, number>;
};
export type Restored = { memories: number; voiceCommands: number; voiceOff: number; settings: number; personas: number; rules: number; skills: number; tests: number; skipped: number };

export const modelKey = (m: ModelRef) => `${m.providerId}::${m.model}`;

/** "12 items · about 340 tokens" */
export function sizeText(count: number, tokens: number): string {
  if (!count) return "Empty";
  return `${count} ${count === 1 ? "item" : "items"} · about ${tokens.toLocaleString("en-US")} tokens`;
}

/** "71.4% · benchmark 20/28 · voice 5/6" */
export function scoreText(s: Score | null | undefined): string {
  if (!s) return "–";
  const parts = [`${s.percent.toFixed(1)}%`, `benchmark ${s.benchPassed}/${s.benchCounted}`];
  if (s.voiceCounted) parts.push(`voice ${s.voicePassed}/${s.voiceCounted}`);
  if (s.errors) parts.push(`${s.errors} no answer`);
  return parts.join(" · ");
}

/** "thinking off · temperature 0.2 · strict prompt" */
export function tuneText(t: Tune | null | undefined): string {
  if (!t) return "default settings";
  const th = t.settings?.thinking ? `thinking ${t.settings.thinking}` : "thinking: model default";
  const temp = t.settings?.temperature != null ? `temperature ${t.settings.temperature}` : null;
  const style = t.style === "strict" || t.style === "brief" ? `${t.style} prompt` : "plain prompt";
  return [th, temp, style].filter(Boolean).join(" · ");
}

/** One line under "Switch with tests". */
export function verdictLine(p: Plan): string {
  const best = p.best != null ? p.tries[p.best] : null;
  const to = p.to.model;
  if (!best?.score) return `${to} didn't finish its test. Omnex stays on the model in use.`;
  const tries = `${p.tries.length} ${p.tries.length === 1 ? "setting" : "settings"} tried`;
  if (!p.old) return `${to} scored ${best.score.percent.toFixed(1)}% (${tries}). Nothing to compare with yet.`;
  const diff = best.score.percent - p.old.percent;
  const d = `${Math.abs(diff).toFixed(1)} points`;
  if (p.verdict === "better") return `${to} is better by ${d} (${tries}). You can switch.`;
  if (p.verdict === "same") return `${to} scores the same (${tries}). You can switch.`;
  return `${to} is worse by ${d} even after tuning (${tries}). Omnex stays on ${p.from?.model.model ?? "the model in use"}.`;
}

/** The newest result of each model, newest first. */
export function latestPerModel(rows: TestRow[]): TestRow[] {
  const seen = new Set<string>();
  return [...rows].sort((a, b) => b.at - a.at).filter((r) => {
    const k = `${r.providerId}::${r.model}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Why a brain-file password can't be used yet, or null. */
export function passwordProblem(pw: string, again?: string): string | null {
  if ([...pw].length < 8) return "Use a password of at least 8 characters.";
  if (again !== undefined && pw !== again) return "The two passwords don't match.";
  return null;
}

/** Plain words for what an import brought in. */
export function restoredText(r: Restored): string {
  const bits = [
    [r.memories, "memories"], [r.voiceCommands, "voice commands"], [r.settings, "settings"], [r.personas, "personas"],
    [r.rules, "router rules"], [r.skills, "skills"], [r.tests, "test results"],
  ].filter(([n]) => (n as number) > 0).map(([n, w]) => `${n} ${w}`);
  const off = r.voiceOff ? ` ${r.voiceOff} voice ${r.voiceOff === 1 ? "command opens" : "commands open"} something from the old computer, so ${r.voiceOff === 1 ? "it is" : "they are"} switched off until you check ${r.voiceOff === 1 ? "it" : "them"}.` : "";
  return bits.length ? `Imported ${bits.join(", ")}.${off}` : "Nothing new: this computer already had everything in the file.";
}

// ---------- opening the Brain from anywhere (the Voice page links here) ----------

/** Fired to open the Brain card on the Local AI Center page. */
export const OPEN_BRAIN = "omnex:open-brain";
/** Same value as NAVIGATE in lib/api.ts (kept here so this file has no app imports). */
export const NAVIGATE_EVENT = "omnex:navigate";
const FLAG = "omnex.openBrain";

/** Opens Local AI Center and the Brain card on it. */
export function openBrain(): void {
  try {
    sessionStorage.setItem(FLAG, "1");
  } catch {
    // storage blocked: the event below still opens a card that is already on screen
  }
  window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: "models" }));
  window.dispatchEvent(new CustomEvent(OPEN_BRAIN));
}

/** True once after openBrain() (the card may mount after the event). */
export function takeOpenRequest(): boolean {
  try {
    const v = sessionStorage.getItem(FLAG) === "1";
    sessionStorage.removeItem(FLAG);
    return v;
  } catch {
    return false;
  }
}
