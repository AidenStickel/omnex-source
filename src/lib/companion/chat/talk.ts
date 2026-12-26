// Companion chat (Part 1d): the companion's light personality (short friendly lines of its own; real answers stay
// clean) and the smart suggestion chips under the box, which change with what's going on. Pure: tests in
// tests/ui/companionChatRoute.test.mjs.

export type Personality = "buddy" | "calm" | "playful" | "custom";

const HELLO: Record<Personality, string> = {
  buddy: "Hi! What are we doing today?",
  calm: "Ready when you are.",
  playful: "Beep boop! Give me something fun to do.",
  custom: "Hi! What can I do for you?",
};
const ON_IT: Record<Personality, string> = { buddy: "On it!", calm: "Working on it.", playful: "Ooh, on it!", custom: "On it." };
const DONE: Record<Personality, string> = { buddy: "Done!", calm: "Done.", playful: "Ta-da!", custom: "Done." };

/** Its greeting under the name ("Hi Aiden! What are we doing today?"). */
export const hello = (p: Personality, user: string) => (user ? HELLO[p].replace(/^(Hi|Beep boop)!/, (m) => `${m.slice(0, -1)} ${user}!`) : HELLO[p]);
export const onIt = (p: Personality) => ON_IT[p];
export const done = (p: Personality) => DONE[p];

/** "Thinking…", "Talking", "Waiting for your yes": what the little character beside the thread is doing. */
export type ChatMood = "idle" | "thinking" | "talking" | "working" | "waiting" | "listening";
export const MOOD_LINE: Record<ChatMood, string> = { idle: "Idle", thinking: "Thinking…", talking: "Answering", working: "Working", waiting: "Waiting for you", listening: "Listening" };
/** The animation the character plays for each mood. */
export const MOOD_STATE: Record<ChatMood, string> = { idle: "idle", thinking: "thinking", talking: "talking", working: "thinking", waiting: "pointing", listening: "listening" };

export interface ChipCtx {
  /** Background jobs and Code sessions running now. */
  running: number;
  /** The last thing asked here (for "Continue the last task"). */
  lastTask: string | null;
  hour: number;
  /** Screen vision isn't off (Companion page → Screen vision). */
  screen: boolean;
  /** Saved /command names. */
  prompts: string[];
  /** The thread has no messages yet. */
  empty: boolean;
}

/** Up to four chips: what fits now first. */
export function chips(c: ChipCtx): string[] {
  const out: string[] = [];
  if (c.running) out.push("What's running?");
  if (c.lastTask && !c.empty) out.push("Continue the last task");
  if (c.screen) out.push("Summarize my screen");
  if (c.hour < 11) out.push("Plan my day");
  else if (c.hour >= 17) out.push("What did my AIs do today?");
  if (c.prompts.includes("standup") && c.hour < 13) out.push("/standup");
  out.push("How's my usage?");
  if (c.empty) out.push("What can you do?");
  return [...new Set(out)].slice(0, 4);
}

/** What a chip sends. */
export function chipText(chip: string, lastTask: string | null): string {
  if (chip === "Continue the last task") return lastTask ? `Continue where we left off: ${lastTask}` : "Continue the last task.";
  if (chip === "What can you do?") return "In two or three short lines: what can you do for me in Omnex?";
  return chip;
}
