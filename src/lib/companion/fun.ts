// Companion fun (Part 1b), the pure part: a built-in list of clean jokes and fun facts (works offline; the home
// AI may add new ones when it runs), "how are you feeling?" from the brain's real moods and why, and the mini
// games' rules (rock-paper-scissors, guess the number, catch). Tests: tests/ui/companionFun.test.mjs.
import type { Moods } from "./brain.ts";

export const JOKES: string[] = [
  "Why don't skeletons fight each other? They don't have the guts.",
  "I told my computer I needed a break. It said: no problem, I'll go to sleep.",
  "Why did the scarecrow win an award? He was outstanding in his field.",
  "What do you call a fake noodle? An impasta.",
  "Why can't a bicycle stand up by itself? It's two tired.",
  "What do you call a bear with no teeth? A gummy bear.",
  "Why did the math book look sad? It had too many problems.",
  "I'm reading a book about anti-gravity. It's impossible to put down.",
  "Why do programmers prefer dark mode? Because light attracts bugs.",
  "What did the ocean say to the beach? Nothing, it just waved.",
  "Why don't eggs tell jokes? They'd crack each other up.",
  "How does a penguin build its house? Igloos it together.",
  "What do you call a sleeping dinosaur? A dino-snore.",
  "Why did the cookie go to the doctor? It felt crummy.",
  "What do you call cheese that isn't yours? Nacho cheese.",
  "Why was the computer cold? It left its Windows open.",
  "What's an axolotl's favorite game? Gill-ty pleasures.",
  "Why did the robot go on vacation? To recharge its batteries.",
  "What has keys but can't open locks? A piano.",
  "Why did the golfer bring two pairs of pants? In case he got a hole in one.",
  "How do you organize a space party? You planet.",
  "Why did the tomato blush? It saw the salad dressing.",
  "What do you call a pile of cats? A meow-ntain.",
  "Why don't oysters share? Because they're shellfish.",
  "What did one wall say to the other? I'll meet you at the corner.",
  "Why did the pixel break up with the vector? It wanted a little more resolution.",
  "What do you call a cube that tells jokes? A pun-dimensional object.",
  "Why are ghosts bad liars? You can see right through them.",
  "What kind of music do planets like? Neptunes.",
  "Why did the coffee file a police report? It got mugged.",
];

export const FACTS: string[] = [
  "Axolotls can regrow their legs, their tail and even parts of their heart.",
  "Honey never spoils: jars thousands of years old were still good to eat.",
  "Octopuses have three hearts and blue blood.",
  "A day on Venus is longer than a year on Venus.",
  "Bananas are berries, but strawberries aren't.",
  "The Eiffel Tower grows about 15 centimeters taller in summer heat.",
  "Sharks existed before trees did.",
  "Wombats make cube-shaped droppings.",
  "There are more possible chess games than atoms in the observable universe.",
  "The first computer bug was a real moth stuck in a relay in 1947.",
  "Sea otters hold hands while they sleep so they don't drift apart.",
  "Your brain uses about 20 percent of your body's energy.",
  "Lightning is about five times hotter than the surface of the sun.",
  "A group of flamingos is called a flamboyance.",
  "Cows have best friends and get stressed when they're apart.",
  "The dot over a lowercase i is called a tittle.",
  "Hot water can freeze faster than cold water; it's called the Mpemba effect.",
  "Pixel art got its look from early screens that could only show a few colors.",
  "Some turtles can breathe through their rear ends.",
  "The shortest war in history lasted about 38 minutes.",
  "A single cloud can weigh more than a million pounds.",
  "Butterflies taste with their feet.",
  "The inventor of the Pringles can is buried in one.",
  "Koalas sleep up to 22 hours a day.",
  "Earth's rotation is slowly getting slower: days get about 2 milliseconds longer every century.",
];

/** A line nobody heard in a while: skips the ones in `seen` until the list runs out, then starts over. */
export function pickFresh(list: string[], seen: Set<string>, rng: () => number = Math.random): string {
  let left = list.filter((t) => !seen.has(t));
  if (!left.length) {
    for (const t of list) seen.delete(t);
    left = list;
  }
  const t = left[Math.floor(rng() * left.length) % left.length];
  seen.add(t);
  return t;
}

/** "How are you feeling?" answered from the real moods and the brain's last reason. */
export function feelingLine(m: Moods, why: string, asleep = false): { say: string; mood: "happy" | "sorry" | "curious" | "excited" | "neutral" } {
  if (asleep) return { say: "Sleepy. I was napping, but I'm happy you called.", mood: "neutral" };
  const reason = whyText(why);
  if (m.energy < 0.25) return { say: `A bit tired, honestly${reason}. A nap would help.`, mood: "sorry" };
  if (m.boredom > 0.65) return { say: `Kind of bored${reason}. Want to play a game?`, mood: "curious" };
  if (m.happiness > 0.75 && m.energy > 0.6) return { say: `Great! Lots of energy${reason}.`, mood: "excited" };
  if (m.happiness > 0.6) return { say: `Pretty good${reason}.`, mood: "happy" };
  if (m.happiness < 0.4) return { say: `A little down${reason}. A pat on the head would cheer me up.`, mood: "sorry" };
  return { say: `I'm okay${reason}.`, mood: "neutral" };
}

/** The brain's "why" ("music → bobbing", "petted → hearts") as words after "because". */
export function whyText(why: string): string {
  const w = why.split("→")[0].trim().toLowerCase();
  const map: [RegExp, string][] = [
    [/music/, ", the music is fun"], [/pet/, ", you just petted me"], [/typing|coding/, ", I'm watching you work"], [/video/, ", we're watching something"],
    [/download.*done|jobdone|cheer/, ", a download just finished"], [/fail|error|worried/, ", something just went wrong"], [/quiet hours/, ", it's quiet hours"],
    [/morning/, ", it's morning"], [/idle|bored/, ", nothing much is going on"], [/stop that/, ", you told me to stop"],
  ];
  for (const [re, t] of map) if (re.test(w)) return t;
  return "";
}

// ---------- mini games ----------

export type Rps = "rock" | "paper" | "scissors";
const BEATS: Record<Rps, Rps> = { rock: "scissors", paper: "rock", scissors: "paper" };

export function rpsRound(you: Rps, rng: () => number = Math.random): { me: Rps; result: "win" | "lose" | "tie"; say: string } {
  const me = (["rock", "paper", "scissors"] as Rps[])[Math.floor(rng() * 3) % 3];
  const result = you === me ? "tie" : BEATS[you] === me ? "win" : "lose";
  const say = result === "tie" ? `${cap(me)} too! A tie. Again?` : result === "win" ? `${cap(me)}. You win! Again?` : `${cap(me)}. I win! Again?`;
  return { me, result, say };
}

/** Guess the number: higher, lower, or got it (with the number of tries). */
export function guessStep(secret: number, guess: number, tries: number): { done: boolean; say: string; tries: number } {
  const n = tries + 1;
  if (!Number.isFinite(guess) || guess < 1 || guess > 100) return { done: false, say: "Pick a number from 1 to 100.", tries };
  if (guess === secret) return { done: true, say: `${guess}! You got it in ${n} ${n === 1 ? "try" : "tries"}!`, tries: n };
  return { done: false, say: guess < secret ? "Higher!" : "Lower!", tries: n };
}

/** Catch: a ball thrown up from the companion's hand, falling with gravity, bouncing off the window sides. */
export interface Ball { x: number; y: number; vx: number; vy: number }
export const BALL_GRAVITY = 900;

export function throwBall(w: number, h: number, rng: () => number = Math.random): Ball {
  return { x: w / 2, y: h * 0.62, vx: (rng() - 0.5) * 260, vy: -520 - rng() * 160 };
}

/** One step; `missed` when it reaches the floor. */
export function ballStep(b: Ball, dt: number, w: number, floor: number, r = 8): { ball: Ball; missed: boolean } {
  let { x, y, vx, vy } = b;
  vy += BALL_GRAVITY * dt;
  x += vx * dt;
  y += vy * dt;
  if (x < r) (x = r), (vx = Math.abs(vx));
  if (x > w - r) (x = w - r), (vx = -Math.abs(vx));
  return { ball: { x, y, vx, vy }, missed: y >= floor - r };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
