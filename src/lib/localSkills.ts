// Local AI skills: calls to the Rust side (src-tauri/src/local_skills) and the in-window events the run cards,
// the companion and the pickers share. Loaded only by lazy screens.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { isEmbeddingModel, loadModels, refreshProviders } from "./providers";

export type Weight = { heavy: boolean; score: number; reasons: string[] };
export type TestResult = { model: string; result: "yes" | "partly" | "no" | string; note: string; at: number };
export type Warning = { kind: string; label: string; file: string; line: number | null; excerpt: string; count: number };
export type LocalSkill = {
  name: string; title: string; description: string; source: string; also: string[]; dir: string; files: string[]; scripts: string[];
  tokens: number; weight: Weight; needs: string[]; missing: string[]; tags: string[]; category: string; license: string;
  enabled: boolean; trusted: boolean; favorite: boolean; allowRisky: boolean; background: string; risky: boolean; blocked: boolean;
  warnings: Warning[]; test: TestResult | null; review: string | null; hasShort: boolean; readonly: boolean; managed: boolean;
  testTask: string; testExpect: string;
};
export type Step = { ms: number; kind: string; text: string };
export type RunRec = { id: string; skill: string; model: string; source: string; variant: string; ok: boolean; ms: number; tokens: number; at: number; error: string | null; outputs: string[]; steps: Step[] };
export type ModelStat = { model: string; runs: number; ok: number; avgMs: number; avgTokens: number; lastAt: number };
export type RunReq = { id?: string; skill: string; task: string; providerId: string; model: string; source: string; conversationId?: string | null; answerOnly?: boolean; variant?: string; force?: boolean; chain?: string[]; dry?: boolean };
export type RunResult =
  | { status: "heavy"; reason: string; skill: string }
  | { status: "missing"; programs: string[]; skill: string }
  | { status: "done" | "failed"; runId: string; plan: string[]; answer: string; outputs: string[]; ms: number; tokens: number; error: string | null; skill: string };
export type Patch = Partial<{ enabled: boolean; trusted: boolean; favorite: boolean; allowRisky: boolean; background: string; tags: string[]; category: string }>;

export const ls = {
  list: () => invoke<LocalSkill[]>("local_skills_list"),
  get: (name: string) => invoke<{ skill: LocalSkill; markdown: string; body: string; short: string; notes: string | null }>("local_skill_get", { name }),
  file: (name: string, path: string) => invoke<string>("local_skill_file", { name, path }),
  set: (name: string, patch: Patch) => invoke<void>("local_skill_set", { name, patch }),
  save: (name: string, description: string, body: string, tags: string[], overwrite: boolean) => invoke<{ name: string; dir: string }>("local_skill_save", { name, description, body, tags, overwrite }),
  remove: (name: string) => invoke<void>("local_skill_delete", { name }),
  template: () => invoke<string>("local_skill_template"),
  simplify: (name: string, providerId?: string, model?: string) => invoke<string>("local_skill_simplify", { name, providerId: providerId ?? null, model: model ?? null }),
  shortSave: (name: string, text: string) => invoke<void>("local_skill_short_save", { name, text }),
  modelCheck: (providerId: string, model: string, retest = false) => invoke<{ tools: boolean; note: string; at: number }>("local_skill_model_check", { providerId, model, retest }),
  test: (name: string, providerId: string, model: string) => invoke<TestResult>("local_skill_test", { name, providerId, model }),
  review: (name: string, providerId: string, model: string) => invoke<string>("local_skill_review", { name, providerId, model }),
  starter: (force = false) => invoke<string[]>("local_skill_starter", { force }),
  stats: (name: string | null, limit = 30) => invoke<{ stats: ModelStat[]; runs: RunRec[] }>("local_skill_stats", { name, limit }),
  models: () => invoke<Record<string, { tools: boolean; note: string; at: number }>>("local_skill_models"),
  memoryClear: (name: string) => invoke<void>("local_skill_memory_clear", { name }),
  projectSet: (projectId: string, names: string[] | null) => invoke<Record<string, string[]>>("local_skill_project_set", { projectId, names }),
  projectSets: () => invoke<Record<string, string[]>>("local_skill_project_sets"),
  exportSkill: (name: string, zip: boolean) => invoke<string>("local_skill_export", { name, zip }),
  publish: (name: string, confirmed: boolean) => invoke<string>("local_skill_publish", { name, confirmed }),
  draft: (description: string, conversationId: string | null, providerId: string, model: string) => invoke<{ name: string; description: string; body: string }>("local_skill_draft", { description, conversationId, providerId, model }),
  open: (path: string) => invoke<void>("local_skill_open", { path }),
  preview: (path: string) => invoke<string>("local_skill_preview", { path }),
  run: (req: RunReq) => invoke<RunResult>("local_skill_run", { req: { id: "", conversationId: null, answerOnly: false, force: false, chain: [], dry: false, ...req } }),
  answer: (askId: string, answer: string) => invoke<void>("local_skill_answer", { askId, answer }),
  stop: (runId: string) => invoke<void>("local_skill_stop", { runId }),
};

/** What a run sends to the window (Rust `runner::EVENT`). */
export type RunEvent =
  | { runId: string; t: "step"; kind: string; text: string; ms: number; skill: string }
  | { runId: string; t: "ask"; askId: string; kind: string; text: string; choices: string[]; extra: Record<string, unknown>; source: string; skill: string }
  | { runId: string; t: "progress"; done: number; total: number }
  | { runId: string; t: "start"; skill: string; plan: string[]; index: number; variant: string }
  | { runId: string; t: "speak"; text: string }
  | { runId: string; t: "end"; result: RunResult };

// One listener for the whole window keeps the last events, so a card that mounts late still sees a run's
// first steps and, above all, a question that came before it was shown.
const recent: RunEvent[] = [];
const subs = new Set<(e: RunEvent) => void>();
const claimed = new Set<string>();
/** Only one card answers a question, even when the chat and the companion both show the run. */
export function claim(askId: string): boolean {
  if (claimed.has(askId)) return false;
  claimed.add(askId);
  return true;
}

void listen<RunEvent>("local-skills:event", (e) => {
  recent.push(e.payload);
  if (recent.length > 600) recent.splice(0, recent.length - 600);
  subs.forEach((cb) => cb(e.payload));
}).catch(() => {});

/** Every run event from now on, after replaying the kept ones (`runId` limits both to one run). */
export function onRunEvent(cb: (e: RunEvent) => void, runId?: string): Promise<UnlistenFn> {
  const f = (e: RunEvent) => { if (!runId || e.runId === runId) cb(e); };
  if (runId) recent.filter((e) => e.runId === runId).forEach(cb);
  subs.add(f);
  return Promise.resolve(() => void subs.delete(f));
}

/** In-window: a skill run started somewhere (chat, companion, automation). */
export const SKILL_RUN = "omnex:skill-run";
export type SkillRunDetail = { runId: string; skill: string; canStop: boolean; conversationId: string | null; source: string; plan?: string[] };
/** In-window: a run needs a choice before it can start (too heavy, missing programs) or a store skill fits. */
export const SKILL_CHOICE = "omnex:skill-choice";
export type SkillChoiceDetail =
  | { kind: "heavy"; skill: string; reason: string; conversationId: string | null; retry: (force: boolean, model?: { providerId: string; model: string }) => void; handOff: string }
  | { kind: "missing"; skill: string; programs: string[]; conversationId: string | null; retry: (force: boolean) => void }
  | { kind: "suggest"; name: string; url: string; conversationId: string | null }
  | { kind: "offer"; skill: string; conversationId: string | null; retry: () => void };

export const newRunId = () => `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Installs-page item for a program a skill needs (null = no one-click install). */
export const installItem = (program: string): string | null => (["ffmpeg", "node", "python", "git"].includes(program) ? program : null);

/** Local providers (models on this PC). */
export const LOCAL_PROVIDERS = ["ollama", "lmstudio", "llamacpp", "jan", "gpt4all", "local-openai"];
export const isLocal = (providerId: string) => LOCAL_PROVIDERS.includes(providerId);

/** Every chat model on this PC that is running now: (provider, model). */
export async function localModels(): Promise<{ providerId: string; model: string }[]> {
  const list = await refreshProviders().catch(() => []);
  const out: { providerId: string; model: string }[] = [];
  for (const p of list.filter((s) => s.kind === "local" && s.available)) {
    const models = await loadModels(p.id).catch(() => []);
    for (const m of models.filter((x) => !x.cloud && !isEmbeddingModel(x.id))) out.push({ providerId: p.id, model: m.id });
  }
  return out;
}
