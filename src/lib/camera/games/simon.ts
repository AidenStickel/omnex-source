// Camera game: Simon says. He asks for a hand sign, a head move, a face or a body move; only "Simon says" orders
// count, the others are traps. Difficulty is a setting (owner): easy / normal / hard. Pure:
// tests/ui/cameraGames.test.mjs.
import type { SimonLevel } from "../plus.ts";
import { tune, tuneDefault, type TuneKey } from "../../companion/tune.ts";
import { gl, gt, gtKey } from "./lines.ts";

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

type Level = { trap: number; ms: number; maxSteps: number; growEvery: number };
const levelFrom = (lvl: SimonLevel, get: (k: TuneKey) => unknown): Level => ({
  trap: get(`game.simon.${lvl}Trap` as TuneKey) as number,
  ms: get(`game.simon.${lvl}Ms` as TuneKey) as number,
  maxSteps: get(`game.simon.${lvl}Steps` as TuneKey) as number,
  growEvery: get(`game.simon.${lvl}Grow` as TuneKey) as number,
});
/** A difficulty's numbers now (the owner tunes them: game.simon.easyTrap, …). */
export const level = (lvl: SimonLevel): Level => levelFrom(lvl, tune);
/** The built-in difficulties. */
export const LEVELS: Record<SimonLevel, Level> = { easy: levelFrom("easy", tuneDefault), normal: levelFrom("normal", tuneDefault), hard: levelFrom("hard", tuneDefault) };

/** An order's words (the owner can reword each: game.simon.act.<name>). */
const sayOf = (a: Act) => gtKey(`game.simon.act.${a.id.split(":")[1]}`, a.say);

export interface Round {
  simon: boolean;
  acts: Act[];
  ms: number;
  text: string;
}

/** The next order. Rounds get faster and (normal, hard) longer as you go. `pose` = body moves are available. */
export function nextRound(lvl: SimonLevel, round: number, rnd: () => number, pose: boolean): Round {
  const L = level(lvl);
  const pool = ACTS.filter((a) => pose || !a.id.startsWith("pose:"));
  const steps = Math.min(L.growEvery ? Math.min(L.maxSteps, 1 + Math.floor(round / L.growEvery)) : 1, pool.length);
  const acts: Act[] = [];
  while (acts.length < steps) {
    const a = pool[Math.floor(rnd() * pool.length) % pool.length];
    if (!acts.some((x) => x.id === a.id)) acts.push(a);
  }
  const simon = round === 0 || rnd() >= L.trap;
  const ms = Math.max(tune("game.simon.minMs"), Math.round(L.ms * Math.pow(tune("game.simon.speedUp"), round))) * steps;
  const body = acts.map(sayOf).join(gt("game.simon.then"));
  return { simon, acts, ms, text: gl(simon ? "game.simon.order" : "game.simon.trap", { acts: body }) };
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
