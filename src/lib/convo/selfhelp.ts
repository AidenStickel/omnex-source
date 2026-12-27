// Smarter conversation: self-knowledge (owner's answer 16, 2026-12-27). "What can you do?" and "how do I make you
// dim the lights?" are answered from the real command lists (the phrase catalogs), never invented; a few questions
// about its own settings come from a short fixed list. Pure (the lists and the "would this run?" check are passed
// in): tests in tests/ui/convoRoute.test.mjs.
import type { Persona } from "./replies.ts";
import { normalize } from "../voice/text.ts";

export interface HelpEntry { group: string; describe: string; example: string }

/** Friendly words for the catalog groups, in the order they're offered. */
const GROUP_WORDS: [RegExp, string][] = [
  [/^computer|^windows|^apps/i, "open and switch apps, windows and settings"],
  [/media|music/i, "play, pause and skip music"],
  [/everyday/i, "set timers and reminders, do sums and conversions, and tell the time"],
  [/omnex pages/i, "open any Omnex page"],
  [/chat/i, "send questions to your AI chats"],
  [/argus|light|control/i, "run lights, scenes and protocols"],
  [/companion/i, "tell jokes and facts, play games and change modes"],
  [/camera|gesture/i, "work with the camera and gestures"],
  [/voice/i, "change voices and how I listen"],
  [/automation|workflow/i, "run automations"],
  [/library|install/i, "check and manage installs"],
];

/** "I can …": the main kinds of things, from the groups that really have commands. */
export function canDo(entries: HelpEntry[], persona: Persona, max = 6): string {
  const groups = new Set(entries.map((e) => e.group));
  const parts: string[] = [];
  for (const [re, words] of GROUP_WORDS) if ([...groups].some((g) => re.test(g)) && !parts.includes(words)) parts.push(words);
  const list = parts.slice(0, max);
  const body = list.length > 1 ? `${list.slice(0, -1).join(", ")}, and ${list[list.length - 1]}` : list[0] ?? "help with your PC";
  const chat = "I can also just chat, or answer questions";
  const end = "Say “help” to see every command.";
  return persona === "argus" ? `Quite a lot, if I may say so. I can ${body}. ${chat}. ${end}` : persona === "buddy" ? `Lots of stuff! I can ${body}. ${chat}. ${end}` : `I can ${body}. ${chat}. ${end}`;
}

/** Questions about its own settings (the Argus guide's answers, short). */
const FAQ: [RegExp, string][] = [
  [/\b(stop|not|dont|less) (call(ing)?|say(ing)?) (me )?sir\b|\bcall me\b|\bmy name\b/, "Say “call me” and your name, or “don't call me sir”. It's also under Companion, Argus: talk, Conversation."],
  [/\b(less|more) (chatty|talkative)|speak(s)? up|proactiv/, "Change “Speaks up” on the Argus: talk card: when it matters, very proactive, or only when asked."],
  [/\b(joke|wit|funny|serious|sarcas)/, "Pick the wit level on the Argus: talk card, under Conversation: light, lots, or none."],
  [/\b(ask(s|ing)? (me )?(questions|back)|questions back)\b/, "Under Conversation on the Argus: talk card, choose how often I ask something back."],
  [/\b(internet|web|online|offline|wikipedia)\b/, "Under Conversation, choose whether knowledge questions use a web search or stay offline with the local AI and the offline Wikipedia."],
  [/\b(voice|sound|accent)\b/, "Say “change your voice to” and a voice name, or pick one on the Voice page."],
  [/\b(remember|memory|forget)\b/, "I remember our talks on this PC and only bring them up when you ask, like “what did I tell you about the trip?”. Say “forget all our conversations” to clear them."],
  [/\b(learn|correct|teach)\b/, "Correct me with “no, I meant …”, or say “don't say it like that”. I keep the fix on this PC."],
  [/\b(rate|rating|good answer|bad answer)\b/, "Right after an answer, say “good answer” or “bad answer”, or give a thumbs up or down to the camera. I tune myself overnight."],
];

/** "How do I make you …": the command to say, from the lists. `runs` says whether a phrase would run as is. */
export function howTo(query: string, entries: HelpEntry[], runs: (phrase: string) => boolean): string | null {
  const q = query.trim().replace(/[?.!]+$/, "");
  if (!q) return null;
  if (runs(q)) return `Just say “${q}”.`;
  const n = normalize(q);
  for (const [re, a] of FAQ) if (re.test(n)) return a;
  const words = n.split(" ").filter((w) => w.length > 2 && !STOP.has(w));
  if (!words.length) return null;
  let best: { e: HelpEntry; s: number } | null = null;
  for (const e of entries) {
    const hay = ` ${normalize(`${e.describe} ${e.example}`)} `;
    const hit = words.filter((w) => hay.includes(` ${w} `) || hay.includes(` ${w}s `) || (w.length > 4 && hay.includes(` ${w.slice(0, -1)}`))).length;
    const s = hit / words.length;
    if (s > (best?.s ?? 0)) best = { e, s };
  }
  if (!best || best.s < 0.5) return null;
  return `To ${best.e.describe.replace(/\s*\(asks first\)/i, "").replace(/^./, (c) => c.toLowerCase())}, say “${best.e.example}”.`;
}

const STOP = new Set(["the", "you", "your", "for", "and", "with", "can", "make", "get", "want", "turn", "some", "this", "that", "please", "how", "me", "my"]);

/** When no command fits: say so and how to teach one. */
export const noHowTo = (persona: Persona) =>
  persona === "argus" ? "I'm afraid I don't have a command for that yet. You can teach me one, for example: “when I say work mode, open Chrome”." : persona === "buddy" ? "Hmm, I can't do that one yet! Teach me, like: “when I say work mode, open Chrome”." : "There's no command for that yet. You can make one, for example: “when I say work mode, open Chrome”.";
