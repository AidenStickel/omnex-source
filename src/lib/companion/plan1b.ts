// Companion Part 1b, the pure part of the simple commands: what it says (short word and full sentence), which
// settings change (so the Companion page stays in step) and what the companion window does. ops1b.ts runs
// these and the commands that need Omnex (memory, timers, downloads…). Tests: tests/ui/companionPlan1b.test.mjs.
import { modeLine } from "./modes.ts";
import type { CompanionMode, CompanionSettings, ReplyLen } from "./settings.ts";

export interface Plan1b {
  short: string;
  long: string;
  set: Partial<CompanionSettings>;
  /** Companion window orders, in turn. */
  tell: { op: string; arg?: string }[];
}

const LENS: ReplyLen[] = ["short", "normal", "long"];
const cap = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());
const P = (short: string, long: string, set: Partial<CompanionSettings> = {}, ...tell: Plan1b["tell"]): Plan1b => ({ short, long, set, tell });
const r2 = (n: number) => Math.round(n * 100) / 100;

/** The plan for a simple Part 1b command, or null when ops1b.ts handles it itself. */
export function plan1b(op: string, arg: string, s: CompanionSettings): Plan1b | null {
  switch (op) {
    case "trick": return P("Ta-da!", "Here's a trick for you!", {}, { op: "trick" });
    case "highfive": return P("High five!", "High five! Touch my hand with your mouse.", {}, { op: "highfive" });
    case "look": return P("I'm looking!", "Eyes on you!", {}, { op: "look" });
    case "watch": return P("Watching!", "Okay, I'm watching.", {}, { op: "watch" });
    case "mode": {
      const mode = (arg === "off" ? "" : arg) as CompanionMode;
      const l = modeLine(mode, s.mode);
      return P(l.short, l.long, mode === s.mode ? {} : { mode }, { op: "mode", arg: mode || "off" });
    }
    case "calmer": return P("Okay, calmer.", "Okay, I'll be calmer.", { personality: "calm", liveliness: r2(Math.max(0, s.liveliness - 0.25)) }, { op: "play", arg: "happy" });
    case "playful": return P("Wheee!", "Okay, I'll be more playful!", { personality: "playful", liveliness: r2(Math.min(1, s.liveliness + 0.25)) }, { op: "play", arg: "excited" });
    case "talkless":
    case "talkmore": {
      const i = LENS.indexOf(s.replyLen) + (op === "talkless" ? -1 : 1);
      if (i < 0) return P("Already short.", "My answers are already as short as they get.", {});
      if (i >= LENS.length) return P("Already long.", "My answers are already as long as they get.", {});
      const len = LENS[i];
      return P(len === "short" ? "Short answers." : len === "long" ? "Longer answers." : "Normal answers.", `Okay, ${len === "normal" ? "normal-length" : len} answers from now on.`, { replyLen: len }, { op: "play", arg: "happy" });
    }
    case "rename": {
      const name = cap(arg.trim().replace(/[^a-z0-9' -]/gi, "")).slice(0, 24);
      if (!name) return P("What name?", "What should my name be?", {});
      return P(`I'm ${name}!`, `Okay, I'm ${name} now. Say “Hey ${name}” to call me.`, { name }, { op: "poof" });
    }
    case "goodjob": return P("Yay!", "Thanks! I'll do that more often.", {}, { op: "goodjob" });
    case "bad": return P("Sorry!", "Sorry, I'll do that less.", {}, { op: "bad" });
    case "sayhi": return P("Hi!", "Hi there!", {}, { op: "come" }, { op: "wave" });
    case "brain": {
      const brain = arg === "faster" ? "faster" : "smarter";
      return P(brain === "faster" ? "Faster brain!" : "Bigger brain!", brain === "faster" ? "Okay, I'll think with my faster brain." : "Okay, I'll think with my bigger, smarter brain.", { brain }, { op: "play", arg: "surprised" });
    }
    default: return null;
  }
}

/** The bubble's text length for "talk less / more". */
export const bubbleMax = (len: ReplyLen) => (len === "short" ? 120 : len === "long" ? 600 : 250);

/** A system line for the companion's own AI answers (jokes, chat, summaries), from its personality and length. */
export function aiStyle(s: Pick<CompanionSettings, "personality" | "customText" | "replyLen">): string {
  const who = s.personality === "calm" ? "a calm, helpful assistant" : s.personality === "playful" ? "a playful, funny little companion" : s.personality === "custom" && s.customText.trim() ? s.customText.trim().slice(0, 300) : "a friendly desktop buddy";
  const len = s.replyLen === "short" ? "Answer in one short sentence." : s.replyLen === "long" ? "Answer in up to five sentences." : "Answer in one to three sentences.";
  return `You are ${who}. ${len} Plain words, no lists or markdown.`;
}
