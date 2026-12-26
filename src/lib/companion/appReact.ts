// Companion: screen awareness, the app reactions (owner's answer 4: "he knows the active app and reacts in
// character"). The program in front is read locally (Rust, companion_sense); its kind comes from appKinds.ts. He
// reacts once per arrival, only after the app has stayed in front a few seconds, at most every so often (the "How
// much it talks" slider halves or doubles the gap), and to the same kind of app only after a long while. Games get a
// cheer and then he goes quiet (brain.ts), videos get him sitting to watch (and dozing off in a long one), "never
// react to these apps" and Off are respected. Pure: tests/ui/companionDesktop.test.mjs.
import type { AppKind } from "./appKinds.ts";
import type { ScreenAware } from "./settings.ts";
import type { StateId } from "./types.ts";
import { tune, tuneLine, type TuneKey } from "./tune.ts";

export interface AwareState {
  kind: AppKind;
  exe: string;
  /** When this app came to the front (ms). */
  since: number;
  /** This arrival was already looked at (reacted to or skipped). */
  handled: boolean;
  /** The last reaction (ms). */
  last: number;
  byKind: Partial<Record<AppKind, number>>;
}

export const newAware = (): AwareState => ({ kind: "other", exe: "", since: 0, handled: true, last: -Infinity, byKind: {} });

export interface AppReaction {
  kind: AppKind;
  anim: StateId;
  line: string;
}

/** What he does for each kind of app (office and other: nothing). */
const REACT: Partial<Record<AppKind, { anim: StateId; line: TuneKey }>> = {
  game: { anim: "thumbsup", line: "aware.line.game" },
  coding: { anim: "tinker", line: "aware.line.coding" },
  video: { anim: "sit", line: "aware.line.video" },
  browsing: { anim: "binoculars", line: "aware.line.browsing" },
  music: { anim: "headphones", line: "aware.line.music" },
  chat: { anim: "waving", line: "aware.line.chat" },
  omnex: { anim: "happy", line: "aware.line.omnex" },
};

/** The least time between two reactions at this talk level: More halves it, Silent doubles it. */
export function reactGapMs(talk: number): number {
  const base = tune("aware.gapSecs") * 1000;
  return talk >= 3 ? base / 2 : talk <= 0 ? base * 2 : base;
}

export interface AwareCtx {
  aware: ScreenAware;
  /** The program in front, as appKinds.exeName gives it. */
  exe: string;
  kind: AppKind;
  /** "Never react to these apps". */
  never: string[];
  talk: number;
  /** Focus mode, quiet hours, asleep, a game of his own: no reactions now. */
  hush: boolean;
}

/** The reaction for the app in front now, or null. Updates `st`. */
export function appReaction(st: AwareState, now: number, c: AwareCtx): AppReaction | null {
  if (c.aware === "off") return null;
  if (c.exe !== st.exe || c.kind !== st.kind) Object.assign(st, { exe: c.exe, kind: c.kind, since: now, handled: false });
  if (st.handled || now - st.since < tune("aware.dwellSecs") * 1000) return null;
  // One look per arrival: a reaction that comes too soon is dropped, never saved for later.
  st.handled = true;
  const r = REACT[c.kind];
  if (!r || c.hush || (c.exe && c.never.includes(c.exe))) return null;
  if (now - st.last < reactGapMs(c.talk)) return null;
  if (now - (st.byKind[c.kind] ?? -Infinity) < tune("aware.kindSecs") * 1000) return null;
  st.last = now;
  st.byKind[c.kind] = now;
  return { kind: c.kind, anim: r.anim, line: tuneLine(r.line) };
}

/** A long video in front and nobody touching the mouse or keys: time to doze off. */
export function videoNap(st: AwareState, now: number, idleSecs: number, aware: ScreenAware): boolean {
  const mins = tune("aware.videoSleepMins");
  return aware !== "off" && mins > 0 && st.kind === "video" && now - st.since >= mins * 60000 && idleSecs >= 120;
}
