// Argus Guardian, away (answers 7b and 17). Away: no keys or mouse for the set minutes, the camera saw you leave
// (and the keyboard has been still for a minute), or you said "guard my PC". Back: input again, the camera sees you
// sit down, or (face recognition) your face. While guarding, anyone using the PC or sitting down is logged, and with
// face recognition an unknown face for 5 s is logged too (local only: nothing is uploaded or recorded). The
// briefing turns what was saved into one short paragraph. Pure: tests/ui/argusGuardian.test.mjs.
import type { GuardianCfg } from "./settings.ts";
import type { Level, LogEntry } from "./types.ts";

export interface AwayInput {
  idleSecs: number;
  /** "Guard my PC" is on: only your face or "I'm back" ends it. */
  armed: boolean;
  /** The camera's presence event since the last reading. */
  presence?: "arrive" | "leave";
  /** The camera's people view (src/lib/camera/people/peopleRun.ts). */
  people?: { mode: string; people: number; who: string };
  /** A game or something full-screen is running: a controller or a film moves no mouse, so idle time doesn't count. */
  busy?: boolean;
}
export interface AwayEvent {
  type: "left" | "back" | "intruder";
  text: string;
  at: number;
}

const ARM_GRACE_MS = 15_000;
const INTRUDER_GAP_MS = 5 * 60_000;
const UNKNOWN_MS = 5000;
export const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const mins = (ms: number) => {
  const m = Math.max(1, Math.round(ms / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`;
};

export class AwayTracker {
  state: "here" | "away" = "here";
  since = 0;
  private armed = false;
  private armedAt = 0;
  private lastIntruder = -Infinity;
  private unknownSince = -1;

  private go(state: "here" | "away", now: number): AwayEvent {
    const was = this.since;
    this.state = state;
    this.since = now;
    this.unknownSince = -1;
    return state === "away" ? { type: "left", text: this.armed ? "Guarding the PC." : "You stepped away.", at: now } : { type: "back", text: `You were away for ${mins(now - was)}.`, at: now };
  }

  private intruder(text: string, now: number): AwayEvent[] {
    if (now - this.lastIntruder < INTRUDER_GAP_MS) return [];
    this.lastIntruder = now;
    return [{ type: "intruder", text, at: now }];
  }

  step(i: AwayInput, cfg: GuardianCfg, now: number): { events: AwayEvent[] } {
    const events: AwayEvent[] = [];
    if (i.armed && !this.armed) this.armedAt = now;
    const disarmed = this.armed && !i.armed;
    this.armed = i.armed;
    const face = i.people?.mode === "recognize" && i.people.people > 0 ? i.people.who : null;
    if (this.state === "here") {
      if (i.armed || (!i.busy && (i.idleSecs >= cfg.awayMins * 60 || (i.presence === "leave" && i.idleSecs >= 60)))) events.push(this.go("away", now));
      return { events };
    }
    if (disarmed || (face !== null && face !== "")) {
      events.push(this.go("here", now));
      return { events };
    }
    const watch = cfg.watchPresence && cfg.security;
    if (face === "") {
      if (this.unknownSince < 0) this.unknownSince = now;
      if (watch && now - this.unknownSince >= UNKNOWN_MS) events.push(...this.intruder(`Someone you haven't set up was at the PC at ${clock(now)}.`, now));
    } else this.unknownSince = -1;
    if (this.armed) {
      const used = i.idleSecs < 30 && now - this.armedAt > ARM_GRACE_MS && i.idleSecs * 1000 < now - this.armedAt - 5000;
      if (watch && used) events.push(...this.intruder(`Someone used the PC at ${clock(now)} while you were away.`, now));
      else if (watch && i.presence === "arrive") events.push(...this.intruder(`Someone sat down at the PC at ${clock(now)} while you were away.`, now));
      return { events };
    }
    if (i.idleSecs < 30 || i.presence === "arrive" || i.busy) events.push(this.go("here", now));
    return { events };
  }
}

const RANK: Record<Level, number> = { urgent: 2, warn: 1, info: 0 };
const TIMES = (n: number) => (n === 2 ? "twice" : `${n} times`);
export const BRIEF_SHOWN = 3;

/** "While you were away: …": the most serious first, repeats counted ("(twice)"), at most three, then how many
 *  more are in the log. Empty when there's nothing to say. */
export function briefingText(entries: LogEntry[]): string {
  const groups = new Map<string, { e: LogEntry; n: number }>();
  for (const e of entries) {
    const g = groups.get(e.text);
    if (g) {
      g.n += 1;
      if (RANK[e.level] > RANK[g.e.level]) g.e = e;
    } else groups.set(e.text, { e, n: 1 });
  }
  const list = [...groups.values()].sort((a, b) => RANK[b.e.level] - RANK[a.e.level] || a.e.at - b.e.at);
  if (!list.length) return "";
  const said = list.slice(0, BRIEF_SHOWN).map(({ e, n }) => (n > 1 ? `${e.text.replace(/[.!]$/, "")} (${TIMES(n)}).` : e.text));
  const more = list.length - said.length;
  return `While you were away: ${said.join(" ")}${more ? ` …and ${more} more thing${more === 1 ? "" : "s"} in the Guardian log.` : ""}`;
}
