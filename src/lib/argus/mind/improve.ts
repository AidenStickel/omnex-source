// Argus Mind self-improvement (answer 19) and own skills (answer 13). Setting `argus.selfImprove`:
// - "overnight" (default): at night, while the PC is idle (the voice autopilot's rule: 10 minutes without input,
//   not in Game mode), Argus turns the things it couldn't do into new local skills and tests them. Small changes
//   apply on their own (tidying its list of misses, re-testing waiting skills); big changes (a new skill) wait for
//   the owner's approval in the Argus mind card.
// - "auto": the same job, and a new skill that passes its test is turned on by itself (never trusted, never
//   allowed risky tools; the owner can turn it off).
// - "asked": nothing runs by itself; "improve yourself" runs the job now.
// Plain code decides everything here. Tests: tests/ui/argusMind.test.mjs.
import type { SelfImprove } from "./settings.ts";

export interface Miss { text: string; at: number; n: number }
export interface Pending { name: string; description: string; from: string; test: "yes" | "partly" | "no" | ""; at: number }
export interface ImproveState { lastRun: number; misses: Miss[]; pending: Pending[] }

export const STATE_KEY = "argus.mind.improve";
export const EMPTY: ImproveState = { lastRun: 0, misses: [], pending: [] };
const DAY = 86_400_000;

export function parseState(raw: string | undefined | null): ImproveState {
  try {
    const j = JSON.parse(raw ?? "");
    return { lastRun: Number(j.lastRun) || 0, misses: Array.isArray(j.misses) ? j.misses.slice(0, 40) : [], pending: Array.isArray(j.pending) ? j.pending.slice(0, 20) : [] };
  } catch {
    return { ...EMPTY, misses: [], pending: [] };
  }
}

/** Replies that mean Argus couldn't do what was asked. */
export const CANT = /\b(i can'?t|i cannot|i don'?t know how|i'm not able|i am not able|omnex doesn'?t know how|i don'?t have that command|not something i can do)\b/i;

/** A request's gist, so "can you order pizza" and "order a pizza please" count as one miss. */
export function gist(text: string): string {
  return text.toLowerCase().replace(/^(hey )?(argus|omnex|computer)[, ]+/, "").replace(/\b(can|could|would|will) you\b|\bplease\b|\bfor me\b|\b(a|an|the|some|my)\b/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Notes one miss (same gist = counted again), newest first, at most 40, none older than 30 days. */
export function noteMiss(s: ImproveState, text: string, now = Date.now()): ImproveState {
  const g = gist(text);
  if (g.split(" ").length < 2) return s;
  const old = s.misses.find((m) => gist(m.text) === g);
  const rest = s.misses.filter((m) => m !== old && now - m.at < 30 * DAY);
  return { ...s, misses: [{ text: old?.text ?? text, at: now, n: (old?.n ?? 0) + 1 }, ...rest].slice(0, 40) };
}

/** Whether the job may run now. */
export function due(mode: SelfImprove, s: ImproveState, idle: { idleSecs: number; gameMode: boolean }, now = Date.now(), askedNow = false): boolean {
  if (askedNow) return true;
  if (mode === "asked") return false;
  const h = new Date(now).getHours();
  const night = h >= 1 && h < 6;
  return night && now - s.lastRun > 20 * 3_600_000 && !idle.gameMode && idle.idleSecs >= 600;
}

/** Misses worth a skill: asked twice or more (or once when the owner asked for the job), not already waiting. */
export function skillTargets(s: ImproveState, askedNow = false, max = 2): Miss[] {
  const waiting = new Set(s.pending.map((p) => gist(p.from)));
  return s.misses.filter((m) => (m.n >= 2 || askedNow) && !waiting.has(gist(m.text))).sort((a, b) => b.n - a.n).slice(0, max);
}

/** A local skill's name for a request: lowercase words and dashes ("order pizza" → "argus-order-pizza"). */
export function skillName(text: string): string {
  const words = gist(text).split(" ").filter((w) => w.length > 1).slice(0, 4);
  return `argus-${words.join("-") || "helper"}`.slice(0, 48).replace(/-+$/, "");
}

/** After the test: turn it on now (auto + passed) or wait for the owner. */
export const afterTest = (mode: SelfImprove, result: string): "enable" | "wait" => (mode === "auto" && result === "yes" ? "enable" : "wait");

export const pendingLine = (p: Pending[]) => (p.length ? `${p.length} new skill${p.length === 1 ? "" : "s"} wait${p.length === 1 ? "s" : ""} for your OK: ${p.map((x) => x.name.replace(/^argus-/, "").replace(/-/g, " ")).join(", ")}.` : "No new skills are waiting.");

export const MODE_LABEL: Record<SelfImprove, string> = {
  overnight: "Overnight, big changes wait for my OK",
  auto: "Fully automatic",
  asked: "Only when I ask",
};
