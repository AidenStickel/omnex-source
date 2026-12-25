// Commands Omnex makes by itself (owner's answers, 2026-12-24): from things said again and again, from requests
// it couldn't do, from new apps and projects (the scan), and from requests repeated in chats. Plain code finds
// them (zero tokens); the home AI only names a routine or builds a failed request, and only when it's running.
// Safe ones (open, show, play, search) turn on at once with a note; risky ones wait in "Suggested".
// Tests: tests/ui/voiceAuto.test.mjs. The runner is components/voice/autoRunner.ts.
import { describeStep, type Step } from "./commands.ts";
import { cleanTemplate } from "./custom.ts";
import { customProblem, makeCustom, nearDuplicate, safeToTurnOn } from "./customStore.ts";
import type { LearnedCommand, LearnedStore } from "./learned.ts";
import { understand, type Macro } from "./smart.ts";
import { normalize } from "./text.ts";

export const AUTO_KEY = "device.voice.auto";

export interface AutoPrefs {
  /** idle = in the background when the PC is idle (never in Game mode, and at once after an install);
   *  daily = once a day at `time`; asked = only on "update voice commands". */
  when: "idle" | "daily" | "asked";
  time: string;
  /** local = the home AI only; cloud = the home AI, then the cloud AI for hard ones (uses the owner's plan). */
  brain: "local" | "cloud";
  sources: { repeats: boolean; failures: boolean; installs: boolean; chats: boolean };
}

export const DEFAULT_AUTO: AutoPrefs = { when: "idle", time: "09:00", brain: "local", sources: { repeats: true, failures: true, installs: true, chats: true } };

export function parseAutoPrefs(raw: string | undefined | null): AutoPrefs {
  try {
    const v = JSON.parse(raw || "{}");
    const s = v?.sources ?? {};
    const b = (x: unknown) => x !== false;
    return {
      when: ["idle", "daily", "asked"].includes(v?.when) ? v.when : "idle",
      time: typeof v?.time === "string" && /^\d{2}:\d{2}$/.test(v.time) ? v.time : "09:00",
      brain: v?.brain === "cloud" ? "cloud" : "local",
      sources: { repeats: b(s.repeats), failures: b(s.failures), installs: b(s.installs), chats: b(s.chats) },
    };
  } catch {
    return DEFAULT_AUTO;
  }
}

export interface Heard { at: number; heard: string; ok: boolean; plan: string[] }

/** An idea for a command: the steps, a phrase if one is known (else the runner names it), and why. */
export interface Idea { phrase: string; steps: Step[]; note: string; needsName: boolean }

const DAY = 86_400_000;
/** How often something must happen to become a command. */
export const REPEATS = 3;
export const FAILURES = 2;

const stepsFor = (said: string): Step[] => understand(said, {}, []).steps;
/** A plain name from what the steps act on ("chrome godot"); the runner may ask the home AI for a better one. */
function plainName(steps: Step[]): string {
  const vals = steps.map((s) => Object.values(s.args).find((v) => typeof v === "string")).filter((v): v is string => !!v).map((v) => normalize(v));
  const words = vals.join(" ").split(" ").filter(Boolean).slice(0, 5);
  return words.length ? words.join(" ") : "";
}

/** Two or more steps said again and again (in one sentence, or one right after the other) become one routine. */
export function repeatIdeas(history: Heard[], now = Date.now()): Idea[] {
  const recent = history.filter((h) => h.ok && now - h.at < 14 * DAY);
  const count = new Map<string, { said: string; n: number }>();
  for (const h of recent) {
    const k = normalize(h.heard);
    const c = count.get(k) ?? { said: h.heard, n: 0 };
    c.n++;
    count.set(k, c);
  }
  const out: Idea[] = [];
  for (const { said, n } of count.values()) {
    if (n < REPEATS) continue;
    const steps = stepsFor(said);
    if (steps.length >= 2) out.push({ phrase: plainName(steps), steps, note: `You said “${said}” ${n} times.`, needsName: true });
  }
  // One right after the other (within 2 minutes), three times or more.
  const pairs = new Map<string, { a: string; b: string; n: number }>();
  for (let i = 1; i < recent.length; i++) {
    const [a, b] = [recent[i - 1], recent[i]];
    if (b.at - a.at > 120_000 || normalize(a.heard) === normalize(b.heard)) continue;
    const k = `${normalize(a.heard)}\u0000${normalize(b.heard)}`;
    const p = pairs.get(k) ?? { a: a.heard, b: b.heard, n: 0 };
    p.n++;
    pairs.set(k, p);
  }
  for (const { a, b, n } of pairs.values()) {
    if (n < REPEATS) continue;
    const steps = [...stepsFor(a), ...stepsFor(b)];
    if (steps.length >= 2) out.push({ phrase: plainName(steps), steps, note: `You often say “${a}” then “${b}”.`, needsName: true });
  }
  return out;
}

/** Requests voice control couldn't do, said twice or more in two weeks: the runner asks the home AI to build them. */
export function failedRequests(history: Heard[], now = Date.now()): { said: string; n: number }[] {
  const count = new Map<string, { said: string; n: number }>();
  for (const h of history) {
    if (h.ok || now - h.at >= 14 * DAY) continue;
    const k = normalize(h.heard);
    if (!k || k.split(" ").length > 10) continue;
    const c = count.get(k) ?? { said: k, n: 0 };
    c.n++;
    count.set(k, c);
  }
  return [...count.values()].filter((c) => c.n >= FAILURES);
}

/** The same request typed into chats three times or more becomes "start a chat with it". */
export function chatIdeas(prompts: string[]): Idea[] {
  const count = new Map<string, { text: string; n: number }>();
  for (const p of prompts) {
    const text = p.trim().replace(/\s+/g, " ");
    const k = normalize(text).slice(0, 120);
    if (k.length < 10) continue;
    const c = count.get(k) ?? { text, n: 0 };
    c.n++;
    count.set(k, c);
  }
  return [...count.values()]
    .filter((c) => c.n >= REPEATS)
    .map((c) => ({ phrase: `ask ${normalize(c.text).split(" ").slice(0, 4).join(" ")}`, steps: [{ action: "new_chat", args: { text: c.text } }], note: `You asked this in chats ${c.n} times.`, needsName: true }));
}

/** Ideas made into commands after the checks: a usable phrase, no clash or near-duplicate, steps that run.
 *  Safe ones are on; risky ones wait in "Suggested". */
export function tidy(store: LearnedStore, ideas: Idea[], macros: Macro[] = [], now = Date.now()): LearnedCommand[] {
  const out: LearnedCommand[] = [];
  let working = store;
  for (const idea of ideas) {
    const phrase = cleanTemplate(idea.phrase);
    if (!phrase || nearDuplicate(working, phrase, macros)) continue;
    const safe = safeToTurnOn(idea.steps);
    const cmd = makeCustom(phrase, idea.steps, "auto", { note: idea.note, on: safe, ...(safe ? {} : { status: "suggested" as const }) }, now);
    if (customProblem(working, cmd, macros)) continue;
    out.push(cmd);
    working = { ...working, commands: [...working.commands, cmd] };
  }
  return out;
}

/** Commands whose app or folder is gone: moved ones point at the new place; the rest are switched off with a note. */
export function fixBroken(store: LearnedStore, gone: Set<string>, moved: Map<string, string>): { store: LearnedStore; fixed: number; off: number } {
  let fixed = 0;
  let off = 0;
  const swap = (v: unknown) => (typeof v === "string" && moved.has(v) ? moved.get(v)! : v);
  const commands = store.commands.map((c) => {
    const lost = c.targets.filter((t) => gone.has(t));
    if (!c.on || !lost.length) return c;
    if (lost.every((t) => moved.has(t))) {
      fixed++;
      const steps = c.steps.map((s) => ({ ...s, args: Object.fromEntries(Object.entries(s.args).map(([k, v]) => [k, swap(v)])) })) as Step[];
      return { ...c, steps, targets: c.targets.map((t) => String(swap(t))), note: "Updated: it moved." };
    }
    off++;
    const name = store.targets[lost[0]]?.name ?? lost[0];
    return { ...c, on: false, note: `Switched off: ${name} isn't on this computer any more.` };
  });
  return { store: { ...store, commands }, fixed, off };
}

/** What Omnex says the next time voice is used: "I made a new command: say “game time” to open Steam." */
export function announcement(made: LearnedCommand[]): string {
  const on = made.filter((c) => c.on);
  const waiting = made.length - on.length;
  if (!made.length) return "";
  const first = on[0];
  const head = first ? `I made ${on.length === 1 ? "a new command" : `${on.length} new commands`}: say “${first.phrase}” to ${describeStep(first.steps[0]).replace(/^./, (x) => x.toLowerCase())}${first.steps.length > 1 ? " and more" : ""}.` : "";
  const tail = waiting ? ` ${waiting} more ${waiting === 1 ? "waits" : "wait"} for your OK in Settings → Voice control.` : "";
  return (head + tail).trim();
}
