// Camera Part 4b in the window: what the self-improve loop keeps next to the learned profile: the version history
// (each with its networks, picks, drawing variations and thresholds), the live accuracy monitor and the dashboard's
// numbers. Stored in this window's localStorage per person (the owner's profile keeps the plain key; "it's Sam"
// switches to Sam's), never synced, like the learned profile. Puts the live version's networks into the hand reader
// and the pen. No imports from learn.ts (it imports this). Advanced calibration: everything here and the learned
// profile are kept per person and per setup (camera + light, setups.ts), plus your custom gestures and body examples.
import { tune } from "../../companion/tune";
import type { Brain } from "./brain";
import { setPenNet } from "./penGate";
import { decodeHistory, emptyHistory, liveVersion, noteLive, penProb, pushVersion, rollback, rollbackSpan, shouldRollback, type History, type Version } from "./improve";
import { dayKey, decodeTrend, emptyTrend, noteLearned, noteTrend, type Trend } from "./trend";
import { cleanPerson, personKey as keyFor } from "./person";
import { setupSuffix } from "./setups";
import { decodeCustom, upsertCustom, type CustomGesture } from "./custom";

export const SMART_KEY = "omnex.camera.smart.v1";

/** The person whose camera data is in use ("me" = the owner). */
let person = "me";
export const personNow = () => person;
/** The key that keeps `base` for a person (the same rule as the calibration profiles: the owner keeps the plain key). */
export const personKey = (base: string, id = person) => keyFor(base, id) + setupSuffix(setup);
/** The setup in use (camera + light; "default" = the first one). */
let setup = "default";
export const setupNow = () => setup;
/** Switches the setup (the caller reloads the learned profile too). */
export function setSmartSetup(id: string) {
  setup = /^[a-z0-9-]{1,40}$/.test(id) ? id : "default";
  hist = null;
  trend = null;
  extra = null;
}

let hist: History | null = null;
let trend: Trend | null = null;
/** Custom gestures (per person, all setups) and body examples for game moves (per setup). */
interface Extra {
  custom: CustomGesture[];
  body: { l: string; p: number[][]; t: number }[];
}
let extra: Extra | null = null;
const CUSTOM_KEY = "omnex.camera.custom.v1";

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

function loadExtra(): Extra {
  if (extra) return extra;
  let c: unknown = [];
  let b: unknown = [];
  try {
    c = JSON.parse(localStorage.getItem(keyFor(CUSTOM_KEY, person)) || "[]");
    b = JSON.parse(localStorage.getItem(personKey(SMART_KEY) + ".body") || "[]");
  } catch {
    // nothing saved
  }
  const body = (Array.isArray(b) ? b : []).filter((x) => x && typeof x.l === "string" && Array.isArray(x.p)).slice(-200) as Extra["body"];
  extra = { custom: decodeCustom(c), body };
  return extra;
}
function saveExtra() {
  try {
    localStorage.setItem(keyFor(CUSTOM_KEY, person), JSON.stringify(extra?.custom ?? []));
    localStorage.setItem(personKey(SMART_KEY) + ".body", JSON.stringify(extra?.body ?? []));
  } catch {
    // full or private mode
  }
}
export const customGestures = (): CustomGesture[] => loadExtra().custom;
export function saveCustom(g: CustomGesture) {
  const x = loadExtra();
  extra = { ...x, custom: upsertCustom(x.custom, g) };
  saveExtra();
}
export function deleteCustom(id: string) {
  const x = loadExtra();
  extra = { ...x, custom: x.custom.filter((g) => g.id !== id) };
  saveExtra();
}
export const bodyExamples = () => loadExtra().body;
export function addBodyExample(l: string, p: number[][], t = Date.now()) {
  const x = loadExtra();
  extra = { ...x, body: [...x.body, { l, p: p.map((q) => q.map((v) => Math.round(v * 1000) / 1000)), t }].slice(-200) };
  saveExtra();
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
  extra = null;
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
    const span = rollbackSpan(hist);
    const back = rollback(hist, now);
    if (back) {
      hist = back;
      rolled = true;
      lastSpan = span;
    }
  }
  save();
  return rolled;
}

/** Calibration limits fix 4: the examples the last rollback should take back (learn.ts asks once). */
let lastSpan: { since: number; until: number } | null = null;
export function takeRollbackSpan() {
  const s = lastSpan;
  lastSpan = null;
  return s;
}

/** Fix 7: a live check that only feeds the dashboard numbers and drift (drawings, expression answers), not the hand
 *  reader's rollback monitor. */
export function noteTrendOnly(right: boolean, keys: string[], now = Date.now()) {
  load();
  trend = noteTrend(trend as Trend, keys, right, dayKey(now));
  save();
}

export function noteLearnedNow(n = 1, now = Date.now()) {
  load();
  trend = noteLearned(trend as Trend, dayKey(now), n);
  save();
}

/** Goes back to a version (the dashboard's "Use this one"). */
export function rollbackTo(id: number): boolean {
  const span = rollbackSpan(smartHistory(), id);
  const back = rollback(smartHistory(), Date.now(), id);
  if (!back) return false;
  hist = back;
  lastSpan = span;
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
