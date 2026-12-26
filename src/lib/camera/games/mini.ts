// Camera games' rules (the pure parts): staring contest, peekaboo / hide and seek, copy me / mirror dance, guess my
// face (charades, both ways), reaction speed and finger math. Pure: tests/ui/cameraGames.test.mjs.
import type { Expr } from "../face.ts";
import { tune } from "../../companion/tune.ts";
import { gl, gtKey } from "./lines.ts";

// ---------- staring contest ----------

/** When CRT Bot's eyes give in (ms from the start) if you don't blink first: between 12 and 40 seconds (tunable). */
export function botBlinkAt(rnd: () => number): number {
  const lo = tune("game.stare.botMinS") * 1000;
  return lo + Math.floor(rnd() * Math.max(0, tune("game.stare.botMaxS") * 1000 - lo));
}

/** Who lost a staring contest: the first to blink or look away. Two players: the first of them to blink loses. */
export function stareResult(e: { youBlinkAt: number | null; botAt: number; awayAt: number | null }): { loser: "you" | "him"; at: number } {
  const you = Math.min(e.youBlinkAt ?? Infinity, e.awayAt ?? Infinity);
  return you <= e.botAt ? { loser: "you", at: you } : { loser: "him", at: e.botAt };
}

// ---------- peekaboo / hide and seek ----------

/** Peekaboo: hide your face behind your hands, then show it ("peekaboo!"). Returns "peek" when you reappear. */
export class Peekaboo {
  private hiddenSince = -1;
  peeks = 0;
  update(covered: boolean, faceSeen: boolean, now: number): "hide" | "peek" | null {
    if (covered && !faceSeen) {
      if (this.hiddenSince < 0) {
        this.hiddenSince = now;
        return "hide";
      }
      return null;
    }
    if (this.hiddenSince >= 0 && faceSeen && now - this.hiddenSince >= tune("game.peek.hideMinMs")) {
      this.hiddenSince = -1;
      this.peeks++;
      return "peek";
    }
    if (faceSeen) this.hiddenSince = -1;
    return null;
  }
}

/** Hide and seek: he counts while you hide (leave the picture); you score the seconds you stay hidden after he
 *  starts looking, up to a minute (his give-up time). Found = you're back in view. */
export function seekScore(hiddenAt: number | null, foundAt: number, searchFrom: number): number {
  if (hiddenAt === null) return 0;
  return Math.max(0, Math.min(tune("game.peek.giveUpS"), Math.round((foundAt - Math.max(hiddenAt, searchFrom)) / 1000)));
}

// ---------- copy me / mirror dance ----------

/** Moves he shows for "copy me" (camera event ids) and what he does on his screen. */
export const COPY_MOVES: { id: string; say: string; anim: string; fallback: string }[] = [
  { id: "sign:thumbsUp", say: "Thumbs up!", anim: "thumbsup", fallback: "happy" },
  { id: "sign:peace", say: "Peace sign!", anim: "copyme", fallback: "waving" },
  { id: "sign:palm", say: "High five hand!", anim: "waving", fallback: "waving" },
  { id: "head:nod", say: "Nod!", anim: "nodyes", fallback: "happy" },
  { id: "head:shake", say: "Shake your head!", anim: "shakeno", fallback: "sorry" },
  { id: "expr:smile", say: "Big smile!", anim: "smileback", fallback: "happy" },
  { id: "expr:surprise", say: "Surprised face!", anim: "gasp", fallback: "surprised" },
  { id: "expr:browRaise", say: "Eyebrows up!", anim: "browraise", fallback: "surprised" },
  { id: "pose:armsUp", say: "Arms up!", anim: "victory", fallback: "excited" },
  { id: "pose:clap", say: "Clap!", anim: "clap", fallback: "excited" },
];

/** In mirror dance you lead: what he does for each of your moves. */
export const MIRROR: Record<string, { anim: string; fallback: string }> = {
  "pose:armsUp": { anim: "victory", fallback: "excited" },
  "pose:clap": { anim: "clap", fallback: "excited" },
  "pose:dance": { anim: "dancealong", fallback: "excited" },
  "head:bob": { anim: "dancealong", fallback: "excited" },
  "head:nod": { anim: "nodyes", fallback: "happy" },
  "head:shake": { anim: "shakeno", fallback: "sorry" },
  "sign:thumbsUp": { anim: "thumbsup", fallback: "happy" },
  "sign:palm": { anim: "waving", fallback: "waving" },
  "expr:smile": { anim: "smileback", fallback: "happy" },
  "expr:surprise": { anim: "gasp", fallback: "surprised" },
  "pose:leanIn": { anim: "surprised", fallback: "surprised" },
};

// ---------- guess my face (charades) ----------

/** Faces both of you can act. */
export const FACES: { e: Expr; word: string; anim: string; fallback: string; words: string[] }[] = [
  { e: "smile", word: "happy", anim: "smileback", fallback: "happy", words: ["happy", "smile", "smiling", "glad"] },
  { e: "surprise", word: "surprised", anim: "gasp", fallback: "surprised", words: ["surprised", "surprise", "shocked", "amazed", "wow"] },
  { e: "sad", word: "sad", anim: "comfort", fallback: "sorry", words: ["sad", "unhappy", "upset", "crying"] },
  { e: "angry", word: "angry", anim: "calmdown", fallback: "annoyed", words: ["angry", "mad", "annoyed", "grumpy", "cross"] },
  { e: "kiss", word: "kissy", anim: "kissback", fallback: "pet", words: ["kiss", "kissy", "kissing", "love"] },
  { e: "tongue", word: "silly", anim: "tongueback", fallback: "excited", words: ["silly", "tongue", "cheeky", "goofy"] },
  { e: "tired", word: "sleepy", anim: "yawnback", fallback: "yawn", words: ["sleepy", "tired", "bored", "yawning"] },
];

/** His word for a face (the owner can change each: game.charades.face.<expr>). */
export const faceWord = (f: (typeof FACES)[number]) => gtKey(`game.charades.face.${f.e}`, f.word);
/** What he calls a copy-me move (game.copy.move.<name>). */
export const moveSay = (m: (typeof COPY_MOVES)[number]) => gtKey(`game.copy.move.${m.id.split(":")[1]}`, m.say);

/** Did the spoken guess name this face? */
export function guessMatches(said: string, e: Expr): boolean {
  const f = FACES.find((x) => x.e === e);
  if (!f) return false;
  const w = said.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/);
  return [...f.words, ...faceWord(f).toLowerCase().split(/\s+/)].some((x) => x && w.includes(x));
}

/** His guess from what your face did the most while you acted (the top expression in each picture). */
export function guessFrom(tops: (Expr | null)[]): Expr | null {
  const n = new Map<Expr, number>();
  for (const t of tops) if (t && FACES.some((f) => f.e === t)) n.set(t, (n.get(t) ?? 0) + 1);
  const best = [...n.entries()].sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= tune("game.charades.minFrames") ? best[0] : null;
}

// ---------- reaction speed ----------

/** The wait before "Go!" (1.5–5 s, tunable) so nobody can time it. */
export function goDelay(rnd: () => number): number {
  const lo = tune("game.reaction.goMinMs");
  return lo + Math.floor(rnd() * Math.max(0, tune("game.reaction.goMaxMs") - lo));
}

/** A reaction: a hand (open palm) before "Go!" is a false start. */
export function reactionResult(goAt: number, handAt: number): { falseStart: boolean; ms: number } {
  return handAt < goAt ? { falseStart: true, ms: 0 } : { falseStart: false, ms: Math.round(handAt - goAt) };
}

/** A quip for a reaction time. */
export function reactionWord(ms: number): string {
  if (ms < tune("game.reaction.superMs")) return gl("game.reaction.wordSuper");
  if (ms < tune("game.reaction.lightningMs")) return gl("game.reaction.wordLightning");
  if (ms < tune("game.reaction.quickMs")) return gl("game.reaction.wordQuick");
  if (ms < tune("game.reaction.okMs")) return gl("game.reaction.wordOk");
  return gl("game.reaction.wordSlow");
}

// ---------- finger math ----------

/** A sum whose answer you can show on your fingers (1–10 with two hands). It grows harder every few rounds. */
export function mathQuestion(round: number, rnd: () => number): { text: string; answer: number } {
  const hard = round >= tune("game.math.hardFrom");
  const top = hard ? tune("game.math.hardMax") : tune("game.math.easyMax");
  for (;;) {
    const op = round < tune("game.math.plusOnly") ? "+" : rnd() < 0.5 ? "+" : "-";
    const a = 1 + Math.floor(rnd() * top);
    const b = 1 + Math.floor(rnd() * top);
    const answer = op === "+" ? a + b : a - b;
    if (answer >= 1 && answer <= 10) return { text: `${a} ${op === "+" ? "plus" : "minus"} ${b}`, answer };
  }
}
