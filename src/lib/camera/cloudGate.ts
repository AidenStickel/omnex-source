// Camera gap 1: the local / cloud setting works on every feature. For presence, gestures and expressions, "Cloud
// allowed" lets a cloud vision model double-check an unsure reading, at most once every 30 s; local stays the
// default. Show-and-ask, scanning and recording ask the local model first and use the cloud only as the setting
// allows. Pure: tests/ui/cameraReact.test.mjs.
import type { Where } from "./settings.ts";

/** At most one cloud double-check every `everyMs` (30 s). */
export class CloudGate {
  private last = -Infinity;
  everyMs: number;
  constructor(everyMs = 30000) {
    this.everyMs = everyMs;
  }
  /** True (and starts the wait) when a double-check may go now. */
  take(now: number): boolean {
    if (now - this.last < this.everyMs) return false;
    this.last = now;
    return true;
  }
}

/** May an unsure background reading (presence, gesture, expression) be double-checked in the cloud? Only "Cloud
 *  allowed": "Local + cloud when I ask" never sends background pictures, since nobody asked. */
export const doubleCheckOk = (where: Where) => where === "cloud";

/** What a picture question does under each choice: local only; local, and the cloud when you ask for it; local,
 *  and the cloud by itself when the local model can't answer. */
export function lookRoute(where: Where, askedCloud: boolean, localFailed: boolean): "local" | "cloud" | "none" {
  if (where === "ask" && askedCloud) return "cloud";
  if (!localFailed) return "local";
  return where === "cloud" ? "cloud" : "none";
}

/** A cloud answer to a yes / no question: true, false or null (unclear). */
export function yesNo(answer: string): boolean | null {
  const a = answer.trim().toLowerCase().replace(/^[^a-z]+/, "");
  if (/^(yes|yeah|yep|correct|true)\b/.test(a)) return true;
  if (/^(no|nope|not|false)\b/.test(a)) return false;
  return null;
}

/** The yes / no question for a double-check. */
export function checkQuestion(kind: "person" | "sign" | "expr", label: string): string {
  if (kind === "person") return "Is a person sitting in front of this webcam? Answer only yes or no.";
  if (kind === "sign") return `Is the person in this webcam picture showing this hand sign: ${label}? Answer only yes or no.`;
  return `Does the person in this webcam picture look like this: ${label}? Answer only yes or no. Don't describe or identify the person.`;
}
