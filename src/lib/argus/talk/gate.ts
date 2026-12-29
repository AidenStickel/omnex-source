// Argus's one gate for everything it says without being asked (owner's answer 1, 2026-12-27). Every unprompted line
// from any part of Argus (briefings, Guardian warnings, away news, tips, comments) goes through `gate()` first;
// say.ts `argusSay()` is the runtime wrapper the other parts call. Pure: tests in tests/ui/argusTalk.test.mjs.
//   "matters" (default): important and urgent lines, and the briefings the owner left on; ordinary lines at most
//                        once every 20 minutes per part; small talk never.
//   "very":              everything, a few minutes apart per part.
//   "asked":             only critical warnings (overheating, someone at the PC); everything else waits for a question.
// In a full-screen game only critical lines speak (high ones show as a panel); while the owner is away a line is held
// for when they're back; quiet (hush mode, quiet hours, Silent) shows panels and keeps the voice off.
import type { Proactivity } from "./settings.ts";

export type Priority = "low" | "normal" | "high" | "critical";
export type LineKind = "briefing" | "alert" | "tip" | "comment" | "info";

export interface Unprompted {
  /** Which part says it ("briefing", "guardian", "away", "tips"…): spacing is per part. */
  source: string;
  priority: Priority;
  kind?: LineKind;
}

export interface GateCtx {
  proactivity: Proactivity;
  now: number;
  /** Voice off for now (hush mode, quiet hours, Silent, whisper doesn't count). */
  quiet: boolean;
  /** A full-screen game or video is in front. */
  fullscreen: boolean;
  /** The owner isn't at the PC (camera or idle time). */
  away: boolean;
}

export interface GateDecision {
  allow: boolean;
  speak: boolean;
  show: boolean;
  /** Not now, but keep it for when the owner is back. */
  hold: boolean;
  reason: string;
}

/** Ordinary lines from one part, at least this far apart (ms). */
export const GAP_MS: Record<Proactivity, number> = { matters: 20 * 60000, very: 3 * 60000, asked: Number.POSITIVE_INFINITY };
/** Any two unprompted lines at least this far apart, except critical ones (ms). */
export const ANY_GAP_MS = 20000;

const deny = (reason: string, hold = false): GateDecision => ({ allow: false, speak: false, show: false, hold, reason });

/** Pure decision for one line. `last` holds when each part (and "*" = any part) last spoke up. */
export function gate(u: Unprompted, c: GateCtx, last: Record<string, number> = {}): GateDecision {
  const p = u.priority;
  if (p === "critical") return { allow: true, speak: true, show: true, hold: false, reason: "critical" };
  if (c.away) return deny("away: told when you're back", p !== "low");
  if (c.proactivity === "asked") return deny("only when asked");
  if (c.fullscreen && p !== "high") return deny("full-screen game or video", p === "normal" && u.kind !== "comment");
  const since = c.now - (last["*"] ?? Number.NEGATIVE_INFINITY);
  if (since < ANY_GAP_MS && p !== "high") return deny("just spoke");
  if (c.proactivity === "matters") {
    if (p === "low") return deny("small talk is off");
    if (p === "normal" && u.kind !== "briefing" && c.now - (last[u.source] ?? Number.NEGATIVE_INFINITY) < GAP_MS.matters) return deny("spoke recently");
  } else if (p !== "high" && c.now - (last[u.source] ?? Number.NEGATIVE_INFINITY) < GAP_MS.very) return deny("spoke recently");
  const speak = !c.quiet && !(c.fullscreen && p === "high");
  return { allow: true, speak, show: true, hold: false, reason: speak ? "ok" : "shown only" };
}

/** The gate's memory: when each part last spoke up. */
export class GateLog {
  last: Record<string, number> = {};
  /** Lines held while the owner was away (newest last, at most 20). */
  held: { text: string; u: Unprompted; at: number }[] = [];

  decide(u: Unprompted, c: GateCtx): GateDecision {
    return gate(u, c, this.last);
  }

  /** It was said (or shown): spacing starts now. */
  note(u: Unprompted, now: number) {
    this.last[u.source] = now;
    this.last["*"] = now;
  }

  hold(text: string, u: Unprompted, now: number) {
    this.held = [...this.held.filter((h) => h.text !== text), { text, u, at: now }].slice(-20);
  }

  /** The held lines (and forgets them): for "welcome back". */
  takeHeld(): string[] {
    const out = this.held.map((h) => h.text);
    this.held = [];
    return out;
  }
}
