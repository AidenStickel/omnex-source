// Voice control 3: what voice control learns on this computer, by itself (owner: "learn automatically, no
// approval step"). Kept per device in the Omnex data folder (voice3/brain.json, never synced) and shown in
// Settings → Voice control, where every item can be removed.
// - Corrections: misheard text → the command the owner meant ("no, I said …", the mistake log's fix, a "yes"
//   to "Did you mean …?"). The next time the same words are heard, the meant command runs at once.
// - Phrasings: the owner's own words for a command that only the home AI understood; after the second time
//   they run instantly, without the AI.
// - Mistakes, daily speed and accuracy, facts ("my game project is RovePlay"), favorites (most used apps,
//   sites, projects), morning routines it notices, and timers that survive a restart.
// Pure functions, no browser APIs. Tests: tests/ui/voice3Learning.test.mjs.
import type { Step } from "../commands.ts";
import { normalize } from "../text.ts";
import { switchOn } from "./switches.ts";
import { emptyChat, parseChat, type ChatBrain } from "../../convo/brainShape.ts";

export interface Correction { heard: string; meant: string; n: number; at: number; how: "fix" | "yes" }
/** `source`: "ai" (the home AI worked it out), "watch" (what the owner did right after a failure).
 *  `blocked`: corrected or marked wrong, so it is never learned again from the same source. */
export interface Phrasing { said: string; steps: Step[]; n: number; at: number; source?: "ai" | "watch"; blocked?: boolean }
/** One command in the run log. `via`: the ladder step that answered; `sure`: 0–100; `ms`: hearing, understanding,
 *  acting, speaking; `failed`: not understood; `clip`: its recording's file name ("Keep recordings"). */
export interface Mistake { id: number; at: number; heard: string; ran: string; fixed?: string; via?: string; sure?: number; ms?: (number | null)[]; firstWordMs?: number; failed?: "unsure" | "notFound"; clip?: string }
export interface DayStats { total: number; ok: number; wrong: number; unsure: number; notFound: number; ms: number[]; rescued?: number; yes?: number; no?: number; wakeMiss?: number }
export interface Fact { key: string; value: string; at: number }
export interface Use { n: number; at: number; action: string; value: string }
export interface SavedTimer { id: number; label: string; text?: string; endsAt: number }

/** A live trial of an audio setting (safety.ts): kept only if the first-try rate holds over 20 commands. */
export interface Trial { setting: string; from: string; to: string; at: number; before: number[]; after: number[] }
/** One "train yourself" run, for the before/after proof. */
export interface TrainRun { at: number; before: number; after: number; learned: number; tuned: string[]; rolledBack: string[] }
/** Something it learned by itself, newest last ("forget that" removes the last one). */
export interface LearnedNote { at: number; kind: "correction" | "phrasing" | "quiz" | "setting"; key: string; text: string; n?: number }
/** Self-teaching: first-try results, the live trial, train runs, its change log and what it learned. */
export interface Teach { outcomes: number[]; trial: Trial | null; runs: TrainRun[]; log: { at: number; what: string }[]; learned: LearnedNote[]; recapAt?: number }

export const emptyTeach = (): Teach => ({ outcomes: [], trial: null, runs: [], log: [], learned: [] });

export interface Brain {
  v: 1;
  corrections: Correction[];
  phrasings: Phrasing[];
  mistakes: Mistake[];
  days: Record<string, DayStats>;
  facts: Fact[];
  uses: Record<string, Use>;
  /** Apps opened in the morning, per day ("2026-12-24": ["spotify", "vs code"]). */
  mornings: Record<string, string[]>;
  /** Routines already offered (never asked twice). */
  offered: string[];
  timers: SavedTimer[];
  nextId: number;
  teach: Teach;
  /** Smarter conversation: ratings, replies not to use, the nightly model tune, misunderstood sentences. */
  chat: ChatBrain;
}

export const LIMITS = { corrections: 500, phrasings: 500, mistakes: 1000, days: 400, uses: 300, mornings: 30, facts: 200, timers: 50 };
/** Phrasings run without the AI from this many uses on. */
export const PHRASING_AFTER = 2;

export const emptyBrain = (): Brain => ({ v: 1, corrections: [], phrasings: [], mistakes: [], days: {}, facts: [], uses: {}, mornings: {}, offered: [], timers: [], nextId: 1, teach: emptyTeach(), chat: emptyChat() });

function parseTeach(t: unknown): Teach {
  const v = (t && typeof t === "object" ? t : {}) as Partial<Teach>;
  const list = <T>(x: unknown, max: number): T[] => (Array.isArray(x) ? (x as T[]).slice(-max) : []);
  const trial = v.trial && typeof v.trial === "object" && typeof v.trial.setting === "string" && Array.isArray(v.trial.before) && Array.isArray(v.trial.after) ? v.trial : null;
  return { outcomes: list<number>(v.outcomes, 40).filter((x) => x === 0 || x === 1), trial, runs: list(v.runs, 30), log: list(v.log, 60), learned: list(v.learned, 300), recapAt: typeof v.recapAt === "number" ? v.recapAt : undefined };
}

const arr = <T>(x: unknown, ok: (v: T) => boolean, max: number): T[] => (Array.isArray(x) ? (x as T[]).filter((v) => v && typeof v === "object" && ok(v)).slice(-max) : []);

export function parseBrain(raw: string | null | undefined): Brain {
  try {
    const v = JSON.parse(raw || "{}");
    const b = emptyBrain();
    b.corrections = arr<Correction>(v.corrections, (c) => typeof c.heard === "string" && typeof c.meant === "string", LIMITS.corrections);
    b.phrasings = arr<Phrasing>(v.phrasings, (p) => typeof p.said === "string" && Array.isArray(p.steps), LIMITS.phrasings);
    b.mistakes = arr<Mistake>(v.mistakes, (m) => typeof m.heard === "string" && typeof m.id === "number", LIMITS.mistakes);
    b.facts = arr<Fact>(v.facts, (f) => typeof f.key === "string" && typeof f.value === "string", LIMITS.facts);
    b.timers = arr<SavedTimer>(v.timers, (t) => typeof t.endsAt === "number" && typeof t.id === "number", LIMITS.timers);
    b.offered = Array.isArray(v.offered) ? v.offered.filter((s: unknown) => typeof s === "string").slice(-100) : [];
    if (v.days && typeof v.days === "object") b.days = v.days;
    if (v.uses && typeof v.uses === "object") b.uses = v.uses;
    if (v.mornings && typeof v.mornings === "object") b.mornings = v.mornings;
    b.teach = parseTeach(v.teach);
    b.chat = parseChat(v.chat);
    b.nextId = typeof v.nextId === "number" ? v.nextId : 1 + Math.max(0, ...b.mistakes.map((m) => m.id), ...b.timers.map((t) => t.id));
    return b;
  } catch {
    return emptyBrain();
  }
}

export const dayKey = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// ---------- corrections and phrasings ----------

/** Remembers that `heard` meant `meant` (a command the matcher knows). Same words again: count up. */
export function addCorrection(b: Brain, heard: string, meant: string, how: Correction["how"], now = Date.now()): Brain {
  if (!switchOn("learnFixes")) return b;
  const h = normalize(heard);
  const m = meant.trim();
  if (!h || !normalize(m) || h === normalize(m)) return b;
  const old = b.corrections.find((c) => c.heard === h);
  const rest = b.corrections.filter((c) => c.heard !== h);
  const next: Correction = { heard: h, meant: m, n: old && normalize(old.meant) === normalize(m) ? old.n + 1 : 1, at: now, how };
  const learned = old && normalize(old.meant) === normalize(m) ? b : noteLearned(b, "correction", h, `“${h}” means “${m}”`, now);
  return blockPhrasing({ ...learned, corrections: [...rest, next].slice(-LIMITS.corrections) }, h);
}

/** The command the owner meant by these words, from a correction, or null. */
export function correctionFor(b: Brain, heard: string): string | null {
  const h = normalize(heard);
  return h ? (b.corrections.find((c) => c.heard === h)?.meant ?? null) : null;
}

export const removeCorrection = (b: Brain, heard: string): Brain => ({ ...b, corrections: b.corrections.filter((c) => c.heard !== normalize(heard)) });

/** The owner's words for steps the AI worked out. Counted; ready once used PHRASING_AFTER times. */
export function addPhrasing(b: Brain, said: string, steps: Step[], now = Date.now(), source: Phrasing["source"] = "ai"): Brain {
  if (!switchOn("learnFixes")) return b;
  const s = normalize(said);
  if (!s || !steps.length || s.split(" ").length > 14) return b;
  const key = JSON.stringify(steps.map((x) => [x.action, x.args]));
  const old = b.phrasings.find((p) => p.said === s);
  if (old?.blocked) return b;
  const same = old && JSON.stringify(old.steps.map((x) => [x.action, x.args])) === key;
  const rest = b.phrasings.filter((p) => p.said !== s);
  const clean = steps.map((x) => ({ action: x.action, args: { ...x.args } }));
  return { ...b, phrasings: [...rest, { said: s, steps: clean, n: same ? old.n + 1 : 1, at: now, source }].slice(-LIMITS.phrasings) };
}

/** Rung 6 → rung 3: the home AI's answer for these words; the same answer twice with no correction is a rule. */
export const learnFromAi = (b: Brain, said: string, steps: Step[], now = Date.now()): Brain => noteReady(b, addPhrasing(b, said, steps, now, "ai"), said, now);

/** "Watch what I do": what the owner did right after a failure; the same link twice is a rule. */
export const learnLink = (b: Brain, said: string, steps: Step[], now = Date.now()): Brain => noteReady(b, addPhrasing(b, said, steps, now, "watch"), said, now);

/** A phrasing that just became a rule gets a note (the quiet panel note, the recap, "forget that"). */
function noteReady(before: Brain, after: Brain, said: string, now: number): Brain {
  const s = normalize(said);
  const was = before.phrasings.find((p) => p.said === s)?.n ?? 0;
  const p = after.phrasings.find((x) => x.said === s);
  if (!p || p.n !== PHRASING_AFTER || was >= PHRASING_AFTER) return after;
  return noteLearned(after, "phrasing", s, `“${s}” means ${p.steps.map((x) => x.action.replace(/_/g, " ")).join(", then ")}${p.source === "watch" ? " (from watching you)" : ""}`, now);
}

/** "forget that": the last thing it learned by itself, and only that. `quizAt` / `setting`: what the caller
 *  must also undo outside the brain (practice wordings from that run, a tuned setting's old value). */
export function forgetLast(b: Brain): { brain: Brain; forgot: string | null; quizAt?: number; setting?: { key: string; value: string } } {
  const notes = b.teach?.learned ?? [];
  const last = notes[notes.length - 1];
  if (!last) return { brain: b, forgot: null };
  let brain: Brain = { ...b, teach: { ...b.teach, learned: notes.slice(0, -1) } };
  if (last.kind === "correction") brain = removeCorrection(brain, last.key);
  if (last.kind === "phrasing") brain = blockPhrasing(brain, last.key);
  if (last.kind === "quiz") return { brain, forgot: last.text, quizAt: last.at };
  if (last.kind === "setting") {
    const [key, value] = last.key.split("=");
    return { brain, forgot: last.text, setting: value !== undefined ? { key, value } : undefined };
  }
  return { brain, forgot: last.text };
}

/** Corrected or marked wrong: these words are never learned again from the AI or from watching. */
export function blockPhrasing(b: Brain, said: string): Brain {
  const s = normalize(said);
  if (!s) return b;
  const old = b.phrasings.find((p) => p.said === s);
  const rest = b.phrasings.filter((p) => p.said !== s);
  return { ...b, phrasings: [...rest, { said: s, steps: old?.steps ?? [], n: 0, at: old?.at ?? 0, source: old?.source, blocked: true }].slice(-LIMITS.phrasings) };
}

/** Steps for a phrasing the owner has used often enough, or null. */
export function phrasingFor(b: Brain, said: string): Step[] | null {
  const p = b.phrasings.find((x) => x.said === normalize(said) && x.n >= PHRASING_AFTER && !x.blocked);
  return p ? p.steps.map((s) => ({ action: s.action, args: { ...s.args } })) : null;
}

export const removePhrasing = (b: Brain, said: string): Brain => ({ ...b, phrasings: b.phrasings.filter((p) => p.said !== normalize(said)) });

// ---------- the mistake log and the readout ----------

const stats = (b: Brain, at: number): DayStats => b.days[dayKey(at)] ?? { total: 0, ok: 0, wrong: 0, unsure: 0, notFound: 0, ms: [] };

function putDay(b: Brain, at: number, d: DayStats): Brain {
  const days = { ...b.days, [dayKey(at)]: d };
  const keys = Object.keys(days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - LIMITS.days))) delete days[k];
  // Speed samples are kept for the last 60 days (the run log has the times per step).
  for (const k of keys.slice(0, Math.max(0, keys.length - 60))) if (days[k]?.ms?.length) days[k] = { ...days[k], ms: [] };
  return { ...b, days };
}

export type Outcome = "ok" | "unsure" | "notFound";

/** One command's result for today's readout. `ms` = end of speech → done (only for commands that ran). */
export function recordOutcome(b: Brain, outcome: Outcome, ms: number | null, now = Date.now()): Brain {
  b = firstTry(b, outcome === "ok");
  const d = { ...stats(b, now) };
  d.total++;
  if (outcome === "ok") d.ok++;
  else if (outcome === "unsure") d.unsure++;
  else d.notFound++;
  if (ms !== null && Number.isFinite(ms)) d.ms = [...d.ms, Math.round(ms)].slice(-200);
  return putDay(b, now, d);
}

/** First try right or not, for the live trials and the smartness trend (the last 40 kept). */
export function firstTry(b: Brain, ok: boolean): Brain {
  const t = b.teach ?? emptyTeach();
  const trial = t.trial ? { ...t.trial, after: [...t.trial.after, ok ? 1 : 0] } : null;
  return { ...b, teach: { ...t, outcomes: [...t.outcomes, ok ? 1 : 0].slice(-40), trial } };
}

/** Notes what it learned by itself (newest last), for the quiet note, the recap and "forget that". */
export function noteLearned(b: Brain, kind: LearnedNote["kind"], key: string, text: string, now = Date.now(), n?: number): Brain {
  const t = b.teach ?? emptyTeach();
  return { ...b, teach: { ...t, learned: [...t.learned, { at: now, kind, key, text, ...(n ? { n } : {}) }].slice(-300) } };
}

/** A line in the self-change log (rollbacks and why). */
export function teachLog(b: Brain, what: string, now = Date.now()): Brain {
  const t = b.teach ?? emptyTeach();
  return { ...b, teach: { ...t, log: [...t.log, { at: now, what }].slice(-60) } };
}

/** Scorecard counters: the watchdog freed a stuck state, a "Did you mean …?" got a yes or a no, a wake miss. */
export function recordEvent(b: Brain, ev: "rescued" | "yes" | "no" | "wakeMiss", now = Date.now()): Brain {
  const d = { ...stats(b, now) };
  d[ev] = (d[ev] ?? 0) + 1;
  return putDay(b, now, d);
}

export const dayStats = (b: Brain, at = Date.now()): DayStats => stats(b, at);

/** What ran for what was heard (so "this was wrong" can fix it later). Returns the new entry's id too. */
export function logRun(b: Brain, heard: string, ran: string, now = Date.now(), extra: Partial<Mistake> = {}): { brain: Brain; id: number } {
  const id = b.nextId;
  const more = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined && v !== null && v !== ""));
  const entry: Mistake = { ...more, id, at: now, heard: heard.slice(0, 200), ran: ran.slice(0, 200) };
  return { brain: { ...b, nextId: id + 1, mistakes: [...b.mistakes, entry].slice(-LIMITS.mistakes) }, id };
}

/** "This was wrong → it should have been …": fixes the entry, counts it wrong today and learns the correction. */
export function markWrong(b: Brain, id: number, shouldBe: string, now = Date.now()): Brain {
  const e = b.mistakes.find((m) => m.id === id);
  if (!e) return b;
  const mistakes = b.mistakes.map((m) => (m.id === id ? { ...m, fixed: shouldBe.trim() || "(nothing)" } : m));
  let next: Brain = blockPhrasing({ ...b, mistakes }, e.heard);
  // A failure was already counted as not understood; only a run that "worked" moves from ok to wrong.
  if (!e.fixed && !e.failed) {
    const d = { ...stats(next, e.at) };
    if (d.ok > 0) d.ok--;
    d.wrong++;
    next = putDay(next, e.at, d);
  }
  return shouldBe.trim() ? addCorrection(next, e.heard, shouldBe, "fix", now) : next;
}

/** Runs that were later fixed: the mistake log. */
export const mistakes = (b: Brain) => b.mistakes.filter((m) => m.fixed).slice().reverse();
/** Recent runs, newest first (each can be marked wrong). */
export const recentRuns = (b: Brain, n = 30) => b.mistakes.slice(-n).reverse();

export interface Readout { day: string; total: number; accuracy: number | null; askedAgain: number; notFound: number; medianMs: number | null; p90Ms: number | null }

const pct = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};

/** Today's (or a day's) speed and accuracy: right = ran and was not fixed afterwards. */
export function readout(b: Brain, at = Date.now()): Readout {
  const d = stats(b, at);
  const ran = d.ok + d.wrong;
  return { day: dayKey(at), total: d.total, accuracy: ran ? Math.round((d.ok / ran) * 1000) / 10 : null, askedAgain: d.unsure, notFound: d.notFound, medianMs: pct(d.ms, 0.5), p90Ms: pct(d.ms, 0.9) };
}

// ---------- facts ----------

const FACT_RE = /^(?:please )?remember (?:that )?(my .+?|the .+?) (?:is|are|=) (.+)$/;
const FORGET_RE = /^(?:please )?forget (?:that )?(?:about )?(my .+?|the .+?)$/;

/** "remember my game project is RovePlay" → { key: "my game project", value: "RovePlay" }. */
export function parseFact(text: string): { key: string; value: string } | null {
  const n = normalize(text);
  const m = n.match(FACT_RE);
  if (!m) return null;
  // Keep the value's casing from the original words when possible.
  const raw = text.trim().replace(/[.!?]+$/, "");
  const at = raw.toLowerCase().lastIndexOf(" is ");
  const value = at > 0 ? raw.slice(at + 4).trim() : m[2];
  return { key: m[1], value: value || m[2] };
}

export const parseForget = (text: string): string | null => normalize(text).match(FORGET_RE)?.[1] ?? null;

export function addFact(b: Brain, key: string, value: string, now = Date.now()): Brain {
  const k = normalize(key);
  return { ...b, facts: [...b.facts.filter((f) => f.key !== k), { key: k, value: value.trim(), at: now }].slice(-LIMITS.facts) };
}

export function forgetFact(b: Brain, key: string): { brain: Brain; removed: Fact | null } {
  const k = normalize(key);
  const hit = b.facts.find((f) => f.key === k) ?? b.facts.find((f) => f.key.startsWith(k) || k.startsWith(f.key));
  return hit ? { brain: { ...b, facts: b.facts.filter((f) => f !== hit) }, removed: hit } : { brain: b, removed: null };
}

const TAIL = / (project|folder|app|game|file|site|website|music|playlist)$/;

/** "open my game" with the fact "my game project = RovePlay" → "open RovePlay". Unchanged when no fact fits. */
export function applyFacts(b: Brain, text: string): string {
  const n = normalize(text);
  for (const f of [...b.facts].sort((x, y) => y.key.length - x.key.length)) {
    const keys = [f.key, f.key.replace(TAIL, "")].filter((k, i, a) => k.split(" ").length >= 2 && a.indexOf(k) === i);
    for (const k of keys) {
      const re = new RegExp(`(^| )${k}( (project|folder|app|game|file|site|website))?( |$)`);
      if (re.test(n)) return n.replace(re, `$1${normalize(f.value)}$4`).trim();
    }
  }
  return text;
}

// ---------- favorites and routines ----------

/** The detail each kind of step is "about" (the app, site, project, folder…). */
const ABOUT: Record<string, string> = { open_app: "name", switch_app: "name", open_website: "target", open_project: "query", open_folder: "place", open_file: "name", open_target: "label", play_media: "query", web_search: "query" };

/** Counts what each step acted on, for favorites and routines. */
export function recordUse(b: Brain, steps: Step[], now = Date.now()): Brain {
  if (!switchOn("memory")) return b;
  const uses = { ...b.uses };
  let mornings = b.mornings;
  for (const s of steps) {
    const slot = ABOUT[s.action];
    const value = slot ? String(s.args[slot] ?? "").trim() : "";
    if (!value) continue;
    const key = `${s.action}:${normalize(value)}`;
    const old = uses[key];
    uses[key] = { n: (old?.n ?? 0) + 1, at: now, action: s.action, value };
    if ((s.action === "open_app" || s.action === "open_target") && new Date(now).getHours() < 11) {
      const day = dayKey(now);
      const list = mornings[day] ?? [];
      if (!list.includes(normalize(value)) && list.length < 6) mornings = { ...mornings, [day]: [...list, normalize(value)] };
    }
  }
  const keys = Object.keys(uses);
  if (keys.length > LIMITS.uses) for (const k of keys.sort((x, y) => uses[x].at - uses[y].at).slice(0, keys.length - LIMITS.uses)) delete uses[k];
  const days = Object.keys(mornings).sort();
  if (days.length > LIMITS.mornings) {
    mornings = { ...mornings };
    for (const d of days.slice(0, days.length - LIMITS.mornings)) delete mornings[d];
  }
  return { ...b, uses, mornings };
}

const MUSIC = /spotify|music|tidal|deezer|itunes|winamp|foobar|soundcloud|pandora|lo ?fi|radio/;

/** The usual one: most used, the latest breaking ties. `kind` "music" | "project" | "app" | "site" | "folder". */
export function favorite(b: Brain, kind: "music" | "project" | "app" | "site" | "folder"): Use | null {
  const fits = (u: Use) =>
    kind === "music" ? MUSIC.test(normalize(u.value)) && (u.action === "open_app" || u.action === "open_website" || u.action === "open_target") :
    kind === "project" ? u.action === "open_project" || (u.action === "open_target" && !/\.(exe|lnk)$/i.test(u.value)) :
    kind === "app" ? u.action === "open_app" :
    kind === "site" ? u.action === "open_website" : u.action === "open_folder";
  const list = Object.values(b.uses).filter(fits).sort((x, y) => y.n - x.n || y.at - x.at);
  return list[0] ?? null;
}

/** A morning routine seen on at least 3 days and not offered yet: the apps, in order. */
export function noticedRoutine(b: Brain): string[] | null {
  const counts = new Map<string, { n: number; apps: string[] }>();
  for (const apps of Object.values(b.mornings)) {
    if (apps.length < 2) continue;
    const pair = apps.slice(0, 3);
    for (let k = 2; k <= pair.length; k++) {
      const set = pair.slice(0, k);
      const key = [...set].sort().join(" + ");
      const c = counts.get(key);
      counts.set(key, { n: (c?.n ?? 0) + 1, apps: set });
    }
  }
  const best = [...counts.entries()].filter(([key, c]) => c.n >= 3 && !b.offered.includes(key)).sort((a, z) => z[1].apps.length - a[1].apps.length || z[1].n - a[1].n)[0];
  return best ? best[1].apps : null;
}

export const routineKey = (apps: string[]) => [...apps].sort().join(" + ");
export const markOffered = (b: Brain, apps: string[]): Brain => ({ ...b, offered: [...b.offered, routineKey(apps)].slice(-100) });

// ---------- timers that survive a restart ----------

export function addTimer(b: Brain, label: string, text: string | undefined, endsAt: number): { brain: Brain; timer: SavedTimer } {
  const timer: SavedTimer = { id: b.nextId, label, text, endsAt };
  return { brain: { ...b, nextId: b.nextId + 1, timers: [...b.timers, timer].slice(-LIMITS.timers) }, timer };
}

export const removeTimer = (b: Brain, id: number): Brain => ({ ...b, timers: b.timers.filter((t) => t.id !== id) });
export const clearTimers = (b: Brain): Brain => ({ ...b, timers: [] });
/** Timers to start again after a restart, and the ones that came due while Omnex was closed. */
export function timersOnStart(b: Brain, now = Date.now()): { later: SavedTimer[]; missed: SavedTimer[] } {
  return { later: b.timers.filter((t) => t.endsAt > now), missed: b.timers.filter((t) => t.endsAt <= now) };
}
