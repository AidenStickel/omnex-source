// Companion Part 1c, the alerts it raises by itself (pure; statusWatch.ts runs it every ~45 s on a fresh snapshot):
// near a limit at the owner's thresholds (default 80 / 90 / 98%: worried, then sweating), the weekly 95% warning,
// the 98% "time for the handoff" offer, a limit reset (cheer), and jobs that finish, fail (plain words + a fix) or
// need you. At 98% with a job running it asks: switch account, pause the job, or keep going? Quiet hours keep
// everything silent except 98% and "needs you", which still show (no sound). Tests: tests/ui/companionStatusAlerts.test.mjs.
import { brand, failLine, isWeekly, running, scrub, winLabel, type Job, type Snap } from "./statusFmt.ts";
import { tune } from "./tune.ts";

export type UsageMood = "relaxed" | "worried" | "sweating";
export type AlertKind = "near" | "weekly95" | "handoff" | "reset" | "done" | "failed" | "needs" | "limit98";
export interface AlertAction { label: string; op: string; arg: string }
export interface Alert {
  kind: AlertKind;
  key: string;
  say: string;
  /** Chime level 1–3 (0 = none). */
  level: number;
  /** What the companion does: worried, sweat, cheer, happy, sorry. */
  react: "worried" | "sweat" | "cheer" | "happy" | "sorry";
  /** Shown even in quiet hours (no sound): 98% and "needs you". */
  urgent: boolean;
  actions: AlertAction[];
  /** A question that waits for an answer (the 98% one, the handoff offer). */
  ask?: { kind: "limit98" | "confirm"; op: string; arg: string };
}
export interface WatchState {
  primed: boolean;
  /** Per plan window ("claude-cli:five_hour"): the highest band reached, its reset and percent. */
  wins: Record<string, { band: number; reset: number; pct: number }>;
  jobs: Record<string, string>;
  /** One-off alerts already raised (handoff and the weekly warning, per window cycle). */
  once: Record<string, number>;
}
export const newWatch = (): WatchState => ({ primed: false, wins: {}, jobs: {}, once: {} });

export const HANDOFF_AT = 98;
export const WEEKLY_WARN_AT = 95;

/** "80,90,98" → [80, 90, 98] (sorted; the default when it doesn't read). */
export function parseNear(raw: string): [number, number, number] {
  const v = raw.split(",").map((x) => Number(x.trim())).filter((n) => Number.isFinite(n) && n > 0 && n <= 100).sort((a, b) => a - b);
  return v.length === 3 ? [v[0], v[1], v[2]] : [80, 90, 98];
}
/** How many thresholds a percent has reached (0–3). */
export const bandOf = (p: number, th: number[]) => th.filter((t) => p >= t).length;

/** The windows that matter: the accounts in use. */
function inUse(s: Snap) {
  return s.accounts.filter((a) => a.active && a.signedIn).flatMap((a) => a.windows.map((w) => ({ a, w, key: `${a.providerId}:${w.kind}` })));
}

/** Mood from usage: relaxed, worried at the first threshold, sweating from the second. */
export function moodFor(s: Snap, th: number[]): UsageMood {
  const b = Math.max(0, ...inUse(s).map((x) => bandOf(x.w.percent, th)));
  return b >= 2 ? "sweating" : b === 1 ? "worried" : "relaxed";
}

const A = (kind: AlertKind, key: string, say: string, level: number, react: Alert["react"], urgent = false, actions: AlertAction[] = [], ask?: Alert["ask"]): Alert => ({ kind, key, say: scrub(say), level, react, urgent, actions, ask });
const cycle = (r: number | null) => Math.round((r ?? 0) / 600000);
const jobRef = (j: Job) => `${j.kind}:${j.id}`;
const title = (j: Job) => (j.kind === "improve" ? "Improve" : j.kind === "build" ? "Build itself" : `“${j.title.slice(0, 50)}”`);

/** One watch step: the new state and the alerts to raise. The first step only takes readings (no alerts),
 *  except the 98% handoff reminder, which matters even right after Omnex starts. */
export function watchStep(prev: WatchState, s: Snap, th: number[]): { state: WatchState; alerts: Alert[] } {
  const st: WatchState = { primed: true, wins: { ...prev.wins }, jobs: {}, once: { ...prev.once } };
  const out: Alert[] = [];
  for (const { a, w, key } of inUse(s)) {
    const b = bandOf(w.percent, th);
    const was = prev.wins[key];
    const c = cycle(w.resetsAt);
    st.wins[key] = { band: b, reset: c, pct: w.percent };
    const name = `${brand(a.providerId)}'s ${winLabel(w)} limit`;
    const weekly = isWeekly(w);
    const job = s.jobs.find((j) => running(j) && brand(j.ai) === brand(a.providerId)) ?? s.jobs.find(running);
    const onceKey = (k: string) => `${k}:${key}:${c}`;
    const first = (k: string) => (st.once[onceKey(k)] ? false : ((st.once[onceKey(k)] = s.at), true));
    if (!was || !prev.primed) {
      if (weekly && w.percent >= HANDOFF_AT && first("handoff")) out.push(handoff(a.providerId, key, w.percent));
      else if (weekly && w.percent >= WEEKLY_WARN_AT) first("w95");
      continue;
    }
    // A new window cycle: the limit reset.
    if (Math.abs(c - was.reset) > 3 && was.pct >= 50 && w.percent + 10 <= was.pct) {
      out.push(A("reset", key, `${name} reset. Fresh start!`, 1, "cheer"));
      continue;
    }
    if (b <= was.band) {
      if (weekly && w.percent >= WEEKLY_WARN_AT && first("w95")) out.push(A("weekly95", key, `Heads up: ${brand(a.providerId)}'s week is at ${Math.round(w.percent)}%.`, 2, "worried"));
      continue;
    }
    if (b >= 3 && job) {
      out.push(A("limit98", key, `${name} is at ${Math.round(w.percent)}% and ${title(job)} is running. Switch account, pause the job, or keep going?`, 3, "sweat", true, [{ label: "Switch", op: "limitpick", arg: "switch" }, { label: "Pause", op: "limitpick", arg: "pause" }, { label: "Keep going", op: "limitpick", arg: "keep" }], { kind: "limit98", op: "limitpick", arg: a.providerId }));
      if (weekly && w.percent >= HANDOFF_AT) first("handoff");
      continue;
    }
    if (weekly && w.percent >= HANDOFF_AT && first("handoff")) {
      out.push(handoff(a.providerId, key, w.percent));
      continue;
    }
    if (weekly && w.percent >= WEEKLY_WARN_AT && first("w95")) {
      out.push(A("weekly95", key, `Heads up: ${brand(a.providerId)}'s week is at ${Math.round(w.percent)}%.`, Math.min(3, b), b >= 2 ? "sweat" : "worried"));
      continue;
    }
    out.push(A("near", key, `${name} is at ${Math.round(w.percent)}%.`, b, b >= 2 ? "sweat" : "worried", b >= 3));
  }
  for (const j of s.jobs) {
    const ref = jobRef(j);
    const was = prev.jobs[ref];
    st.jobs[ref] = j.state;
    if (!prev.primed || was === j.state) continue;
    const open = { label: "Open it", op: "open", arg: ref };
    if (j.state === "done" && was && was !== "done") out.push(A("done", ref, `${title(j)} finished!`, 1, "cheer", false, [open]));
    else if (j.state === "fail" && (was || s.at - j.at < tune("talk.jobRecentSecs") * 1000)) out.push(A("failed", ref, failLine(j), 2, "sorry", false, [...(j.kind === "task" ? [{ label: "Retry", op: "retry", arg: ref }] : []), open]));
    else if (j.state === "need" && (was || s.at - j.at < tune("talk.jobRecentSecs") * 1000)) out.push(A("needs", ref, `${title(j)} needs you.`, 2, "worried", true, [open]));
  }
  return { state: st, alerts: out };
}

function handoff(provider: string, key: string, p: number): Alert {
  return A("handoff", key, `${brand(provider)}'s week is at ${Math.round(p)}%: time for the handoff. Write HANDOFF_NOW so the other account can carry on. Want me to open the Usage page?`, 3, "sweat", true, [{ label: "Open Usage", op: "usage", arg: "" }], { kind: "confirm", op: "handoff", arg: provider });
}

/** How an alert goes out: quiet hours hold everything but the urgent ones, which show without sound. */
export function deliver(a: Alert, quiet: boolean, sound: "chime" | "voice"): { show: boolean; speak: boolean; chime: number } {
  if (quiet) return { show: a.urgent, speak: false, chime: 0 };
  return { show: true, speak: true, chime: sound === "chime" ? a.level : 0 };
}

/** Check-ins: only alerts (never), every hour, or when you come back after 10+ idle minutes (the times are Tune
 *  everything tunables "talk.checkIn*"). */
export function checkInDue(pick: "alerts" | "hourly" | "back", last: number, idleWas: number, idleNow: number, now: number): boolean {
  if (pick === "hourly") return now - last >= tune("talk.checkInEverySecs") * 1000;
  if (pick === "back") return idleWas >= tune("talk.checkInAwaySecs") && idleNow < 60 && now - last >= tune("talk.checkInGapSecs") * 1000;
  return false;
}

/** The daily recap at a set time ("21:00"), once a day. */
export function recapDue(at: string, lastDay: string, now: number): boolean {
  const m = at.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return false;
  const d = new Date(now);
  const due = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Number(m[1]), Number(m[2])).getTime();
  return now >= due && lastDay !== d.toDateString();
}
