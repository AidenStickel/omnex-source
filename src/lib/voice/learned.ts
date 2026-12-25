// "Update voice commands": commands Omnex made for this computer from a scan of its apps, projects and
// folders (src-tauri/src/voice_scan.rs does the scan and the local-AI suggestions). This file checks the
// saved list, works out what changed since the last scan, applies the owner's review, and matches approved
// commands like built-ins (zero tokens). Saved per computer in their own table (src-tauri/src/voice_scan/store.rs,
// never synced; lib/voice/learnedDb.ts loads and saves them). No count limit: matching uses an index
// (learnedIndex.ts). Tests: tests/ui/voiceLearned.test.mjs, voiceLearnedIndex.test.mjs.
import { describeStep, matchCommand, type ArgValue, type Step } from "./commands.ts";
import type { Macro } from "./smart.ts";
import { buildIndex, lookup, squash, type LearnedIndex } from "./learnedIndex.ts";
import { normalize, similarity } from "./text.ts";

/** The old home of the list (moved into its own table once, by the Rust side). */
export const LEARNED_KEY = "device.voice.learned";
export const SCAN_KEY = "device.voice.scan";
/** Window event: open the "update voice commands" review. */
export const VOICE_UPDATE_COMMANDS = "omnex:voice-update-commands";
/** Tauri event from the scan: { stage: "scan" } at the start, then the AI job's status (stage "ai"). */
export const SCAN_PROGRESS = "omnex://voice-scan-progress";
/** Tauri event: one AI batch's checked suggestions { jobId, batch, candidates }. */
export const SCAN_FOUND = "omnex://voice-scan-found";

export interface ScanTarget {
  id: string;
  /** app | project | folder | omnex_project | omnex_chat */
  kind: string;
  name: string;
  path: string;
  exe?: string | null;
  shortcut?: boolean;
  label?: string;
  tags?: string[];
}

export interface CandidateStep { action: string; args: Record<string, string> }
export interface Candidate {
  phrase: string;
  /** app | project | folder | omnex | group */
  kind: string;
  steps: CandidateStep[];
  targets: string[];
  source: string;
}

/** The background AI job (src-tauri/src/voice_scan/job.rs). */
export interface ScanJob {
  id: string;
  /** running | paused | stopped | done */
  status: string;
  total: number;
  done: number;
  failed: number;
  things: number;
  found: number;
  ai: string;
  elapsedMs: number;
  etaMs: number | null;
  note: string | null;
  stage?: string;
}

export interface ScanReport {
  targets: ScanTarget[];
  /** Plain commands for every new thing; the AI's arrive later (SCAN_FOUND). */
  candidates: Candidate[];
  ai: string;
  note: string | null;
  roots: string[];
  tookMs: number;
  listed?: number;
  outOfBudget?: boolean;
  job?: ScanJob | null;
}

export interface LearnedCommand {
  phrase: string;
  kind: string;
  steps: Step[];
  targets: string[];
  source: string;
  on: boolean;
}

export interface LearnedStore {
  v: 1;
  commands: LearnedCommand[];
  /** Every target seen in the last scan (so a deleted suggestion isn't offered again). */
  targets: Record<string, ScanTarget>;
  scannedAt: number;
}

export const emptyStore = (): LearnedStore => ({ v: 1, commands: [], targets: {}, scannedAt: 0 });

const MAX_STEPS = 5;
const MAX_WORDS = 6;
const KINDS = new Set(["app", "project", "folder", "omnex_project", "omnex_chat"]);
/** The only steps a learned command may run, and the details each may carry. */
const ALLOWED: Record<string, { required: string[]; optional: string[] }> = {
  open_app: { required: ["name"], optional: [] },
  open_target: { required: ["target"], optional: ["app", "label"] },
  open_project: { required: ["query"], optional: [] },
  open_chat: { required: ["query"], optional: [] },
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** A phrase as kept: normalized, 1 to 6 words; "" when it can't be used. */
export function cleanPhrase(p: string): string {
  const n = normalize(p);
  const words = n.split(" ").filter(Boolean);
  return words.length && words.length <= MAX_WORDS && n.length <= 60 ? words.join(" ") : "";
}

/** A target as kept; null when it isn't one. */
function cleanTarget(t: unknown): ScanTarget | null {
  if (!isObj(t) || !str(t.id) || !KINDS.has(str(t.kind)) || !str(t.name)) return null;
  return {
    id: str(t.id),
    kind: str(t.kind),
    name: str(t.name),
    path: str(t.path),
    exe: typeof t.exe === "string" ? t.exe : null,
    shortcut: t.shortcut === true,
    label: str(t.label),
    tags: Array.isArray(t.tags) ? t.tags.filter((x): x is string => typeof x === "string") : [],
  };
}

/** One step checked against the allowed list and the known targets; null = not allowed. */
export function checkStep(raw: unknown, targets: Record<string, ScanTarget>): Step | null {
  if (!isObj(raw) || typeof raw.action !== "string" || !isObj(raw.args)) return null;
  const rule = ALLOWED[raw.action];
  if (!rule) return null;
  const args: Record<string, ArgValue> = {};
  for (const [k, v] of Object.entries(raw.args)) {
    if (![...rule.required, ...rule.optional].includes(k) || typeof v !== "string" || !v.trim() || v.length > 300) return null;
    args[k] = v;
  }
  if (!rule.required.every((k) => k in args)) return null;
  if (raw.action === "open_target") {
    if (!targets[String(args.target)]) return null;
    if (args.app !== undefined && targets[String(args.app)]?.kind !== "app") return null;
  }
  return { action: raw.action, args };
}

/** The saved list (device.voice.learned), checked: anything malformed or not allowed is left out. */
export function parseLearned(raw: string | undefined | null): LearnedStore {
  let v: unknown;
  try {
    v = JSON.parse(raw || "null");
  } catch {
    return emptyStore();
  }
  if (!isObj(v)) return emptyStore();
  const targets: Record<string, ScanTarget> = {};
  if (isObj(v.targets)) {
    for (const [id, t] of Object.entries(v.targets)) {
      const ok = cleanTarget(t);
      if (ok && ok.id === id) targets[id] = ok;
    }
  }
  const commands: LearnedCommand[] = [];
  const seen = new Set<string>();
  for (const c of Array.isArray(v.commands) ? v.commands : []) {
    if (!isObj(c)) continue;
    const phrase = cleanPhrase(str(c.phrase));
    if (!phrase || seen.has(phrase) || !Array.isArray(c.steps) || !c.steps.length || c.steps.length > MAX_STEPS) continue;
    const steps = c.steps.map((s) => checkStep(s, targets));
    if (steps.some((s) => !s)) continue;
    seen.add(phrase);
    commands.push({
      phrase,
      kind: str(c.kind) || "app",
      steps: steps as Step[],
      targets: Array.isArray(c.targets) ? c.targets.filter((x): x is string => typeof x === "string") : [],
      source: str(c.source) || "plain",
      on: c.on === true,
    });
  }
  return { v: 1, commands, targets, scannedAt: typeof v.scannedAt === "number" ? v.scannedAt : 0 };
}

/** "update voice commands" typed in a chat or the voice panel. */
export function isUpdateVoiceCommands(text: string): boolean {
  const n = normalize(text);
  return /^(?:please )?(?:update|refresh|rescan|scan for new|find new|make new) (?:my |the )?voice commands(?: please| now)?$/.test(n);
}

// ---------- what changed ----------

export interface ScanDiff {
  added: ScanTarget[];
  removed: ScanTarget[];
  renamed: { from: ScanTarget; to: ScanTarget }[];
}

const slash = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const parentOf = (p: string) => slash(p).split("/").slice(0, -1).join("/");

/** New, removed and renamed targets since the last scan. The first scan: everything is new. */
export function diffScan(prev: LearnedStore, targets: ScanTarget[]): ScanDiff {
  const now = new Map(targets.map((t) => [t.id, t]));
  const added = targets.filter((t) => !prev.targets[t.id]);
  const gone = Object.values(prev.targets).filter((t) => !now.has(t.id));
  const renamed: ScanDiff["renamed"] = [];
  const used = new Set<string>();
  for (const r of gone) {
    let match: ScanTarget | undefined;
    if (r.kind === "app") {
      match = added.find((a) => a.kind === "app" && !used.has(a.id) && ((r.exe && a.exe && slash(r.exe) === slash(a.exe)) || (r.path && slash(r.path) === slash(a.path))));
    } else if (r.kind === "project" || r.kind === "folder") {
      // A rename keeps the folder where it was: one gone and one new in the same parent folder.
      const sameParent = (t: ScanTarget) => t.kind === r.kind && parentOf(t.path) === parentOf(r.path);
      const newHere = added.filter((a) => sameParent(a) && !used.has(a.id));
      if (newHere.length === 1 && gone.filter(sameParent).length === 1) match = newHere[0];
    }
    if (match) {
      used.add(match.id);
      renamed.push({ from: r, to: match });
    }
  }
  const renamedFrom = new Set(renamed.map((x) => x.from.id));
  return { added, removed: gone.filter((t) => !renamedFrom.has(t.id)), renamed };
}

// ---------- the review ----------

export interface ReviewItem {
  key: string;
  phrase: string;
  kind: string;
  steps: Step[];
  targets: string[];
  source: string;
  on: boolean;
  deleted: boolean;
  /** Why it can't be used (clashes with a built-in or your own command). */
  conflict: string | null;
  renamedFrom?: string;
}

/** Built-in matches that only guess at a name; a learned command may take those phrases over. */
const GENERIC = new Set(["open_app", "switch_app", "open_folder", "open_file", "open_website", "new_tab", "open_project", "open_chat", "code_open_session", "search", "web_search"]);

/** Whether a phrase already does something built in (then the learned command would hide it). */
export function builtInConflict(phrase: string): string | null {
  const st = matchCommand(phrase);
  if (!st || GENERIC.has(st.action)) return null;
  return `Already a built-in command: ${describeStep(st)}`;
}

/** The review list for a scan: new commands only, all off until the owner turns them on. */
export function buildReview(report: ScanReport, prev: LearnedStore, macros: Macro[] = []): ReviewItem[] {
  const have = new Set(prev.commands.map((c) => c.phrase));
  const mine = new Set(macros.map((m) => normalize(m.phrase)));
  const renamedTo = new Map(diffScan(prev, report.targets).renamed.map((r) => [r.to.id, r.from.name]));
  const all: Record<string, ScanTarget> = Object.fromEntries(report.targets.map((t) => [t.id, t]));
  const out: ReviewItem[] = [];
  const seen = new Set<string>();
  for (const c of report.candidates) {
    const phrase = cleanPhrase(c.phrase);
    if (!phrase || have.has(phrase) || seen.has(phrase)) continue;
    const steps = c.steps.map((s) => checkStep(s, all));
    if (!steps.length || steps.length > MAX_STEPS || steps.some((s) => !s)) continue;
    seen.add(phrase);
    const conflict = mine.has(phrase) ? "You already have your own command with this phrase" : builtInConflict(phrase);
    const from = c.targets.map((t) => renamedTo.get(t)).find(Boolean);
    out.push({ key: `${c.source}:${phrase}`, phrase, kind: c.kind, steps: steps as Step[], targets: c.targets, source: c.source, on: false, deleted: false, conflict, ...(from ? { renamedFrom: from } : {}) });
  }
  return out;
}

/** The saved list after the owner's review. `removeGone` drops commands whose app or folder is gone. */
export function applyReview(prev: LearnedStore, report: ScanReport, items: ReviewItem[], opts: { removeGone: boolean }, now = Date.now()): LearnedStore {
  const diff = diffScan(prev, report.targets);
  const gone = new Set([...diff.removed, ...diff.renamed.map((r) => r.from)].map((t) => t.id));
  const kept = prev.commands.filter((c) => !opts.removeGone || !c.steps.some((s) => gone.has(String(s.args.target ?? "")) || gone.has(String(s.args.app ?? ""))) && !c.targets.some((t) => gone.has(t)));
  const targets: Record<string, ScanTarget> = {};
  for (const t of report.targets) {
    const ok = cleanTarget(t);
    if (ok) targets[ok.id] = ok;
  }
  // Targets of commands that were kept stay known, even if they're gone now.
  for (const c of kept) for (const id of [...c.targets, ...c.steps.flatMap((s) => [String(s.args.target ?? ""), String(s.args.app ?? "")])]) {
    if (id && !targets[id] && prev.targets[id]) targets[id] = prev.targets[id];
  }
  const phrases = new Set(kept.map((c) => c.phrase));
  const commands = [...kept];
  for (const it of items) {
    const phrase = cleanPhrase(it.phrase);
    if (it.deleted || it.conflict || !phrase || phrases.has(phrase) || builtInConflict(phrase)) continue;
    const steps = it.steps.map((s) => checkStep(s, targets));
    if (steps.some((s) => !s)) continue;
    phrases.add(phrase);
    commands.push({ phrase, kind: it.kind, steps: steps as Step[], targets: it.targets, source: it.source, on: it.on });
  }
  return { v: 1, commands, targets, scannedAt: now };
}

export function setLearnedOn(store: LearnedStore, phrase: string, on: boolean): LearnedStore {
  return { ...store, commands: store.commands.map((c) => (c.phrase === phrase ? { ...c, on } : c)) };
}

export function removeLearned(store: LearnedStore, phrase: string): LearnedStore {
  return { ...store, commands: store.commands.filter((c) => c.phrase !== phrase) };
}

/** Adds the AI's suggestions to the review as they arrive: new phrases only, all off. */
export function addCandidates(items: ReviewItem[], found: Candidate[], report: ScanReport, prev: LearnedStore, macros: Macro[] = []): ReviewItem[] {
  const have = new Set(items.map((i) => cleanPhrase(i.phrase)));
  const keys = new Set(items.map((i) => i.key));
  const fresh = buildReview({ ...report, candidates: found }, prev, macros).filter((i) => !have.has(i.phrase) && !keys.has(i.key));
  return fresh.length ? [...items, ...fresh] : items;
}

/** An exported file added to the list: new phrases only, every one switched off until the owner turns it on.
 *  Targets already known keep their saved path. */
export function mergeImported(store: LearnedStore, imported: LearnedStore): { store: LearnedStore; added: number } {
  const targets = { ...imported.targets, ...store.targets };
  const phrases = new Set(store.commands.map((c) => c.phrase));
  const commands = [...store.commands];
  for (const c of imported.commands) {
    if (phrases.has(c.phrase) || builtInConflict(c.phrase)) continue;
    if (c.steps.some((st) => !checkStep(st, targets))) continue;
    phrases.add(c.phrase);
    commands.push({ ...c, on: false });
  }
  return { store: { ...store, commands, targets }, added: commands.length - store.commands.length };
}

// ---------- using them ----------

/** Matching rules: phrases this short must be said exactly; longer ones may be this close. */
const SHORT_LEN = 8;
const LONG_NEED = 0.85;

const indexes = new WeakMap<LearnedStore, { idx: LearnedIndex; on: LearnedCommand[] }>();

function indexOf(store: LearnedStore) {
  let x = indexes.get(store);
  if (!x) {
    const on = store.commands.filter((c) => c.on);
    x = { idx: buildIndex(on.map((c) => c.phrase), SHORT_LEN, LONG_NEED), on };
    indexes.set(store, x);
  }
  return x;
}

const result = (c: LearnedCommand) => ({ phrase: c.phrase, steps: c.steps.map((s) => ({ action: s.action, args: { ...s.args } })) });

/** The approved command for what was said (zero tokens). Spaces don't matter ("rove play" = "roveplay"). */
export function matchLearned(said: string, store: LearnedStore): { phrase: string; steps: Step[] } | null {
  const n = normalize(said);
  if (!n) return null;
  const { idx, on } = indexOf(store);
  const i = lookup(idx, n);
  return i < 0 ? null : result(on[i]);
}

/** The same answer by checking every phrase (for tests: the index must agree with it). */
export function matchLearnedSlow(said: string, store: LearnedStore): { phrase: string; steps: Step[] } | null {
  const n = normalize(said);
  if (!n) return null;
  let best: { c: LearnedCommand; s: number } | null = null;
  for (const c of store.commands) {
    if (!c.on) continue;
    const s = Math.max(similarity(n, c.phrase), similarity(squash(n), squash(c.phrase)));
    const need = c.phrase.length <= SHORT_LEN ? 1 : LONG_NEED;
    if (s >= need && (!best || s > best.s)) best = { c, s };
  }
  return best ? result(best.c) : null;
}

/** Approved phrases, for help and "what can I say". */
export const learnedPhrases = (store: LearnedStore) => store.commands.filter((c) => c.on).map((c) => c.phrase);

/** What a learned step does, in plain words, with the real folder and app names. */
export function describeLearnedStep(st: Step, targets: Record<string, ScanTarget>): string {
  if (st.action === "open_target") {
    const t = targets[String(st.args.target)];
    const app = st.args.app ? targets[String(st.args.app)] : undefined;
    const what = t ? (t.kind === "app" ? t.name : t.path || t.name) : String(st.args.label ?? st.args.target);
    return app ? `Open ${what} in ${app.name}` : `Open ${what}`;
  }
  return describeStep(st);
}

// ---------- scan settings ----------

export interface ScanPrefs { roots: string[]; exclude: string[] }

export function parseScanPrefs(raw: string | undefined | null): ScanPrefs {
  try {
    const v = JSON.parse(raw || "{}");
    const list = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string" && !!s.trim()).map((s) => s.trim()) : []);
    return { roots: list(v?.roots), exclude: list(v?.exclude) };
  } catch {
    return { roots: [], exclude: [] };
  }
}

/** One entry per line, blanks dropped. */
export const linesOf = (text: string) => text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
