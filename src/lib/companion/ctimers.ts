// Companion timers (Part 1b), pure: the countdown sign it holds ("4:59"), "remind me at 5 pm" turned into
// seconds, and the focus timer (pomodoro 25 minutes of work, 5 of break, round and round; it guards quietly
// during work and cheers at breaks). Timers themselves are Omnex's own (v3/timers.ts); this only adds the
// companion's part. Tests: tests/ui/companionTimers.test.mjs.
import { tune, tuneDefault, tuneLine } from "./tune.ts";

/** "4:59", "1:02:03", "0:00". */
export function signText(msLeft: number): string {
  const t = Math.max(0, Math.ceil(msLeft / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** Seconds from now until a spoken clock time ("5 pm", "5 30 pm", "17 45", "noon"). Tomorrow when it has passed. */
export function secondsUntil(spoken: string, now = new Date()): number | null {
  const t = spoken.toLowerCase().replace(/['’]/g, "").replace(/[.:]/g, " ").replace(/\bo ?clock\b/, "").replace(/\s+/g, " ").trim();
  let h: number;
  let m = 0;
  if (t === "noon" || t === "midday") h = 12;
  else if (t === "midnight") h = 0;
  else {
    const x = t.match(/^(\d{1,2})(?: ?(\d{2}))? ?(am|pm|a m|p m|in the morning|in the evening|tonight|at night)?$/);
    if (!x) return null;
    h = Number(x[1]);
    m = Number(x[2] ?? 0);
    const pm = /^(pm|p m|in the evening|tonight|at night)$/.test(x[3] ?? "");
    const am = /^(am|a m|in the morning)$/.test(x[3] ?? "");
    if (h > 23 || m > 59 || ((pm || am) && (h < 1 || h > 12))) return null;
    if (pm && h < 12) h += 12;
    if (am && h === 12) h = 0;
    // "at 5" with no am/pm: the next 5 o'clock.
    if (!pm && !am && h <= 12) {
      const cand = [h % 12, (h % 12) + 12].map((hh) => at(now, hh, m)).filter((d) => d > now.getTime());
      if (cand.length) return Math.round((Math.min(...cand) - now.getTime()) / 1000);
    }
  }
  let when = at(now, h, m);
  if (when <= now.getTime()) when += 86400000;
  return Math.round((when - now.getTime()) / 1000);
}

const at = (now: Date, h: number, m: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0).getTime();

// ---------- focus timer ----------

/** The defaults; the live lengths are tunable (desk.pomoWorkSecs, desk.pomoBreakSecs). */
export const WORK_MS = tuneDefault("desk.pomoWorkSecs") * 1000;
export const BREAK_MS = tuneDefault("desk.pomoBreakSecs") * 1000;
const workMs = () => tune("desk.pomoWorkSecs") * 1000;
const breakMs = () => tune("desk.pomoBreakSecs") * 1000;
export type PomoPhase = "work" | "break";
export interface Pomo { phase: PomoPhase; endsAt: number; round: number }

export const startPomo = (now: number): Pomo => ({ phase: "work", endsAt: now + workMs(), round: 1 });

/** Moves the clock on; `changed` when a phase just ended (the companion cheers at a break, guards at work). */
export function tickPomo(p: Pomo, now: number): { pomo: Pomo; changed: PomoPhase | null } {
  if (now < p.endsAt) return { pomo: p, changed: null };
  const next: Pomo = p.phase === "work" ? { phase: "break", endsAt: p.endsAt + breakMs(), round: p.round } : { phase: "work", endsAt: p.endsAt + workMs(), round: p.round + 1 };
  // Asleep for a long time (laptop lid): skip ahead without a burst of cheers.
  if (next.endsAt <= now) return tickPomo({ ...next }, now);
  return { pomo: next, changed: next.phase };
}

export function pomoLine(phase: PomoPhase, round: number): string {
  return tuneLine(phase === "break" ? "desk.pomoBreakLines" : "desk.pomoWorkLines").split("{round}").join(String(round));
}
