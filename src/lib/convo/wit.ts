// More JARVIS wit (owner's answer 11, 2026-12-27, spec docs/superpowers/specs/2026-12-27-jarvis-next.md): Argus's
// film-style dry lines for acknowledgements, completions, errors and protocols ("As you wish, sir.", "Shall I alert
// the media?", "I've taken the liberty of…"). Calm and never mean. Wit follows the setting (neutral = plain lines,
// light = now and then, lots = most of the time, the Argus default); serious moments (work apps in front, something
// went wrong for real) stay plain. Lines don't repeat back to back. Pure: tests in tests/ui/jarvisWit.test.mjs.
import { addressOf } from "./replies.ts";
import type { Address, Wit } from "../argus/talk/settings.ts";

export type WitKind = "ack" | "done" | "error" | "protoStart" | "protoDone" | "protoFailed" | "protoSaved" | "protoDeleted";

interface Pool { plain: string[]; witty: string[] }

// {a} = ", sir" / ", Sam" / ""; {p} = the protocol's name ("House Party"); {why} = what went wrong.
export const WIT_LINES: Record<WitKind, Pool> = {
  ack: {
    plain: ["Very good{a}.", "Of course{a}.", "Right away{a}."],
    witty: ["As you wish{a}.", "At once{a}.", "Consider it handled{a}.", "With pleasure{a}.", "Your wish, my command line{a}.", "I live to serve{a}. Mostly."],
  },
  done: {
    plain: ["Done{a}.", "It's done{a}.", "All set{a}."],
    witty: ["Consider it done{a}.", "As you wish{a}. It's done.", "I've taken the liberty of seeing to it{a}.", "Done{a}. Shall I alert the media?", "Handled{a}, with my usual flair.", "Done{a}. Another triumph of modern engineering.", "Taken care of{a}. Do try to contain your excitement."],
  },
  error: {
    plain: ["That didn't work{a}: {why}", "Sorry{a}, that failed: {why}"],
    witty: ["I'm afraid that didn't go to plan{a}: {why}", "A minor setback{a}: {why}", "That one got away from me{a}: {why}", "Not my finest moment{a}: {why}"],
  },
  protoStart: {
    plain: ["Starting the {p} protocol{a}.", "Running {p} protocol{a}."],
    witty: ["Initiating {p} protocol{a}.", "{p} protocol, initiated{a}.", "As you wish{a}. Initiating {p} protocol.", "Engaging {p} protocol{a}.", "Very good{a}. {p} protocol, commencing."],
  },
  protoDone: {
    plain: ["{p} protocol complete{a}.", "{p} protocol is done{a}."],
    witty: ["{p} protocol complete{a}.", "{p} protocol is in effect{a}.", "All steps complete{a}. {p} protocol is a go.", "{p} protocol engaged{a}. I'd say that went rather well."],
  },
  protoFailed: {
    plain: ["{p} protocol finished, with problems{a}."],
    witty: ["{p} protocol mostly complete{a}, with a hiccup or two.", "{p} protocol finished{a}, though not without incident."],
  },
  protoSaved: {
    plain: ["Saved{a}. Say “run {p} protocol” to run it."],
    witty: ["Saved{a}. Say “run {p} protocol” whenever the mood strikes.", "{p} protocol is on file{a}. Say “run {p} protocol” to run it."],
  },
  protoDeleted: {
    plain: ["Deleted the {p} protocol{a}."],
    witty: ["The {p} protocol is no more{a}.", "Deleted the {p} protocol{a}. It served us well."],
  },
};

/** The chance a witty line is picked (same scale as replies.ts WIT_CHANCE). */
export const WIT_ODDS: Record<Wit, number> = { neutral: 0, light: 0.35, lots: 0.75 };

export interface WitOpts {
  address: Address;
  /** The owner's first name, for address "name". */
  name?: string;
  wit: Wit;
  /** At work or something is really wrong: plain lines only. */
  serious?: boolean;
  /** The protocol's name ({p}) and what went wrong ({why}). */
  p?: string;
  why?: string;
  rnd?: () => number;
}

const last = new Map<string, string>();

/** Fills {a}, {p} and {why}. */
export function fillWit(line: string, o: Pick<WitOpts, "address" | "name" | "p" | "why">): string {
  const why = (o.why ?? "").trim().replace(/\.$/, "");
  return line.replace(/\{a\}/g, addressOf({ persona: "argus", address: o.address, name: o.name })).replace(/\{p\}/g, o.p ?? "").replace(/\{why\}/g, why ? `${why}.` : "").replace(/:\s*$/, ".");
}

/** Picks from a list, never the same line as last time for this key (when there's another). */
export function pickFresh(key: string, pool: string[], rnd: () => number = Math.random): string {
  if (!pool.length) return "";
  const fresh = pool.length > 1 ? pool.filter((l) => l !== last.get(key)) : pool;
  const pick = fresh[Math.floor(rnd() * fresh.length) % fresh.length];
  last.set(key, pick);
  return pick;
}

/** A line of the kind, witty by the setting's odds (plain when serious or neutral). */
export function witLine(kind: WitKind, o: WitOpts): string {
  const rnd = o.rnd ?? Math.random;
  const pool = WIT_LINES[kind];
  const witty = !o.serious && o.wit !== "neutral" && rnd() < WIT_ODDS[o.wit];
  const lines = (witty ? pool.witty : pool.plain).map((l) => fillWit(l, o));
  return pickFresh(`${kind}:${witty ? "w" : "p"}`, lines, rnd);
}

const PLAIN_DONE = /^(?:done|done!|it's done|all set|all set!|ok(?:ay)?, done)\.?$/i;
const FAILED = /^That didn't work: (.+)$/;

/** Argus's styled spoken reply: a bare "Done." or "That didn't work: …" in his words; other replies pass through. */
export function witReply(text: string, o: WitOpts): string {
  const t = text.trim();
  if (PLAIN_DONE.test(t)) return witLine("done", o);
  const f = t.match(FAILED);
  if (f) return witLine("error", { ...o, why: f[1] });
  return text;
}

/** Every line a kind can say, filled (tests and the warm-up list). */
export function allWit(kind: WitKind, o: Pick<WitOpts, "address" | "name" | "p" | "why">): string[] {
  return [...WIT_LINES[kind].plain, ...WIT_LINES[kind].witty].map((l) => fillWit(l, o));
}
