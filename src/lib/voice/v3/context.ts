// Voice meaning ladder, rung 4: judgement from what is happening on the PC. Runs as a check on the meaning the
// built-in rules picked, only for a short list of two-meaning words (spec call 3), and says which it picked:
// - "stop": a timer just went off → stop that; music playing → stop speaking and pause the music.
// - "unpause" / "play" / "keep playing": already playing → say so (the media key toggles, so pressing it would
//   pause); nothing paused → resume the last thing played, or say nothing is paused.
// - "pause": already paused or nothing playing → say so.
// - "close it": the window in front. "open it": the last thing used, else ask which.
// Any other command is returned unchanged. The context comes from Rust (voice3_context, cached 1 s) and is
// refreshed when speech ends; the hot path only ever reads the last copy (never waits).
// Tests: tests/ui/voiceLadder.test.mjs.
import { invoke } from "@tauri-apps/api/core";
import type { Step } from "../commands.ts";
import { normalize } from "../text.ts";

export interface PcContext {
  /** "unknown" = the media session couldn't be read (then media words are left alone). */
  media: "playing" | "paused" | "none" | "unknown";
  lastMedia?: string;
  frontApp?: string;
  openApps: string[];
  timerRinging: boolean;
  lastCommand?: string;
}

/** A decision as resolve.ts makes it (kept loose here so this file needs nothing from resolve.ts). */
type Run = { kind: "run"; steps: Step[]; via: string; text: string; picked?: string };
type AnyDecision = { kind: string; steps?: Step[] };

/** A timer that went off this recently is "ringing" (its announcement is what "stop" means). */
export const RINGING_MS = 30_000;
let rangAt = -Infinity;
let lastCmd = "";
let last: PcContext | null = null;
let lastAt = -Infinity;
/** A reading older than this doesn't judge media words or "close it" (the PC may have changed). */
export const FRESH_MS = 3000;

export const noteTimerRang = (at = Date.now()) => void (rangAt = at);
export const timerRinging = (now = Date.now()) => now - rangAt < RINGING_MS;
/** The last command that ran (for the home AI and "do that again"). */
export const noteCommand = (text: string) => void (lastCmd = text);

/** Rust's answer → the context (null = Rust didn't answer). */
export function contextFrom(raw: { media?: string; lastMedia?: string | null; frontApp?: string | null; openApps?: string[] } | null, o: { now?: number; lastCommand?: string } = {}): PcContext {
  const media = raw && ["playing", "paused", "none"].includes(String(raw.media)) ? (raw.media as PcContext["media"]) : "unknown";
  return { media, lastMedia: raw?.lastMedia || undefined, frontApp: raw?.frontApp || undefined, openApps: Array.isArray(raw?.openApps) ? raw!.openApps : [], timerRinging: timerRinging(o.now), lastCommand: o.lastCommand || undefined };
}

/** Reads the PC now (fire and forget on the hot path; the result is kept for `lastContext`). */
export async function refreshContext(): Promise<PcContext> {
  const raw = await invoke<Parameters<typeof contextFrom>[0]>("voice3_context").catch(() => null);
  noteReading(contextFrom(raw, { lastCommand: lastCmd }));
  return last!;
}

export function noteReading(c: PcContext, at = Date.now()) {
  last = c;
  lastAt = at;
}

/** The last reading, with the timer state as of now (undefined before the first reading). */
export function lastContext(now = Date.now()): PcContext | undefined {
  if (!last) return undefined;
  const fresh = now - lastAt <= FRESH_MS;
  return { ...last, media: fresh ? last.media : "unknown", frontApp: fresh ? last.frontApp : undefined, timerRinging: timerRinging(now), lastCommand: lastCmd || undefined };
}

const only = (steps: Step[] | undefined, action: string, op?: string) => steps?.length === 1 && steps[0].action === action && (op === undefined || steps[0].args.op === op);
const run = (d: AnyDecision, steps: Step[], picked: string) => ({ ...(d as Run), steps, picked, via: "context" });
const none = (reply: string) => ({ kind: "none" as const, suggestions: [] as string[], reply });

/** Adjusts a built-in meaning by what is happening (only for the two-meaning words above). */
export function applyContext<D extends AnyDecision>(d: D, text: string, c: PcContext): D | ReturnType<typeof run> | ReturnType<typeof none> {
  if (d.kind !== "run" || !d.steps) return d;
  const n = normalize(text);
  const media = c.media;
  if (only(d.steps, "stop") && /^(stop|stop it|stop that)$/.test(n)) {
    if (c.timerRinging) return run(d, [{ action: "stop", args: {} }], "Stopped the timer.");
    if (media === "playing") return run(d, [{ action: "stop", args: {} }, { action: "media", args: { op: "pause" } }], "Stopped the music.");
    return d;
  }
  if (only(d.steps, "media", "play")) {
    if (media === "playing") return none("It's already playing.");
    // No media session seen: resume the last thing if known; otherwise press play anyway, because many players
    // (games, some apps) never show a session to Windows (live 2026-12-25: Media Player open, session "none").
    if (media === "none") return c.lastMedia ? run(d, [{ action: "play_media", args: { query: c.lastMedia } }], `Nothing was paused, so I played ${c.lastMedia}.`) : run(d, d.steps, "Pressed play.");
    return d;
  }
  if (only(d.steps, "media", "pause")) {
    if (media === "paused") return none("It's already paused.");
    if (media === "none") return run(d, d.steps, "Pressed pause.");
    return d;
  }
  const st = d.steps[0];
  if (d.steps.length === 1 && st.action === "window" && st.args.op === "close" && !st.args.name && c.frontApp) {
    return run(d, [{ action: "window", args: { op: "close", name: c.frontApp } }], `Closing ${c.frontApp}.`);
  }
  if (d.steps.length === 1 && st.action === "open_app" && /^(it|that|this|this one|that one)$/.test(normalize(String(st.args.name ?? "")))) {
    return run(d, [{ action: "open_app", args: {}, missing: "name", ask: "Open which app?" }], "");
  }
  return d;
}
