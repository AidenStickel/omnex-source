// Gesture doctor: why a gesture didn't fire, in plain words, for the live overlay and after a "Missed?". The rule
// tracker says it per picture (gestures.ts GDiag); the loop adds what happened after a gesture was seen (it does
// nothing in this context, mouse or guest mode stopped it) and how sure the camera was about the hand.
// Pure: tests/ui/gestureDoctor.test.mjs.
import { GESTURE_LABEL, type Gesture, type WhyCode } from "../gestures.ts";

export type Why = WhyCode | "lowConf" | "noAction" | "gated" | "airBusy" | "unknown";

export const WHY_TEXT: Record<Why, string> = {
  "": "It worked.",
  noHand: "No hand found: keep your hand in view of the camera.",
  shape: "Your hand wasn't open or pointing during the move.",
  tooShort: "Too short: move your hand farther.",
  tooSlow: "Too slow: make the move a bit quicker.",
  notOneWay: "It went back and forth: swipe one way only.",
  tooVertical: "Too much up or down: keep the move level.",
  fewTurns: "Not enough side-to-side turns: wave a little longer.",
  tooWide: "The wave was too wide: keep it smaller.",
  notHeld: "Not held long enough: hold it for a moment.",
  moved: "Your hand moved while holding it: keep it still.",
  unsteady: "The direction wobbled: hold the point steady.",
  angle: "Not sideways enough: point more to the side.",
  off: "That gesture is turned off in the gesture manager.",
  cooldown: "Too soon after the last gesture: wait a moment.",
  latched: "It already fired: change your hand to fire it again.",
  lowConf: "The camera wasn't sure about your hand: more light, or come a little closer.",
  noAction: "It was seen, but it does nothing here.",
  gated: "Mouse mode or guest mode stopped it.",
  airBusy: "An air drawing was under way, so gestures waited.",
  unknown: "The camera saw your hand but no gesture came close.",
};

/** Misses that aren't the gesture's fault (it was turned off, it fired already). */
export const NOT_A_MISS = new Set<Why>(["", "off", "latched", "cooldown"]);

export interface WhyNote {
  g: Gesture;
  why: Why;
  /** How close it came (0..1). */
  prog: number;
  at: number;
}

/** "Swipe left: too short: move your hand farther. (70% of the way)". */
export function whyLine(n: Pick<WhyNote, "g" | "why" | "prog">): string {
  const pct = n.why && n.why !== "noHand" && n.prog > 0 && n.prog < 1 ? ` (${Math.round(n.prog * 100)}% of the way)` : "";
  return `${GESTURE_LABEL[n.g]}: ${WHY_TEXT[n.why] ?? WHY_TEXT.unknown}${pct}`;
}

/** The likely reason a gesture you meant didn't fire, from what the doctor noted in the last seconds: its own
 *  closest attempt, else no hand, else the camera being unsure. */
export function whyFor(g: Gesture, notes: Map<Gesture, WhyNote>, o: { now: number; handSeen: boolean; lowConf: boolean; windowMs?: number }): WhyNote {
  const n = notes.get(g);
  if (n && o.now - n.at <= (o.windowMs ?? 8000)) return n;
  if (!o.handSeen) return { g, why: "noHand", prog: 0, at: o.now };
  if (o.lowConf) return { g, why: "lowConf", prog: 0, at: o.now };
  return { g, why: "unknown", prog: 0, at: o.now };
}
