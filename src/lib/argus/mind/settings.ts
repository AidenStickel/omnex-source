// Argus Mind settings (spec 2026-12-27-argus-jarvis.md, answers 9, 10, 12, 13, 14, 15, 19): raw `argus.*` keys in
// Omnex's settings store, each with the owner's default. Measured on the owner's PC (2026-12-27): qwen4:35b-a3b
// answers at 14.2 tok/s with 10/10 logic, so it reasons and summarizes; qwen3:4b runs at 66.7 tok/s with 10/10 logic
// for quick sorting (qwen3:1.7b: 131.8 tok/s, 8/10). LM Studio's qwen3.5-4b always thinks first, so it stays off the interactive paths.

/** Answer 19: overnight with approval for big changes (default) / fully automatic / only when asked. */
export type SelfImprove = "overnight" | "auto" | "asked";
/** Answer 15: local first, the cloud for hard questions (default) / never the cloud / ask each time. */
export type CloudUse = "hard" | "never" | "ask";
/** Embeddings for memory search: on / off / auto (when an embedding model is set in Knowledge). */
export type EmbedPick = "auto" | "on" | "off";
/** Code mode's permission mode for "build me …" (Accept edits in the new, empty project folder by default; Auto stays worktree-only). */
export type BuildMode = "ask" | "acceptEdits" | "plan";

export interface MindSettings {
  /** Answer 9: remember every Argus turn (voice and chat). */
  memory: boolean;
  embed: EmbedPick;
  selfImprove: SelfImprove;
  cloud: CloudUse;
  /** "providerId::model" for reasoning, summaries and drafts. */
  localModel: string;
  /** "providerId::model" for quick sorting. */
  quickModel: string;
  /** "providerId::model" for hard questions (the plan sign-in: claude-cli / codex-cli). */
  cloudModel: string;
  /** Answer 14: live answers spoken (weather, news, scores, quick facts). */
  live: boolean;
  /** Town for the weather ("" = ask). */
  city: string;
  /** °F / mph (default, US English) or °C / km/h. */
  units: "us" | "metric";
  /** News feed: "bbc" | "npr" | "google". */
  news: string;
  /** Answer 13: where "build me …" makes its project folders ("" = Documents\Omnex Projects). */
  projectsDir: string;
  buildAgent: "claude" | "codex";
  buildMode: BuildMode;
  /** Answer 13: draft a new local skill when Argus can't do something. */
  ownSkills: boolean;
  /** Answer 10: read Discord and phone-text notifications. */
  toasts: boolean;
  /** Answer 10: the calendar's .ics address ("" = none). */
  icsUrl: string;
  /** Minutes before an event to remind you (0 = off). */
  remindMin: number;
}

export const MIND_DEFAULTS: MindSettings = {
  memory: true,
  embed: "auto",
  selfImprove: "overnight",
  cloud: "hard",
  localModel: "ollama::qwen4:35b-a3b",
  quickModel: "ollama::qwen3:4b",
  cloudModel: "claude-cli::sonnet",
  live: true,
  city: "",
  units: "us",
  news: "bbc",
  projectsDir: "",
  buildAgent: "claude",
  buildMode: "acceptEdits",
  ownSkills: true,
  toasts: true,
  icsUrl: "",
  remindMin: 10,
};

/** The settings key of each field. `selfImprove` is `argus.selfImprove` (the spec's name). */
export const MIND_KEYS: Record<keyof MindSettings, string> = {
  memory: "argus.mind.memory",
  embed: "argus.mind.embed",
  selfImprove: "argus.selfImprove",
  cloud: "argus.mind.cloud",
  localModel: "argus.mind.localModel",
  quickModel: "argus.mind.quickModel",
  cloudModel: "argus.mind.cloudModel",
  live: "argus.mind.live",
  city: "argus.mind.city",
  units: "argus.mind.units",
  news: "argus.mind.news",
  projectsDir: "argus.mind.projectsDir",
  buildAgent: "argus.mind.buildAgent",
  buildMode: "argus.mind.buildMode",
  ownSkills: "argus.mind.ownSkills",
  toasts: "argus.mind.toasts",
  icsUrl: "argus.mind.icsUrl",
  remindMin: "argus.mind.remindMin",
};

const pick = <T extends string>(v: string | undefined, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);
const flag = (v: string | undefined, d: boolean) => (v === "1" ? true : v === "0" ? false : d);
const model = (v: string | undefined, d: string) => (v && /^[\w.-]+::\S+$/.test(v) ? v : d);

export function decodeMind(raw: Record<string, string | undefined>): MindSettings {
  const d = MIND_DEFAULTS;
  const k = MIND_KEYS;
  const n = Number(raw[k.remindMin]);
  return {
    memory: flag(raw[k.memory], d.memory),
    embed: pick(raw[k.embed], ["auto", "on", "off"] as const, d.embed),
    selfImprove: pick(raw[k.selfImprove], ["overnight", "auto", "asked"] as const, d.selfImprove),
    cloud: pick(raw[k.cloud], ["hard", "never", "ask"] as const, d.cloud),
    localModel: model(raw[k.localModel], d.localModel),
    quickModel: model(raw[k.quickModel], d.quickModel),
    cloudModel: model(raw[k.cloudModel], d.cloudModel),
    live: flag(raw[k.live], d.live),
    city: (raw[k.city] ?? "").trim().slice(0, 80),
    units: pick(raw[k.units], ["us", "metric"] as const, d.units),
    news: pick(raw[k.news], ["bbc", "npr", "google"] as const, "bbc"),
    projectsDir: (raw[k.projectsDir] ?? "").trim(),
    buildAgent: pick(raw[k.buildAgent], ["claude", "codex"] as const, d.buildAgent),
    buildMode: pick(raw[k.buildMode], ["ask", "acceptEdits", "plan"] as const, d.buildMode),
    ownSkills: flag(raw[k.ownSkills], d.ownSkills),
    toasts: flag(raw[k.toasts], d.toasts),
    icsUrl: (raw[k.icsUrl] ?? "").trim(),
    remindMin: Number.isFinite(n) && raw[k.remindMin] !== undefined && raw[k.remindMin] !== "" ? Math.max(0, Math.min(240, Math.round(n))) : d.remindMin,
  };
}

/** The stored text of one value. */
export function encodeMind(v: MindSettings[keyof MindSettings]): string {
  return typeof v === "boolean" ? (v ? "1" : "0") : String(v);
}

/** "claude-cli::sonnet" → "Claude"; "codex-cli::default" → "ChatGPT"; local keys → the model's name. */
export function modelLabel(key: string): string {
  const [p, m = ""] = key.split("::");
  if (/^claude|anthropic/.test(p)) return "Claude";
  if (/^codex|openai/.test(p)) return "ChatGPT";
  if (/^gemini/.test(p)) return "Gemini";
  return m || p;
}

/** Flags the phrase table reads synchronously (set when the settings load). */
export const mindFlags = { live: false, calendar: false, memory: true };
export function applyMindFlags(s: MindSettings) {
  mindFlags.live = s.live;
  mindFlags.calendar = !!s.icsUrl;
  mindFlags.memory = s.memory;
}
