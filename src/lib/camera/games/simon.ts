// Camera game: Simon says. He asks for a hand sign, a head move, a face or a body move; only "Simon says" orders
// count, the others are traps. Difficulty is a setting (owner): easy / normal / hard. Pure:
// tests/ui/cameraGames.test.mjs.
import type { SimonLevel } from "../plus.ts";

export interface Act {
  /** "sign:thumbsUp", "head:nod", "expr:smile", "pose:armsUp"… the same ids the camera events use. */
  id: string;
  say: string;
}

export const ACTS: Act[] = [
  { id: "sign:thumbsUp", say: "give a thumbs up" },
  { id: "sign:peace", say: "make a peace sign" },
  { id: "sign:palm", say: "show an open hand" },
  { id: "sign:fist", say: "make a fist" },
  { id: "sign:point", say: "point a finger" },
  { id: "sign:ok", say: "make an OK sign" },
  { id: "sign:rockOn", say: "make the rock-on sign" },
  { id: "head:nod", say: "nod your head" },
  { id: "head:shake", say: "shake your head" },
  { id: "head:lookLeft", say: "look to your left" },
  { id: "head:lookRight", say: "look to your right" },
  { id: "head:lookUp", say: "look up" },
  { id: "expr:smile", say: "smile" },
  { id: "expr:browRaise", say: "raise your eyebrows" },
  { id: "expr:mouthOpen", say: "open your mouth wide" },
  { id: "expr:wink", say: "wink" },
  { id: "pose:armsUp", say: "put both arms up" },
  { id: "pose:clap", say: "clap twice" },
];

export const LEVELS: Record<SimonLevel, { trap: number; ms: number; maxSteps: number; growEvery: number }> = {
  easy: { trap: 0.2, ms: 6000, maxSteps: 1, growEvery: 0 },
  normal: { trap: 0.3, ms: 4500, maxSteps: 2, growEvery: 5 },
  hard: { trap: 0.35, ms: 3200, maxSteps: 3, growEvery: 3 },
};

export interface Round {
  simon: boolean;
  acts: Act[];
  ms: number;
  text: string;
}

/** The next order. Rounds get faster and (normal, hard) longer as you go. `pose` = body moves are available. */
export function nextRound(level: SimonLevel, round: number, rnd: () => number, pose: boolean): Round {
  const L = LEVELS[level];
  const pool = ACTS.filter((a) => pose || !a.id.startsWith("pose:"));
  const steps = L.growEvery ? Math.min(L.maxSteps, 1 + Math.floor(round / L.growEvery)) : 1;
  const acts: Act[] = [];
  while (acts.length < steps) {
    const a = pool[Math.floor(rnd() * pool.length) % pool.length];
    if (!acts.some((x) => x.id === a.id)) acts.push(a);
  }
  const simon = round === 0 || rnd() >= L.trap;
  const ms = Math.max(1800, Math.round(L.ms * Math.pow(0.97, round))) * steps;
  const body = acts.map((a) => a.say).join(", then ");
  return { simon, acts, ms, text: simon ? `Simon says ${body}!` : `${body[0].toUpperCase()}${body.slice(1)}!` };
}

/** How a round went, from the moves you made in order before the time ran out. A trap is passed by doing nothing. */
export function checkRound(r: Round, done: string[]): "pass" | "fail" {
  if (!r.simon) return done.some((d) => r.acts.some((a) => a.id === d)) ? "fail" : "pass";
  let i = 0;
  for (const d of done) if (r.acts[i]?.id === d) i++;
  return i >= r.acts.length ? "pass" : "fail";
}

/** A round can end early: every step done (Simon says), or the trap move made. */
export function decidedEarly(r: Round, done: string[]): boolean {
  if (!r.simon) return done.some((d) => r.acts.some((a) => a.id === d));
  return checkRound(r, done) === "pass";
}
