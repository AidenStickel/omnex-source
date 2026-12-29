// Argus JARVIS brain, Task 3: the reflex layer. A few short whole commands must work instantly and never wait for a
// model: stop, cancel, mute, volume, hands and camera on or off, "stop listening" (still behind the Fast Brain's stop
// guard) and yes or no. Everything else is understood by the brain (argus/brain), so the owner never needs a command
// list. With "instant shortcuts" on (default), a sentence the built-in matcher knows outright still runs at once too;
// a fuzzy match, several asks in one sentence, or anything unmatched goes to the brain. Pure.
// Tests: tests/ui/brainRouting.test.mjs.

const n = (t: string) => t.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9% ]+/g, " ").replace(/\s+/g, " ").trim();
const PLEASE = /^(?:(?:please|ok|okay|hey|argus|now|just)\s+)+|\s+(?:please|now|argus|thanks|thank you)$/g;

const REFLEX: RegExp[] = [
  /^(?:stop|cancel|never ?mind|nevermind|forget it|enough|quiet|be quiet|shut up|hush|silence|stop talking|thats enough|hold on|wait|pause that)$/,
  /^(?:mute|unmute)(?: (?:it|the sound|sound|the volume|volume|audio|the audio|everything|the pc|my pc|the computer))?$/,
  /^(?:sound|audio) (?:on|off)$/,
  /^(?:volume|sound) (?:up|down)(?: a bit| a little| more)?$/,
  /^(?:turn (?:it|the volume|the sound) (?:up|down)|louder|quieter|softer)$/,
  /^(?:set (?:the )?)?(?:volume|sound)(?: to| at)? \d{1,3}(?: ?%| percent)?$/,
  /^(?:turn |switch )?(?:hands|hand control|hands on screen) (?:on|off)$|^(?:turn |switch )(?:on|off) (?:the )?(?:hands|hand control)$|^hide my hands$/,
  /^(?:turn |switch )?(?:the )?(?:camera|webcam) (?:on|off)$|^(?:turn |switch )(?:on|off) (?:the )?(?:camera|webcam)$/,
  /^(?:stop listening|go to sleep|sleep mode|stop listening for now)$/,
  /^(?:yes|yeah|yep|yup|sure|do it|go ahead|please do|correct|right|affirmative|no|nope|nah|dont|no thanks|negative)$/,
];

/** A short whole command that must answer instantly. */
export function isReflex(text: string): boolean {
  const t = n(text).replace(PLEASE, "").trim();
  if (!t || t.split(" ").length > 6) return false;
  return REFLEX.some((r) => r.test(t));
}

/** Where a sentence goes: the built-in path now ("reflex"), the brain, or the older path ("old": the brain is off). */
export type Route = "reflex" | "brain" | "old";

/** How sure the built-in matcher was ("built-in", the owner's own phrasing or correction, "made for this computer"). */
const SURE = /^(?:built-in|your command|your correction|your phrasing|made for this computer)/;
const SEVERAL = /\b(?:and then|and also|then|and)\b|,/;

export interface RouteOpts {
  /** The brain setting is on and a local model is there. */
  brain: boolean;
  /** Instant shortcuts: an exact built-in match runs at once. */
  shortcuts: boolean;
  /** Program names on this PC: a built-in "open X" whose X is no known program goes to the brain. */
  apps?: string[];
}

const APP_STEPS = new Set(["open_app", "switch_app", "window"]);
/** Is this a program on the PC (or close to one's name)? Unknown when there's no list. */
export function knownApp(name: string, apps: string[] = []): boolean {
  const x = n(name);
  if (!x || !apps.length) return true;
  if (/\band\b/.test(x)) return apps.some((a) => n(a) === x);
  return apps.some((a0) => {
    const a = n(a0);
    return a === x || (x.length >= 3 && (a.startsWith(x) || x.startsWith(a) || a.includes(` ${x}`)));
  });
}

export function routeFor(text: string, d: { kind: string; via?: string; steps?: { action: string; args: Record<string, unknown> }[] }, o: RouteOpts): Route {
  if (isReflex(text)) return "reflex";
  if (!o.brain) return "old";
  const loose = (d.steps ?? []).some((s) => APP_STEPS.has(s.action) && typeof s.args.name === "string" && !knownApp(s.args.name, o.apps));
  const sure = d.kind === "run" && SURE.test(d.via ?? "") && d.via !== "built-in, several" && !loose;
  return o.shortcuts && sure && !SEVERAL.test(n(text)) ? "reflex" : "brain";
}
