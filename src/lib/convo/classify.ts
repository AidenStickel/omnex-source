// Smarter conversation: where a sentence goes (owner's answers 1, 6, 12, 15, 16 and 19, 2026-12-27). Commands win
// when the sentence clearly asks for an action; everyday phrases get an instant canned reply; anything else that
// isn't a command goes to the local brain and is answered in place, by voice (no page switch); "I don't have that
// command" is only for clear actions nothing matched (the voice ladder then offers its best guess: "I believe you
// meant … Shall I?"). Pure: tests in tests/ui/convoRoute.test.mjs.
import { cleanTranscript, normalize } from "../voice/text.ts";
import { chattable } from "../voice/v3/hearGuard.ts";
import { smallTalkLead, smallTalkOf, type Intent } from "./smalltalk.ts";
import type { Address } from "../argus/talk/settings.ts";

/** What voice control's rules decided (v3/resolve.ts), in short. */
export interface Decided {
  kind: "run" | "ask" | "partial" | "none" | "correction";
  /** The actions of a run ("greet", "companion:feel", "open_app"…). */
  actions?: string[];
  /** "built-in, several" for several commands in one sentence. */
  via?: string;
}

export type ConvoRoute =
  | { kind: "rate"; good: boolean }
  | { kind: "callMe"; name: string }
  | { kind: "address"; to: Address }
  | { kind: "fixReply"; avoid: string }
  | { kind: "small"; intent: Intent }
  | { kind: "lead"; intent: Intent; rest: string }
  | { kind: "selfhelp"; what: "all" | "how"; query: string }
  | { kind: "multi" }
  | { kind: "command" }
  | { kind: "chat"; more: boolean; text?: string }
  | { kind: "unclear" };

export interface RouteCtx {
  smallTalk: boolean;
  chat: boolean;
  persona: "argus" | "buddy" | "neutral";
  /** Ms since its last conversational reply (Infinity = none in this conversation). */
  sinceReply: number;
  /** A local model can answer now. */
  brain: boolean;
}

/** Ratings count for this long after a reply. */
export const RATE_MS = 3 * 60_000;

const GOOD = /^(?:(?:that was|thats|that is|what a|very|really)\s+)?(?:a\s+)?(?:good|great|nice|perfect|excellent|brilliant|helpful|lovely)\s+(?:answer|reply|response)$|^(?:thats|that is|thats exactly|you are|youre) (?:right|correct|exactly right)$/;
const BAD = /^(?:(?:that was|thats|that is|what a|very|really)\s+)?(?:a\s+)?(?:bad|wrong|terrible|poor|awful|useless|weird|incorrect|unhelpful|not a good|not a great)\s+(?:answer|reply|response)$|^(?:thats|that is|you are|youre) (?:wrong|not right|incorrect)$|^that answer was (?:wrong|bad)$/;

/** Leading names of who is spoken to ("Argus, …", "buddy …"): voice control's older phrase lists don't expect them. */
const LEAD_NAME = /^(?:(?:hey|ok|okay|yo)[\s,]+)?(?:argus|omnex|buddy|bot|crt bot|robot|companion)\b[\s,.:;!-]*/i;
export function stripLeadName(text: string, own = ""): string {
  let t = text.trim().replace(LEAD_NAME, "");
  if (own.trim()) t = t.replace(new RegExp(`^(?:(?:hey|ok|okay)[\\s,]+)?${own.trim().replace(/[^a-z0-9 ]/gi, "")}\\b[\\s,.:;!-]*`, "i"), "");
  return t.trim();
}

/** "Call me Sam" / "you can call me Sam" (a name, not "a taxi" or "back"). */
export function callMeOf(text: string): string | null {
  const m = /^(?:please |from now on |you can |just |actually )*call me (.+?)(?: from now on| please| instead)?[.!]*$/i.exec(text.trim());
  if (!m) return null;
  const name = m[1].trim().replace(/^["“']|["”']$/g, "");
  const n = normalize(name);
  if (!n || n.split(" ").length > 3 || /^(?:a|an|the|back|later|when|if|at|in|on|tomorrow|tonight|now|again|sir|by|maybe|it|that|this|my)\b/.test(n)) return null;
  return name.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 30);
}

/** "Don't call me sir" → none; "call me sir" → sir; "use my name" → name. */
export function addressChange(text: string): Address | null {
  const n = normalize(text);
  if (/^(?:please )?(?:dont|do not|stop|no need to|you dont have to|you dont need to|quit) (?:call(?:ing)? me sir|say(?:ing)? sir)/.test(n)) return "none";
  if (/^(?:please )?(?:just )?call me sir$|^(?:say|use) sir(?: again)?$/.test(n)) return "sir";
  if (/^(?:please )?(?:use|call me by|say) my (?:first )?name$/.test(n)) return "name";
  return null;
}

/** "Don't say it like that" → "" (the last reply); "don't say cheers" → "cheers". Null otherwise. */
export function replyFixOf(text: string): string | null {
  const n = normalize(text);
  if (/^(?:please )?(?:dont|do not|never|stop) (?:say(?:ing)?|talk(?:ing)?) (?:it |that )?(?:like that|that way)(?: again)?$|^(?:please )?(?:dont|do not|never) say that(?: again| anymore)?$|^stop saying that$|^i dont like (?:it )?when you say that$|^i dont like that (?:answer|reply|line)$|^dont talk like that$/.test(n)) return "";
  const m = /^(?:please )?(?:don'?t|do not|never|stop) say(?:ing)? ["“']?(.+?)["”']?(?: again| anymore)?[.!]*$/i.exec(text.trim().replace(/\u2019/g, "'"));
  if (m && !/^(?:that|it|this|so)\b/i.test(m[1])) return m[1].trim().replace(/[.!]+$/, "").slice(0, 120);
  return null;
}

const ALL_HELP = /^(?:so |and |ok |okay )?(?:what (?:can|do) you do|what are you able to do|what all can you do|what else can you do|what can i (?:say|ask you|tell you|ask|do with you)|what do you know how to do|what are your (?:skills|abilities|features|commands)|what things can you do|tell me what you can do|how can you help(?: me)?)$/;
const HOW_HELP = /^(?:so |and |ok |okay )?(?:how (?:do|can|would|should) i (?:make|get|tell|ask|have) you(?: to)?|how do i (?:say|ask) (?:for|to)|whats the (?:command|phrase) (?:for|to)|what do i say to|what (?:should|do) i say (?:to|for)|is there a (?:command|phrase) (?:for|to)|can i (?:make|get|ask) you(?: to)?)\s+(.+)$/;

/** "what can you do" / "how do I make you dim the lights" → self-help (answered from the command lists). */
export function selfHelpOf(text: string): { what: "all" | "how"; query: string } | null {
  const n = normalize(stripLeadName(text));
  if (ALL_HELP.test(n)) return { what: "all", query: "" };
  const m = HOW_HELP.exec(n);
  return m ? { what: "how", query: m[1].replace(/\s+(?:by voice|with my voice|with voice|please)$/, "").trim() } : null;
}

// Clear actions: these first words (after "please", "can you"…) ask the PC to do something.
const ACTION = /^(?:open|close|start|launch|run|play|pause|resume|stop|turn|set|switch|send|email|message|text|create|make|build|fix|install|uninstall|download|delete|remove|move|rename|search|find|go|show|hide|book|buy|order|schedule|mute|unmute|skip|next|previous|lock|restart|reboot|shut|log|sign|enable|disable|toggle|scroll|click|press|type|copy|paste|save|undo|redo|record|take|capture|call|add|put|bring|dim|brighten|raise|lower|increase|decrease|minimize|maximize|restore|refresh|reload|clear|empty|cancel|connect|disconnect|pin|unpin|zoom|print|share|upload|export|import|update|scan|clean|kill|end|join|leave|exit|quit|change|reset|activate|deactivate|unlock)\b/;
const POLITE = /^(?:please |can you |could you |would you |will you |can you please |could you please |i want you to |i need you to |go ahead and |id like you to |i would like you to |lets |hey |ok |okay )+/;
const TALK = /^(?:tell me|explain|describe|teach me|talk|chat|say something|help me understand|give me (?:your|an?) (?:opinion|thought|idea|take))/;

/** A clear request for an action (not a question, not a remark). */
export function isAction(text: string): boolean {
  const n = normalize(stripLeadName(text)).replace(POLITE, "");
  if (!n || TALK.test(n)) return false;
  return ACTION.test(n);
}

/** "ask what the capital of Australia is" with no AI named: a question to answer in place, not a chat-page send. */
export function plainAsk(text: string): string | null {
  const m = /^(?:please )?ask (?!(?:the ai|the assistant|ai|the chat|claude|chatgpt|gpt|gemini|codex)\b)(.+)$/i.exec(stripLeadName(text));
  return m && m[1].trim().split(/\s+/).length >= 2 ? m[1].trim() : null;
}

/** Things voice control runs that are really conversation (Argus answers them in its own voice). */
const CHATTY = new Set(["greet", "companion:feel"]);

/** Where the sentence goes. */
export function routeOf(text: string, d: Decided, c: RouteCtx): ConvoRoute {
  // "[BLANK_AUDIO]" is a marker, not words.
  const n = normalize(stripLeadName(cleanTranscript(text)));
  if (!n) return { kind: "command" };
  if (d.kind === "correction") return { kind: "command" };
  if (c.sinceReply <= RATE_MS && (GOOD.test(n) || BAD.test(n))) return { kind: "rate", good: GOOD.test(n) };
  const fix = replyFixOf(text);
  if (fix !== null && (fix || c.sinceReply <= RATE_MS)) return { kind: "fixReply", avoid: fix };
  const to = addressChange(text);
  if (to) return { kind: "address", to };
  const name = d.kind === "run" ? null : callMeOf(text);
  if (name) return { kind: "callMe", name };
  const help = selfHelpOf(text);
  if (help) return { kind: "selfhelp", ...help };
  const runs = d.kind === "run";
  const acts = d.actions ?? [];
  const chatty = runs && acts.length > 0 && acts.every((a) => CHATTY.has(a));
  if (c.smallTalk) {
    const intent = smallTalkOf(text);
    if (intent === "more") {
      if (c.chat && c.brain && c.sinceReply <= 5 * 60_000) return { kind: "chat", more: true };
      if (!runs) return { kind: "small", intent };
    } else if (intent) {
      // A real command wins ("good night" runs the night routine, "bye" stops listening); the companion's mood
      // answer stays CRT Bot's, Argus answers "how are you" itself.
      const companionFeel = acts.includes("companion:feel");
      if (!runs || (chatty && (!companionFeel || c.persona === "argus"))) return { kind: "small", intent };
    }
    if (!runs) {
      const lead = smallTalkLead(text);
      if (lead) return { kind: "lead", ...lead };
    }
  }
  // "ask how far the moon is" (no AI named) is a question for the brain, answered here by voice.
  const q = runs && acts.length === 1 && acts[0] === "send_message" ? plainAsk(text) : null;
  if (q && c.chat && c.brain) return { kind: "chat", more: false, text: q };
  if (runs) return d.via === "built-in, several" ? { kind: "multi" } : { kind: "command" };
  if (d.kind === "ask" || d.kind === "partial") return isAction(text) || !c.chat || !c.brain || !chattable(text) ? { kind: "command" } : { kind: "chat", more: false };
  if (isAction(text)) return { kind: "unclear" };
  // Only real sentences go to the brain: one stray word ("and") or letter soup is not a conversation.
  if (c.chat && c.brain && chattable(text)) return { kind: "chat", more: false };
  return { kind: "unclear" };
}
