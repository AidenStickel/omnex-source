// argusSay: the runtime side of Argus's one proactivity gate (gate.ts). Every line Argus says without being asked
// (briefings, Guardian warnings, away news, tips) calls this from the main window:
//   await argusSay("Your graphics card is at 88 degrees.", { source: "guardian", priority: "high" },
//                  { panel: { id: "gpu-temp", title: "Graphics card", lines: ["88 °C"], ttlMs: 15000 } })
// It decides with the owner's proactivity setting, quiet modes, a full-screen game and whether they're away; a line
// held while they're away comes back with heldLines() when they return. Returns the decision.
import { emit } from "@tauri-apps/api/event";
import { TELL_EVENT } from "../../companion/events";
import { quietNow } from "../../voice/v3/quiet";
import type { GateDecision, Unprompted } from "./gate";
import type { Panel } from "./hud";
import { showPanel } from "./panels";
import { gateLog, talk } from "./state";
import { speakText } from "./talkAnswer";

/** Away: no keyboard or mouse for this long (s). */
export const AWAY_SECS = 600;

export async function argusSay(text: string, u: Unprompted, opts: { panel?: Partial<Panel> & { id?: string } } = {}): Promise<GateDecision> {
  if (!talk.argus) return { allow: false, speak: false, show: false, hold: false, reason: "Argus isn't the companion" };
  const now = Date.now();
  const d = gateLog.decide(u, { proactivity: talk.s.proactivity, now, quiet: quietNow(now), fullscreen: talk.fullscreen, away: talk.idle >= AWAY_SECS });
  if (d.hold) gateLog.hold(text, u, now);
  if (!d.allow) return d;
  gateLog.note(u, now);
  if (d.show && talk.s.panels) showPanel({ id: opts.panel?.id ?? u.source, title: opts.panel?.title ?? "Argus", lines: opts.panel?.lines ?? [text], ttlMs: opts.panel?.ttlMs ?? 15000 });
  void emit(TELL_EVENT, { op: "say", arg: text }).catch(() => {});
  if (d.speak) void speakText(text).catch(() => {});
  return d;
}

/** What was held while the owner was away (and forgets it), for "welcome back". */
export const heldLines = () => gateLog.takeHeld();
