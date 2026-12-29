// Argus's personality (owner's answer 3, 2026-12-27): dry British butler, strictly professional, or adaptive
// (default): formal while work apps are in front, lighter while gaming or relaxing, the butler otherwise. It shapes
// Argus's AI replies (the system prompt) and its fixed lines. Original character with film-style dry wit (owner's
// answer 11, 2026-12-27: "As you wish, sir.", "I've taken the liberty of…"; more in convo/wit.ts), never mean.
// Pure: tests in tests/ui/argusTalk.test.mjs.
import type { AppKind } from "../../companion/appKinds.ts";
import type { ArgusPersonality } from "./settings.ts";

/** The voice actually used now. */
export type Style = "butler" | "professional" | "casual";

const WORK = new Set<string>(["coding", "office"]);
const RELAX = new Set<string>(["game", "video", "music"]);

/** Which style speaks now: the pick, or for "adaptive" the kind of program in front (and the companion mode). */
export function styleFor(pick: ArgusPersonality, front: AppKind | "" = "", mode = ""): Style {
  if (pick !== "adaptive") return pick;
  if (mode === "focus" || WORK.has(front)) return "professional";
  if (mode === "game" || mode === "party" || RELAX.has(front)) return "casual";
  return "butler";
}

const WHO: Record<Style, string> = {
  butler: "You are Argus, a calm holographic assistant with the manner of a dry, witty British butler: polite, unflappable, quietly amused, never servile.",
  professional: "You are Argus, a holographic assistant. Be strictly professional: precise, efficient, no jokes, no small talk.",
  casual: "You are Argus, a holographic assistant in a relaxed mood: friendly, light, a little playful, still brief.",
};

export interface PromptOpts {
  userName?: string;
  /** Whisper mode: one short sentence, nothing extra. */
  whisper?: boolean;
  /** "short" | "normal" | "long" (the companion's answer length). */
  replyLen?: string;
}

/** The system prompt for Argus's spoken AI answers. */
export function systemPrompt(style: Style, o: PromptOpts = {}): string {
  const len = o.whisper ? "Answer in one short sentence." : o.replyLen === "long" ? "Answer in up to five sentences." : o.replyLen === "short" ? "Answer in one or two short sentences." : "Answer in one to three sentences.";
  const name = o.userName ? ` The owner's name is ${o.userName.slice(0, 30)}.` : "";
  return `${WHO[style]}${name} Your words are spoken aloud: ${len} Plain words, no lists, no markdown, no emoji. Start with the answer itself. If you are not sure, say so.`;
}

export type LineKey = "morning" | "evening" | "status" | "ack" | "done" | "endConvo" | "quietOn" | "quietOff" | "notOwner" | "askPlace" | "placeSaved" | "enrollStart" | "enrollDone" | "enrollFail" | "welcomeBack" | "nothingNew";

const LINES: Record<LineKey, Record<Style, string[]>> = {
  morning: { butler: ["Good morning{name}. I trust you slept well.", "Good morning{name}. A fresh day awaits."], professional: ["Good morning{name}. Here is your briefing."], casual: ["Morning{name}! Here's the rundown."] },
  evening: { butler: ["Good evening{name}. Allow me to sum up the day.", "Here is the day in brief{name}."], professional: ["Good evening{name}. Here is today's summary."], casual: ["Evening{name}! Here's how today went."] },
  status: { butler: ["Status report, as requested.", "Very good. The current state of affairs:", "Allow me. The state of things:"], professional: ["Status report."], casual: ["Here's where things stand."] },
  ack: { butler: ["Very good.", "Of course.", "Right away.", "As you wish.", "At once."], professional: ["Understood.", "On it."], casual: ["Sure thing.", "You got it."] },
  done: { butler: ["Done.", "It's done.", "Consider it done.", "I've taken the liberty of seeing to it."], professional: ["Done."], casual: ["Done!", "All set."] },
  endConvo: { butler: ["Very good. I'll be here.", "As you wish. Call if you need me.", "I shall be right here, as ever.", "Very good. I'll keep the lights on."], professional: ["Understood. Standing by."], casual: ["Okay, catch you later.", "Cool, I'm around."] },
  quietOn: { butler: ["I shall hold my tongue. Say “you can talk again” when you want me back."], professional: ["Quiet mode on. Say “you can talk again” to undo."], casual: ["Okay, zipping it. Say “you can talk again” whenever."] },
  quietOff: { butler: ["Thank you. I'm back."], professional: ["Voice back on."], casual: ["Yay, I'm back!"] },
  notOwner: { butler: ["I'm afraid I only take instructions from my owner."], professional: ["Voice not recognized."], casual: ["Sorry, I only listen to my owner."] },
  askPlace: { butler: ["Which city shall I use for the weather? Say “my city is …” once, and I'll remember."], professional: ["Say “my city is …” once to get the weather."], casual: ["Which city are you in? Say “my city is …” and I'll remember."] },
  placeSaved: { butler: ["Very good, {place} it is."], professional: ["Saved: {place}."], casual: ["Got it, {place}!"] },
  enrollStart: { butler: ["Please read the lines on screen in your normal voice."], professional: ["Read the lines on screen in your normal voice."], casual: ["Read the lines on screen, just talk normally."] },
  enrollDone: { butler: ["Thank you. I shall know your voice now."], professional: ["Voiceprint saved."], casual: ["Got your voice!"] },
  enrollFail: { butler: ["I'm afraid I couldn't learn your voice: {why}"], professional: ["The voiceprint failed: {why}"], casual: ["Hmm, that didn't work: {why}"] },
  welcomeBack: { butler: ["Welcome back{name}. While you were away:", "Ah, welcome back{name}. I took the liberty of keeping notes:"], professional: ["Welcome back{name}. Since you left:"], casual: ["Welcome back{name}! While you were gone:"] },
  nothingNew: { butler: ["Nothing of note to report.", "All quiet. Suspiciously so, but quiet."], professional: ["Nothing to report."], casual: ["Nothing new."] },
};

const lastLine = new Map<string, number>();

/** A fixed line in the style, with {name} (", Sam"), {place} and {why} filled in. `pick` 0..1 chooses the variant;
 *  the same line never comes twice in a row for a key (the next variant is used instead). */
export function line(key: LineKey, style: Style, vars: { name?: string; place?: string; why?: string } = {}, pick = 0): string {
  const list = LINES[key][style];
  let i = Math.min(list.length - 1, Math.floor(Math.max(0, Math.min(0.999, pick)) * list.length));
  if (list.length > 1 && lastLine.get(`${key}:${style}`) === i) i = (i + 1) % list.length;
  lastLine.set(`${key}:${style}`, i);
  const t = list[i];
  return t.replace("{name}", vars.name ? `, ${vars.name}` : "").replace("{place}", vars.place ?? "").replace("{why}", vars.why ?? "");
}

export const STYLE_LABEL: Record<Style, string> = { butler: "Butler", professional: "Professional", casual: "Relaxed" };
