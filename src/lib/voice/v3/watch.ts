// Voice meaning ladder: "watch what I do" (spec section B, call 4). After a phrase failed, for 15 s Omnex
// compares the state before and after — no keyboard hook, nothing system-wide: the Windows media session
// (playing / paused), the open apps (as voice3_windows reads them), the Omnex page, and a command typed in the
// voice box. Exactly one clear change is a link (phrase → that action); learning.ts uses a link only after the
// same link was seen twice. Tests: tests/ui/voiceLearnMore.test.mjs.
import type { Step } from "../commands.ts";
import { normalize } from "../text.ts";
import { lastContext, refreshContext, type PcContext } from "./context.ts";
import type { Decision } from "./resolve.ts";

export const WATCH_MS = 15_000;

export type Seen = Pick<PcContext, "media" | "openApps"> & Partial<PcContext> & { page: string };
export interface Link { said: string; steps: Step[] }

let watching: { said: string; at: number; before: Seen } | null = null;

/** The one action that explains the change from `a` to `b`, or null (nothing, or more than one thing). */
export function diffContext(a: Seen, b: Seen): Step[] | null {
  const found: Step[] = [];
  if (a.page !== b.page && b.page) found.push({ action: "open_page", args: { page: b.page } });
  if (a.media !== b.media && a.media !== "unknown" && b.media !== "unknown") {
    if (b.media === "playing") found.push({ action: "media", args: { op: "play" } });
    else if (a.media === "playing" && b.media === "paused") found.push({ action: "media", args: { op: "pause" } });
  }
  const was = new Set(a.openApps.map(normalize));
  const now = new Set(b.openApps.map(normalize));
  for (const app of now) if (!was.has(app)) found.push({ action: "open_app", args: { name: app } });
  for (const app of was) if (!now.has(app)) found.push({ action: "window", args: { op: "close", name: app } });
  return found.length === 1 ? found : null;
}

/** A phrase failed: remember what things looked like. */
export function startWatch(failed: string, before: Seen, now = Date.now()) {
  watching = { said: normalize(failed), at: now, before };
}

const take = (now: number) => {
  const w = watching;
  watching = null;
  return w && now - w.at <= WATCH_MS && w.said ? w : null;
};

/** The end of the window: the link the change makes, or null. A watch ends once. */
export function endWatch(after: Seen, now = Date.now()): Link | null {
  const w = take(now);
  const steps = w ? diffContext(w.before, after) : null;
  return w && steps ? { said: w.said, steps } : null;
}

/** A command typed in the voice box during the window: what it ran is the link. */
export function endWatchTyped(d: Decision, now = Date.now()): Link | null {
  if (!watching) return null;
  const w = take(now);
  return w && d.kind === "run" && normalize(d.text) !== w.said ? { said: w.said, steps: d.steps } : null;
}

/** The controller's hook after "I don't have that command": watch for 15 s, then learn the link if any. */
export function watchFailure(failed: string, page: () => string, learn: (l: Link) => void) {
  const now = Date.now();
  startWatch(failed, { media: "unknown", openApps: [], ...lastContext(), page: page() }, now);
  const t = setTimeout(() => {
    if (watching?.at !== now) return;
    void refreshContext().then((c) => {
      const l = endWatch({ ...c, page: page() }, now + WATCH_MS);
      if (l) learn(l);
    });
  }, WATCH_MS);
  (t as { unref?: () => void }).unref?.();
}
