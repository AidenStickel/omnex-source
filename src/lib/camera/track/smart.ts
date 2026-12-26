// Camera Part 4b in the window: what the self-improve loop keeps next to the learned profile: the version history
// (each with its networks, picks, drawing variations and thresholds), the live accuracy monitor and the dashboard's
// numbers. Stored in this window's localStorage per person (the owner's profile keeps the plain key; "it's Sam"
// switches to Sam's), never synced, like the learned profile. Puts the live version's networks into the hand reader
// and the pen. No imports from learn.ts (it imports this).
import { tune } from "../../companion/tune";
import type { Brain } from "./brain";
import { setPenNet } from "./penGate";
import { decodeHistory, emptyHistory, liveVersion, noteLive, penProb, pushVersion, rollback, shouldRollback, type History, type Version } from "./improve";
import { dayKey, decodeTrend, emptyTrend, noteLearned, noteTrend, type Trend } from "./trend";
import { cleanPerson, personKey as keyFor } from "./person";

export const SMART_KEY = "omnex.camera.smart.v1";

/** The person whose camera data is in use ("me" = the owner). */
let person = "me";
export const personNow = () => person;
/** The key that keeps `base` for a person (the same rule as the calibration profiles: the owner keeps the plain key). */
export const personKey = (base: string, id = person) => keyFor(base, id);

let hist: History | null = null;
let trend: Trend | null = null;

function load() {
  if (hist && trend) return;
  let o: { hist?: unknown; trend?: unknown } = {};
  try {
    o = JSON.parse(localStorage.getItem(personKey(SMART_KEY)) || "{}") ?? {};
  } catch {
    o = {};
  }
  hist = decodeHistory(o.hist);
  trend = decodeTrend(o.trend);
}

function save() {
  try {
    localStorage.setItem(personKey(SMART_KEY), JSON.stringify({ hist, trend }));
  } catch {
    // full or private mode: it lives for this session
  }
}

export function smartHistory(): History {
  load();
  return hist as History;
}
export function smartTrend(): Trend {
  load();
  return trend as Trend;
}
export const liveSmart = (): Version => liveVersion(smartHistory());

/** Switches the person (the caller reloads the learned profile too). */
export function setSmartPerson(id: string) {
  person = cleanPerson(id);
  hist = null;
  trend = null;
}

/** The live version's networks into this hand reader and the pen (unless Tune everything turned the network off). */
export function smartInto(b: Brain) {
  const v = liveSmart();
  const on = tune("track.mlp.on");
  b.smart = {
    signs: on && v.signs.mlp && v.signs.pick ? { mlp: v.signs.mlp, pick: v.signs.pick } : null,
    counts: on && v.counts.mlp && v.counts.pick ? { mlp: v.counts.mlp, pick: v.counts.pick } : null,
  };
  const pen = v.pen;
  setPenNet(on && pen ? { mode: v.penMode ?? "point", prob: (f) => penProb(pen, f) } : null);
}

/** A new version from a self-improve pass or a calibration. */
export function addVersion(v: Version) {
  hist = pushVersion(smartHistory(), v);
  save();
}

/** A live check: the reader's answer before it learned the real one. Returns true when this rolled a change back. */
export function noteLiveCheck(right: boolean, keys: string[], now = Date.now()): boolean {
  load();
  hist = { ...(hist as History), monitor: noteLive((hist as History).monitor, right) };
  trend = noteTrend(trend as Trend, keys, right, dayKey(now));
  let rolled = false;
  if (shouldRollback(hist.monitor, tune("track.monitor.minN"), tune("track.monitor.drop"))) {
    const back = rollback(hist, now);
    if (back) {
      hist = back;
      rolled = true;
    }
  }
  save();
  return rolled;
}

export function noteLearnedNow(n = 1, now = Date.now()) {
  load();
  trend = noteLearned(trend as Trend, dayKey(now), n);
  save();
}

/** Goes back to a version (the dashboard's "Use this one"). */
export function rollbackTo(id: number): boolean {
  const back = rollback(smartHistory(), Date.now(), id);
  if (!back) return false;
  hist = back;
  save();
  return true;
}

/** Forgets the networks and history (Reset everything), or only the dashboard numbers. */
export function resetSmart(what: "all" | "trend" = "all") {
  load();
  if (what === "all") hist = emptyHistory();
  trend = emptyTrend();
  save();
}

/** For Export: the history and numbers as plain data; Import puts them back (checked). */
export const exportSmart = () => ({ hist: smartHistory(), trend: smartTrend() });
export function importSmart(o: unknown) {
  const x = (o && typeof o === "object" ? o : {}) as { hist?: unknown; trend?: unknown };
  hist = decodeHistory(x.hist);
  trend = decodeTrend(x.trend);
  save();
}
