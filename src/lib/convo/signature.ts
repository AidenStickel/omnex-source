// Smarter conversation: Argus's signature touches (owner's answer 18, 2026-12-27) and gentle mood (answers 10 and
// 11). A time-of-day greeting when the owner sits down (camera) or comes back to the PC, at most once every few
// hours; status quips; styled acknowledgements ("Consider it done.") in place of a plain "Done."; "Good night, sir."
// Mood offers are rare, never nag, and follow the proactivity setting. Pure: tests in tests/ui/convoBrain.test.mjs.
import type { Proactivity } from "../argus/talk/settings.ts";
import { addressOf, timeOfDay, type Persona } from "./replies.ts";
import type { Address, Wit } from "../argus/talk/settings.ts";
import { witReply } from "./wit.ts";

/** No second time-of-day greeting within this long. */
export const GREET_GAP_MS = 3 * 3_600_000;
/** Away at least this long before coming back counts. */
export const AWAY_MS = 20 * 60_000;

/** Whether to greet now: Argus, the switch on, not "only when asked", away long enough, not greeted lately. */
export function greetDue(o: { argus: boolean; on: boolean; proactivity: Proactivity; awayMs: number; lastGreet: number; now: number; quiet: boolean; fullscreen: boolean }): boolean {
  return o.argus && o.on && o.proactivity !== "asked" && !o.quiet && !o.fullscreen && o.awayMs >= AWAY_MS && o.now - o.lastGreet >= GREET_GAP_MS;
}

/** "Good afternoon, sir." (late at night: "Burning the midnight oil, sir?"). `pick` 0..1 chooses the variant. */
export function timeGreeting(hour: number, a: { address: Address; name?: string }, pick = 0): string {
  const ad = addressOf({ persona: "argus", ...a });
  if (hour >= 23 || hour < 4) return pick < 0.5 ? `Burning the midnight oil${ad}?` : `Good evening${ad}. Rather late, isn't it?`;
  const tod = timeOfDay(hour);
  const lines = [`Good ${tod}${ad}.`, `Good ${tod}${ad}. Welcome back.`, `Ah, good ${tod}${ad}.`];
  return lines[Math.min(lines.length - 1, Math.floor(Math.max(0, Math.min(0.999, pick)) * lines.length))];
}

const PLAIN_DONE = /^(?:done|done!|it's done|all set|all set!)\.?$/i;

/** Answer 18: Argus acknowledges in style instead of a bare "Done.". Other replies pass through. With `wit` (JARVIS
 *  wit, 2026-12-27, wit.ts) the film-style pools are used instead, and a failed step gets his words too. */
export function styleAck(text: string, persona: Persona, a: { address: Address; name?: string }, pick = 0, serious = false, wit?: Wit): string {
  if (persona === "argus" && wit) {
    // `pick` seeds a short sequence: the first number decides wit or plain, the next picks the line.
    let x = Math.max(0, Math.min(0.999, pick));
    const rnd = () => ((x = (x * 7.31 + 0.137) % 1), x);
    return witReply(text, { ...a, wit, serious, rnd: ((first = true) => () => (first ? ((first = false), Math.max(0, Math.min(0.999, pick))) : rnd()))() });
  }
  if (persona !== "argus" || !PLAIN_DONE.test(text.trim())) return text;
  const ad = addressOf({ persona, ...a });
  const lines = serious ? ["Done.", `Done${ad}.`] : [`Consider it done${ad}.`, `Right away${ad}.`, `Done${ad}.`, `As you wish${ad}.`, `Very good${ad}. It's done.`];
  return lines[Math.min(lines.length - 1, Math.floor(Math.max(0, Math.min(0.999, pick)) * lines.length))];
}

/** "All systems nominal." with a real number or two when the readings are there. */
export function statusQuip(r: { cpu?: number; gpuTemp?: number; ramPct?: number } | null, a: { address: Address; name?: string }): string {
  const ad = addressOf({ persona: "argus", ...a });
  if (!r) return `All systems nominal${ad}.`;
  const hot = (r.gpuTemp ?? 0) >= 85 || (r.cpu ?? 0) >= 90 || (r.ramPct ?? 0) >= 92;
  const bits = [r.cpu !== undefined ? `processor at ${Math.round(r.cpu)} percent` : "", r.gpuTemp !== undefined ? `graphics card at ${Math.round(r.gpuTemp)} degrees` : ""].filter(Boolean);
  if (hot) return `Mostly well${ad}, though things are running warm: ${bits.join(", ")}.`;
  return bits.length ? `All systems nominal${ad}. ${bits.join(", ").replace(/^./, (c) => c.toUpperCase())}.` : `All systems nominal${ad}.`;
}

// ---------- mood (answer 10) ----------

export type Mood = "tired" | "stressed" | "sad" | "happy" | "bored";

/** A gentle offer for a mood: what to say and the command a "yes" runs (all built-in commands). */
export const MOOD_OFFER: Partial<Record<Mood, { argus: string; buddy: string; neutral: string; command: string }>> = {
  tired: { argus: "Shall I remind you to take a break in twenty minutes?", buddy: "Want me to remind you to take a break in 20 minutes?", neutral: "Want a break reminder in 20 minutes?", command: "remind me to take a break in 20 minutes" },
  stressed: { argus: "Shall I set a ten minute timer for a breather?", buddy: "Want a 10 minute breather timer?", neutral: "Want a 10 minute break timer?", command: "set a timer for 10 minutes" },
};

/** Offers at most this often, by proactivity (answer 11): "only when asked" never offers. */
export const OFFER_GAP_MS: Record<Proactivity, number> = { very: 45 * 60_000, matters: 2 * 3_600_000, asked: Number.POSITIVE_INFINITY };

/** Whether a mood offer may be made now (never twice close together; never with "only when asked"). */
export function offerOk(o: { on: boolean; proactivity: Proactivity; lastOffer: number; now: number; mood: Mood | "" }): boolean {
  return o.on && !!o.mood && !!MOOD_OFFER[o.mood as Mood] && o.now - o.lastOffer >= OFFER_GAP_MS[o.proactivity];
}

/** Camera expressions → a mood (only the clear ones count). */
export function moodFromFace(expr: string): Mood | "" {
  return expr === "sad" ? "sad" : expr === "tired" || expr === "yawn" || expr === "sleepy" ? "tired" : expr === "angry" || expr === "frown" ? "stressed" : expr === "smile" || expr === "happy" ? "happy" : "";
}
