// Camera: more than one person in view (spec 2026-12-26-camera-companion-next.md, row 5: "all four, as options").
// Main user lock (the default): only the closest, most centered person's hands count. Face recognition (opt-in, set
// up step by step): gestures and greetings only for people you named. Guest mode: when a second person appears,
// gestures pause and CRT Bot keeps it down. Anyone: everyone's hands count (the old behavior). Raw `camera.people.*`
// keys; the face data itself is never a setting (faceId.ts keeps it on this PC). Pure: tests/ui/cameraPeople.test.mjs.
import { cameraKey } from "../settings.ts";

export type PeopleMode = "lock" | "recognize" | "guest" | "anyone";
export const PEOPLE_MODES: PeopleMode[] = ["lock", "recognize", "guest", "anyone"];
/** Guest mode: polite (short lines in his bubble, fewer comments) or quiet (no lines at all). */
export type GuestBot = "polite" | "quiet";
/** Face recognition: how close a face must be to the pictures you set up. */
export type Strict = "easy" | "normal" | "strict";

export interface PeopleCfg {
  mode: PeopleMode;
  guestBot: GuestBot;
  /** Face recognition: say hi by name (else a plain hi, still only for people it knows). */
  greetName: boolean;
  strict: Strict;
}

export const DEFAULT_PEOPLE: PeopleCfg = { mode: "lock", guestBot: "polite", greetName: true, strict: "normal" };

export const MODE_LABEL: Record<PeopleMode, string> = { lock: "Only me (main user lock)", recognize: "People I set up (face recognition)", guest: "Guest mode", anyone: "Anyone" };
export const MODE_HINT: Record<PeopleMode, string> = {
  lock: "Only the person closest to the camera and most centered can use gestures and mouse mode. Others are ignored. No face recognition.",
  recognize: "Gestures, mouse mode and greetings only work for people you set up, and CRT Bot can greet them by name. Face data stays on this PC.",
  guest: "When a second person shows up, gestures pause and CRT Bot keeps it down until they leave.",
  anyone: "Anyone in view can use gestures, like before.",
};
export const GUEST_LABEL: Record<GuestBot, string> = { polite: "Polite (short, bubble only)", quiet: "Quiet (no lines)" };
export const STRICT_LABEL: Record<Strict, string> = { easy: "Easy", normal: "Normal", strict: "Strict" };
/** How much a strictness moves the match bar. */
export const STRICT_SHIFT: Record<Strict, number> = { easy: -0.03, normal: 0, strict: 0.03 };

const pick = <T extends string>(v: string | undefined, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

export function decodePeople(raw: Record<string, string | undefined>): PeopleCfg {
  const d = DEFAULT_PEOPLE;
  const r = (k: string) => raw[cameraKey(`people.${k}`)];
  return {
    mode: pick(r("mode"), PEOPLE_MODES, d.mode),
    guestBot: pick(r("guestBot"), ["polite", "quiet"] as const, d.guestBot),
    greetName: r("greetName") === "0" ? false : r("greetName") === "1" ? true : d.greetName,
    strict: pick(r("strict"), ["easy", "normal", "strict"] as const, d.strict),
  };
}

/** The camera needs to find faces for this mode (all but "anyone"). */
export const needsFaces = (m: PeopleMode) => m !== "anyone";
