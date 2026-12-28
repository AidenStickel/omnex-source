// Argus's tools (Argus Brain 2, phase 2): what may be looked up on this PC before he answers. Most tools are a built-in
// voice phrase run quietly, and only one that reads (readOnly checks every run). Nothing here can change anything. What
// the owner asked to be DONE is found by plain code in clauses.ts, never by the model. Pure:
// tests/ui/argusAgent.test.mjs.
import { normalize } from "../../voice/text.ts";
import type { Step } from "../../voice/commands.ts";

export interface Tool {
  name: string;
  /** For the model: when to use it. */
  when: string;
  /** What `input` is ("" = nothing). */
  input: string;
  /** The built-in phrase that answers it; missing = run.ts has its own code (search, memory, Wikipedia, help). */
  phrase?: (input: string) => string;
  /** Text written by other people (emails, web pages, files): a condition judged from it needs the owner's yes. */
  outside?: boolean;
}

const clean = (s: string) => normalize(s).split(" ").slice(0, 10).join(" ");
const DAY = /\b(?:today|tonight|tomorrow|yesterday|this week|next week|this weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/;
const day = (s: string) => DAY.exec(clean(s))?.[0] ?? "";

export const TOOLS: Tool[] = [
  { name: "calendar", when: "their calendar: events, meetings, whether they are free", input: "the day (today, tomorrow, friday)", phrase: (i) => `whats on my calendar ${day(i) || "today"}` },
  { name: "weather", when: "the weather now, today or tomorrow, rain, temperature", input: "a city, or tomorrow, or empty for here", phrase: (i) => { const c = clean(i); return /\btomorrow\b/.test(c) ? "whats the weather tomorrow" : !c || DAY.test(c) || /\d|^(?:here|now|home|outside|high|low|the|rain|snow|temperature)\b/.test(c) ? "whats the weather" : `whats the weather in ${c}`; } },
  { name: "timers", when: "their running timers and reminders and the time left", input: "", phrase: () => "how much time is left" },
  { name: "pc", when: "how busy or hot this PC is: processor, memory, graphics card, disk space", input: "", phrase: () => "how is my pc doing" },
  { name: "apps", when: "which programs are open now", input: "", phrase: () => "what apps are open" },
  { name: "music", when: "what song or video is playing", input: "", phrase: () => "whats playing" },
  { name: "daylog", when: "what they did on this PC before: work, games, programs, how long, when last", input: "a question like: what did i work on tuesday, when did i last use blender, how long did i work today", phrase: (i) => clean(i) },
  { name: "news", when: "today's news headlines", input: "", phrase: () => "whats in the news", outside: true },
  { name: "email", when: "their new email", input: "", phrase: () => "check my email", outside: true },
  { name: "notes", when: "something they wrote down in their notes", input: "the words to look for" },
  { name: "files", when: "something in their files, documents or old chats", input: "the words to look for", outside: true },
  { name: "memory", when: "something they told you before or you two talked about", input: "the words to look for" },
  { name: "wikipedia", when: "facts about the world: people, places, history, science", input: "the topic", outside: true },
  { name: "help", when: "how to do something in Omnex or with Argus", input: "what they want to do" },
];
const ABOUT_STOP = new Set("what whats did do does i my me the a an in on of to for and or is are was were it that this about say said says write wrote written down note notes file files document documents find look search have has any anything something there you your tell told remember when where which who how if then can could please check read".split(" "));
const about = (n: string) => n.split(" ").filter((w) => !ABOUT_STOP.has(w)).slice(0, 6).join(" ");
const WEATHER = /\b(?:weather|forecast|umbrella)\b|\b(?:high|low|temp)\b.*\b(?:today|tonight|tomorrow|outside)\b(?!.*\b(?:pc|computer|cpu|gpu)\b)|\b(?:is|will|does|did|going to|gonna|if|unless|should|supposed to|chance of|any|it|its) (?:it |be |to |get |still |going to |gonna )*(?:rain|rains|raining|rainy|snow|snows|snowing|storm|storming|sunny|windy|cloudy|foggy|icy|freezing)\b|\b(?:hot|cold|warm|chilly|freezing|sunny|windy|nice|humid|degrees)\b.*\b(?:out|outside|tonight|today|tomorrow|this (?:morning|afternoon|evening|weekend))\b(?!.*\b(?:pc|computer|cpu|gpu|processor|graphics)\b)|\btemperature\b(?!.*\b(?:pc|computer|cpu|gpu|processor|graphics|oven|boil\w*)\b)/;
/** Tools a sentence names outright ("my notes", "my calendar"): run by plain code, with no model to pick them. */
const NAMED: [RegExp, string, (n: string) => string | null][] = [
  [/\b(?:calendar|schedule|meetings?|appointments?)\b|\b(?:am|are) (?:i|we) (?:free|busy|available)\b|\bif (?:im|i am|were) (?:free|busy)\b|\bdo i have (?:any(?:thing)?|plans)\b(?!.*\b(?:timers?|emails?|notes?|files?|reminders?)\b)/, "calendar", (n) => day(n)],
  [WEATHER, "weather", (n) => (/\btomorrow\b/.test(n) ? "tomorrow" : (/\b(?:weather|raining|snowing|forecast) (?:like )?in ([a-z]+(?: [a-z]+)?)(?= and\b| or\b|$)/.exec(n)?.[1] ?? ""))],
  [/\bnotes?\b(?! (?:that|to|down))/, "notes", (n) => about(n) || null],
  [/\b(?:my|the) (?:files?|documents?)\b/, "files", (n) => about(n) || null],
  [/\b(?:e ?mails?|mail|inbox)\b/, "email", () => ""],
  [/\b(?:timers?|reminders?) (?:running|left|set|going|on|do i|are)\b|\b(?:any|my|which|what|no) (?:\w+ )?timers?\b|\b(?:left|remaining|long)\b.*\btimer\b/, "timers", () => ""],
  [/\b(?:pc|computer|cpu|processor|gpu|graphics card|ram)\b(?=.*\b(?:hot|hotter|warm|cool|busy|slow|memory|temperature|used|using|load|percent|degrees|full)\b)|\b(?:hot|busy|slow|temperature)\b.*\b(?:pc|computer|cpu|processor|gpu|graphics card)\b|\bmemory\b.*\b(?:pc|computer)\b|\b(?:memory|ram|cpu|gpu|processor) (?:use|usage|load|is (?:over|under|above|below))\b|\b(?:pc|computer) (?:doing|holding up)\b/, "pc", () => ""],
  [/\b(?:apps?|programs?|windows) (?:are|is|do i have|i have)?\s*(?:open|running)\b/, "apps", () => ""],
  [/\b(?:song|track|music|video)\b.*\b(?:playing|on now|on right now|thats on)\b|\b(?:what|which) (?:song|track|music)\b.*\b(?:this|on)\b|\bthis song\b/, "music", () => ""],
  [/\b(?:news|headlines)\b/, "news", () => ""],
  [/\b(?:did|do) (?:i|we|you)\b.*\b(?:talk|talked|tell you|told you|mention|mentioned|remember)\b|\bi told you\b/, "memory", (n) => about(n.replace(/\b(?:we|talk|talked|regarding|mentioned|mention)\b/g, " ").replace(/\s+/g, " ")) || null],
];
export function namedTools(text: string): { tool: string; input: string }[] {
  const n = normalize(text);
  const out: { tool: string; input: string }[] = [];
  for (const [re, tool, input] of NAMED) {
    const i = re.test(n) ? input(n) : null;
    if (i !== null) out.push({ tool, input: i });
  }
  return out.slice(0, 3);
}

/** The model has what it needs. */
export const ANSWER = "answer";

const READS = new Set(["timers_status", "pc_status", "whats_open", "whats_playing", "tell_time", "tell_date", "usage_today", "omnex_status"]);
const READ_OPS: Record<string, Set<string>> = { argus_mind: new Set(["weather", "weathertomorrow", "agenda", "news", "mail", "scores", "fact", "recall"]), argus_aware: new Set(["day"]) };
/** Only looks: the one kind of command a lookup may run. */
export const readOnly = (s: Step) => READS.has(s.action) || !!READ_OPS[s.action]?.has(String(s.args.op ?? ""));

const COND = /\b(?:if|unless|when|whenever|once|as long as|so long as|provided|assuming|in case|in the event|as soon as|should it|next time)\b/;
const DOING = /\b(?:remind|set|open|close|turn|switch|play|pause|resume|skip|start|stop|launch|run|note|write|add|make|create|show|mute|unmute|dim|brighten|lower|raise|lock|restart|reboot|shut|minimize|maximize|put|cancel|send|wake|engage|activate|delete|clear)\b/;
const ASKS = /^(?:what|whats|when|whens|where|wheres|who|whos|which|how|hows|why|is|are|am|was|were|do|does|did|have|has|had|can|could|will|would|should|any|anything|tell me|show me|check|read|look|find|remember|give me|let me know)\b/;
const MINE = /\b(?:my|mine|ive|i have|i got|did i|do i|have i|am i|was i|i (?:said|told|wrote|saved|asked|mentioned|had|used|played|worked|opened|listened|watched|coded|spent)|last time i|we (?:said|talked|spoke|decided)|did we|on this (?:pc|computer))\b/;
const TALK = /\b(?:joke|story|poem|song about|opinion|think|feel|love|hate|believe|mean|chance with|recommend|advice|should i (?:tell|say|ask|quit|buy|date))\b/;

/** Is this a sentence the tools help with? Everything else goes straight to the chat model, with no extra wait. */
export function wantsTools(text: string): boolean {
  const n = normalize(text).replace(/^(?:(?:hey|ok|okay|so|and|please|argus|um|uh|well) )+/, "");
  const words = n.split(" ").length;
  if (words < 3 || words > 45) return false;
  if (COND.test(n) && DOING.test(n)) return true;
  if (TALK.test(n)) return false;
  return namedTools(n).length > 0 || (ASKS.test(n) && MINE.test(n));
}
