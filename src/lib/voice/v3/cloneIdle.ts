// Justin's voice on demand (owner, 2026-12-29: "offload justin"): the settings and the status line for the Voice
// page. The work happens in Rust (src-tauri/src/clone_voice): the voice-copy model (about 2.6 GB of graphics
// memory) unloads after some idle minutes, loads again when a line needs it, and set lines play from a disk cache.
// These mirror clone_voice/plan.rs. Loaded lazily. Tests: tests/ui/cloneIdle.test.mjs.

export const IDLE_KEY = "device.voice.cloneIdleMins";
export const NOT_READY_KEY = "device.voice.cloneNotReady";
export const IDLE_DEFAULT = 5;
export const IDLE_MAX = 240;
/** How long "use the fast voice" waits for Justin before the fast voice says the line. */
export const FAST_WAIT_S = 6;

/** Minutes with no Justin line before his model unloads: a whole number 0..240 (0 = never); else 5. */
export function parseIdleMins(raw: string | undefined | null): number {
  const t = (raw ?? "").trim();
  if (!/^\d+$/.test(t)) return IDLE_DEFAULT;
  const n = Number(t);
  return n <= IDLE_MAX ? n : IDLE_DEFAULT;
}

/** What a typed value saves as: clamped to 0..240, whole minutes; empty or not a number keeps the default. */
export function idleInput(typed: string): number {
  const n = Math.round(Number(typed.trim()));
  if (typed.trim() === "" || !Number.isFinite(n)) return IDLE_DEFAULT;
  return Math.max(0, Math.min(IDLE_MAX, n));
}

export type NotReady = "fast" | "wait";
export const parseNotReady = (raw: string | undefined | null): NotReady => ((raw ?? "").trim() === "wait" ? "wait" : "fast");

export const NOT_READY_CHOICES: { id: NotReady; label: string }[] = [
  { id: "fast", label: `Wait up to ${FAST_WAIT_S} s, then use the fast voice` },
  { id: "wait", label: "Wait for Justin's voice" },
];

/** What the Rust side reports (clone_voice "status"). */
export interface CloneStatus {
  loaded: boolean;
  loading: boolean;
  ours: boolean;
  lines: number;
  bytes: number;
  idleMins: number;
  notReady: NotReady;
  idleSecs: number;
  queued: number;
  unloads: number;
  line: string;
}

/** "Justin's voice: loaded, 42 lines cached" plus what's useful next to it. */
export function statusText(s: CloneStatus | null): string {
  if (!s) return "Justin's voice: checking…";
  const state = s.loading ? "loading" : s.loaded ? "loaded" : "unloaded";
  const bits = [`Justin's voice: ${state}, ${s.lines} line${s.lines === 1 ? "" : "s"} cached`];
  if (s.bytes > 0) bits.push(`${(s.bytes / 1048576).toFixed(1)} MB`);
  if (s.queued > 0) bits.push(`${s.queued} waiting to be made`);
  if (s.loaded && !s.ours) bits.push("started outside Omnex, so it stays loaded");
  else if (s.loaded && s.idleMins > 0) bits.push(`unloads after ${s.idleMins} min idle`);
  return bits.join(" · ");
}
