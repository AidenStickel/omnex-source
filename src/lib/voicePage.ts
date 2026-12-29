// The Voice page, Launcher look (owner's pick: Concept 3 "Launcher", docs/Omnex_Voice_Page_5_Concepts.pdf).
// Everything voice in one centered column: eight tiles that each slide a sheet up, a command box that runs
// through the voice controller, live service chips, the last command and what is waiting for your OK.
// This file is the plain logic (no React, no Tauri): tests in tests/ui/voicePage.test.mjs.
import { ACTIONS } from "./voice/commands.ts";
import { catalogHelp } from "./voice/catalog.ts";
import { EVENTS, groupsOf, scheduleText } from "./voice/custom.ts";
import type { LearnedStore } from "./voice/learned.ts";
import type { Macro } from "./voice/smart.ts";

/** The page id (App.tsx, menus, Ctrl+K, "open the voice page"). Voice Studio keeps "voice". */
export const VOICE_PAGE = "voicecontrol";

export type SheetId = "commands" | "create" | "listening" | "switches" | "voices" | "models" | "memory" | "activity" | "analytics" | "health" | "test" | "settings";

export const VP_TILES: { id: SheetId; title: string; icon: string }[] = [
  { id: "commands", title: "Commands", icon: "🎙" },
  { id: "create", title: "Create", icon: "＋" },
  { id: "listening", title: "Listening", icon: "〰" },
  { id: "switches", title: "Mic & switches", icon: "⏻" },
  { id: "voices", title: "Voices", icon: "🔊" },
  { id: "models", title: "Models", icon: "◫" },
  { id: "memory", title: "Memory", icon: "🧠" },
  { id: "activity", title: "Activity", icon: "📈" },
  { id: "analytics", title: "Analytics", icon: "📊" },
  { id: "health", title: "Health", icon: "🩺" },
  { id: "test", title: "Test my voice", icon: "🎯" },
  { id: "settings", title: "Settings", icon: "⚙" },
];

export const sheetTitle = (id: SheetId) => VP_TILES.find((t) => t.id === id)?.title ?? id;

// ---------- the sheet: opens from a tile, closes with Back or Esc ----------

export interface VpView { sheet: SheetId | null }
export type VpAction = { t: "open"; sheet: SheetId } | { t: "back" } | { t: "esc" };
export const VP_HOME: VpView = { sheet: null };

export function vpView(v: VpView, a: VpAction): VpView {
  if (a.t === "open") return { sheet: a.sheet };
  return v.sheet ? { sheet: null } : v;
}

// ---------- commands: built-in, made by me, made by Omnex, suggested ----------

export type Kind = "builtin" | "mine" | "omnex" | "suggested";
export const KIND_LABEL: Record<Kind, string> = { builtin: "Built-in", mine: "Made by me", omnex: "Made by Omnex", suggested: "Suggested" };

export interface CommandRow {
  key: string;
  /** What you say. */
  say: string;
  /** What it does. */
  does: string;
  group: string;
  kind: Kind;
  /** Whether it is on. Built-in and your own commands are always on. */
  on: boolean;
  /** Can be switched off here (Omnex-made commands). */
  canToggle: boolean;
  /** Why Omnex suggested it (suggested only). */
  why?: string;
  /** Times used and when last (commands made for this computer). */
  used?: number;
  last?: number;
  /** Other phrasings, shortcut, schedule ("+2 phrasings · ctrl+alt+y · Mon 9:00"). */
  extra?: string;
  /** Your own and Omnex's commands open in the editor. */
  editable?: boolean;
}

/** The groups in the left list, in this order; any other group follows. */
export const GROUP_ORDER = ["Apps", "Projects", "Folders", "Websites", "Routines", "Omnex", "Media & volume", "Timers & reminders", "Files", "Everyday", "Voice", "Computer"];

const BY_ACTION: Record<string, string> = {
  open_website: "Websites", web_search: "Websites", new_tab: "Websites",
  open_app: "Apps", switch_app: "Apps", window: "Apps", show_desktop: "Apps",
  open_project: "Projects", code_open_session: "Projects",
  open_folder: "Folders", create_folder: "Folders",
  open_file: "Files", screenshot: "Files",
  volume: "Media & volume", media: "Media & volume",
  timer: "Timers & reminders", reminder: "Timers & reminders", timers_cancel: "Timers & reminders", timers_status: "Timers & reminders",
  macro_create: "Routines", macro_rename: "Routines", macro_list: "Routines", macro_delete: "Routines",
};

/** A help group from commands.ts or catalog.ts, as one of the page's groups. */
export function groupOf(raw: string, action?: string): string {
  if (action && BY_ACTION[action]) return BY_ACTION[action];
  if (/^Voice/.test(raw)) return "Voice";
  if (/^(Questions|Everyday|Usage)/.test(raw)) return "Everyday";
  if (/^Computer/.test(raw)) return "Computer";
  return "Omnex";
}

const LEARNED_GROUP: Record<string, string> = { app: "Apps", project: "Projects", folder: "Folders", omnex: "Omnex", group: "Routines", website: "Websites" };

export function builtInRows(): CommandRow[] {
  const rows: CommandRow[] = ACTIONS.map((a) => ({ key: `a:${a.id}`, say: a.examples[0] ?? a.id, does: a.describe, group: groupOf(a.group, a.id), kind: "builtin", on: true, canToggle: false }));
  catalogHelp().forEach((c, i) => rows.push({ key: `c:${i}`, say: c.example, does: c.describe, group: groupOf(c.group), kind: "builtin", on: true, canToggle: false }));
  return rows;
}

export function mineRows(macros: Macro[]): CommandRow[] {
  return macros.map((m) => ({ key: `m:${m.phrase}`, say: m.phrase, does: m.commands.join(", then "), group: "Routines", kind: "mine", on: true, canToggle: false }));
}

/** Commands made for this computer: by you ("mine"), by Omnex by itself or by the scan. Omnex's waiting ones are suggested. */
export function learnedRows(store: LearnedStore, describe: (c: LearnedStore["commands"][number]) => string): CommandRow[] {
  return store.commands.map((c) => {
    const kind: Kind = c.status === "suggested" ? "suggested" : c.origin === "mine" ? "mine" : "omnex";
    const extra = [c.alts?.length ? `+${c.alts.length} phrasing${c.alts.length === 1 ? "" : "s"}` : "", c.hotkey ?? "", scheduleText(c.schedule), c.event ? (EVENTS.find((e) => e.id === c.event)?.label ?? c.event) : ""].filter(Boolean).join(" · ");
    return {
      key: `l:${c.phrase}`, say: c.phrase, does: describe(c), group: groupsOf(c).find((g) => !g.startsWith("Made by")) ?? "Routines", kind, on: c.on, canToggle: kind !== "suggested",
      why: c.note ?? (kind === "suggested" ? "Omnex made it" : undefined), used: c.uses, last: c.lastUsed, extra: extra || undefined, editable: c.origin === "mine" || c.origin === "auto",
    };
  });
}

export interface Suggestion { key: string; say: string; does: string; why: string; kind?: string }
export function suggestedRows(list: Suggestion[]): CommandRow[] {
  return list.map((s) => ({ key: `s:${s.key}`, say: s.say, does: s.does, group: LEARNED_GROUP[s.kind ?? ""] ?? "Omnex", kind: "suggested", on: false, canToggle: false, why: s.why }));
}

export type KindFilter = Kind | "all";
export interface RowFilter { q: string; kind: KindFilter; group: string | null }
export const NO_ROW_FILTER: RowFilter = { q: "", kind: "all", group: null };

/** Every word must appear in what you say, what it does or its group. */
export function filterRows(rows: CommandRow[], f: RowFilter): CommandRow[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => (f.kind === "all" || r.kind === f.kind) && (!f.group || r.group === f.group) && words.every((w) => `${r.say} ${r.does} ${r.group}`.toLowerCase().includes(w)));
}

export type RowSort = "kind" | "az";
const KIND_RANK: Record<Kind, number> = { suggested: 0, mine: 1, omnex: 2, builtin: 3 };
/** "kind": waiting first, then yours, Omnex's and built-in (each A to Z). "az": A to Z. */
export function sortRows(rows: CommandRow[], by: RowSort): CommandRow[] {
  const az = (a: CommandRow, b: CommandRow) => a.say.localeCompare(b.say);
  return [...rows].sort(by === "az" ? az : (a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || az(a, b));
}

export function kindCounts(rows: CommandRow[]): Record<KindFilter, number> {
  const out: Record<KindFilter, number> = { all: rows.length, builtin: 0, mine: 0, omnex: 0, suggested: 0 };
  for (const r of rows) out[r.kind]++;
  return out;
}

/** Groups with how many commands each, in GROUP_ORDER (others after, A to Z). Empty groups are left out. */
export function groupCounts(rows: CommandRow[]): { group: string; n: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.group, (m.get(r.group) ?? 0) + 1);
  const rank = (g: string) => (GROUP_ORDER.includes(g) ? GROUP_ORDER.indexOf(g) : GROUP_ORDER.length);
  return [...m].map(([group, n]) => ({ group, n })).sort((a, b) => rank(a.group) - rank(b.group) || a.group.localeCompare(b.group));
}

// ---------- the header ----------

export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** "268 commands · 23 made by you · 26 made by Omnex · 3 waiting for your OK" (parts at zero are left out). */
export function headerLine(c: Record<KindFilter, number>): string {
  const active = c.all - c.suggested;
  return [plural(active, "command"), c.mine ? `${c.mine} made by you` : "", c.omnex ? `${c.omnex} made by Omnex` : "", c.suggested ? `${c.suggested} waiting for your OK` : ""].filter(Boolean).join(" · ");
}

/** The line under the title: what starts listening. */
export function listeningLine(p: { enabled: boolean; start: string; wakePhrase: string; hotkey: string } | null, wakePaused = false): string {
  if (!p) return "Checking voice control…";
  if (!p.enabled) return "Voice control is off";
  if (p.start === "wake" && !wakePaused) return `Listening for “${p.wakePhrase}”`;
  return `Press ${p.hotkey} or the mic button to speak`;
}

// ---------- the last command ----------

/** "heard 180 ms · understood 2 ms (built-in) · done 40 ms · total 222 ms" → the three numbers. */
export function parseTimes(times: string): { heard: number | null; understood: number | null; done: number | null } {
  const get = (label: string) => {
    const m = times.match(new RegExp(`${label} (\\d+) ms`));
    return m ? Number(m[1]) : null;
  };
  return { heard: get("heard"), understood: get("understood"), done: get("done") };
}

// ---------- services ----------

/** running_services (src-tauri/src/installs/voicelab.rs): the entries the chips show. */
export interface ServiceInfo { key: string; port: number; running: boolean }
export type ChipState = "checking" | "up" | "down" | "unknown";
export interface Chip { key: string; name: string; where: string; state: ChipState }

export const CHIPS: { key: string; name: string; service: string; port: number; where: string }[] = [
  { key: "speech", name: "Speech", service: "whisper-server", port: 8081, where: "127.0.0.1:8081" },
  { key: "orpheus", name: "Orpheus voice", service: "clone-api", port: 8095, where: ":8095" },
  { key: "homeai", name: "Home AI", service: "lmstudio", port: 1234, where: ":1234" },
];

/** null = still checking; "error" = the check failed. */
export function serviceChips(list: ServiceInfo[] | null | "error"): Chip[] {
  return CHIPS.map((c) => {
    if (list === null) return { key: c.key, name: c.name, where: c.where, state: "checking" };
    if (list === "error") return { key: c.key, name: c.name, where: c.where, state: "unknown" };
    const s = list.find((x) => x.key === c.service);
    const where = s && s.port !== c.port ? `:${s.port}` : c.where;
    return { key: c.key, name: c.name, where, state: s ? (s.running ? "up" : "down") : "unknown" };
  });
}

export const CHIP_WORD: Record<ChipState, string> = { checking: "checking", up: "running", down: "not running", unknown: "can't tell" };

// ---------- the risky-action list (Settings) ----------

/** Built-in actions that ask first: always, or when what they touch is risky. */
export function askFirstActions(): { id: string; describe: string; always: boolean }[] {
  return ACTIONS.filter((a) => a.risk !== "safe").map((a) => ({ id: a.id, describe: a.describe, always: a.risk === "confirm" }));
}

// ---------- searching the page from the command box ----------

/** Words that point at a section ("wake word" → Listening, "Luna" → Voices). */
const SECTION_WORDS: Record<SheetId, string[]> = {
  commands: ["command", "commands", "built-in", "made by", "groups", "usage", "on off", "turn off a command"],
  create: ["new command", "create", "custom", "teach", "scan", "update voice commands", "routine", "macro", "self"],
  switches: ["mic", "microphone", "speaker", "speakers", "headphones", "input", "output", "audio", "device", "boost", "quiet", "loud", "switch", "switches", "toggle", "on off", "turn off", "sounds", "beeps"],
  listening: ["listen", "listening", "wake", "wake word", "wake phrase", "hotkey", "hearing", "whisper", "speech", "model", "sensitivity", "noise", "follow-up", "follow up", "barge", "understanding", "local ai", "silent"],
  voices: ["voice", "voices", "speak", "speaking", "kokoro", "orpheus", "chatterbox", "british", "library", "fast voice", "main voice", "elevenlabs", "studio", "speed"],
  models: ["models", "thinking", "brain", "lm studio", "ollama", "preset", "presets", "graphics card", "gpu", "parakeet", "qwen", "download a model", "recommended"],
  memory: ["memory", "remember", "facts", "favorites", "corrections", "routines"],
  activity: ["activity", "history", "log", "mistakes", "undo", "accuracy", "speed"],
  analytics: ["analytics", "stats", "statistics", "chart", "charts", "first try", "goals", "speed", "history", "replay", "benchmark", "benchmarks", "compare models", "top commands", "failed"],
  health: ["health", "status", "services", "fix", "fix it", "self-check", "check", "export", "import", "backup", "storage", "disk", "data"],
  test: ["test", "test my voice", "score", "accuracy test"],
  settings: ["settings", "risky", "ask first", "confirm", "privacy", "recording", "notifications", "limits", "devices"],
};

/** Sections whose words match what was typed (every typed word must start one of a section's words). */
export function searchSections(q: string): SheetId[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return VP_TILES.map((t) => t.id).filter((id) => {
    const hay = [sheetTitle(id).toLowerCase(), ...SECTION_WORDS[id]];
    return words.every((w) => hay.some((h) => h.split(/[\s-]+/).some((x) => x.startsWith(w)) || h.startsWith(w)));
  });
}
