// Argus "Talk" by voice (zero tokens): briefings ("status report", "good morning" stays Part 1b's and calls the
// briefing), ending a conversation ("that's all"), personality, how proactive it is, the monitors, the owner's
// city, learning the owner's voice, whisper mode, the HUD panels and moving it to another monitor. Every phrase only
// counts while Argus is the companion (otherwise it falls through to the older meanings, like "that's all" = stop
// listening). Registered in companionCommands.ts; run by talkOps.ts through the companion action ("atalk…" ops).
// Tests: tests/ui/argusTalk.test.mjs, tests/ui/argusCamMove.test.mjs.
import type { ArgValue, Step } from "../../voice/commands.ts";
import type { CatalogEntry } from "../../voice/catalog.ts";
import { monitorNum } from "./camMove.ts";

/** Kept in step by the main window (talkRt.ts): Argus is the companion, and its conversation setting. */
export const talkLive = { argus: false, convo: true, /** The welcome-home routine or its song is on ("stop the song" is about that one, else the PC's music). */ song: false };

type Slots = Record<string, string>;
const N = "[hey] [argus|hologram|companion] ";
const op = (o: string, arg = ""): Step => ({ action: "companion", args: (arg ? { op: o, arg } : { op: o }) as Record<string, ArgValue> });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Companion", describe: `Argus: ${describe}`, example, phrases: phrases.map((p) => N + p), to: (s) => (talkLive.argus ? to(s) : null) });

export const ARGUS_TALK: CatalogEntry[] = [
  // ---- just for fun (owner, 2026-12-27): "wake up, daddy's home" → "Welcome home, sir." and a song ----
  E("welcome home", "wake up daddys home", ["wake up [its] (daddys|dads|daddy is|dad is) home", "(daddys|daddy is|dads) home"], () => op("atalkhome")),
  E("stop the welcome song", "stop the song", ["(stop|pause|end) (the|that|your|my) song"], () => (talkLive.song ? op("atalkhome", "stop") : { action: "media", args: { op: "pause" } })),
  // ---- briefings (answer 2) ----
  E("status report", "status report", ["[give me] [a|the|your] (status report|sitrep|situation report|status update)", "(brief me|catch me up|whats the situation|how are things looking)"], () => op("atalkbrief", "status")),
  E("morning briefing", "give me my morning briefing", ["[give me] [my|the] morning (briefing|brief|report|rundown)", "brief me for the (day|morning)"], () => op("atalkbrief", "morning")),
  E("evening wrap-up", "wrap up my day", ["[give me] [my|the] evening (wrap up|wrapup|briefing|summary|report)", "(wrap up|sum up|summarize) (my|the) day", "how did (today|my day) go"], () => op("atalkbrief", "evening")),
  // ---- conversation (answer 4) ----
  E("end the conversation", "thats all", ["(thats all|that is all|that will be all|thatll be all|thats it for now|nothing else|no more questions|were done|we are done|dismissed)", "(thanks|thank you|okay|ok|great|perfect) (thats all|thats it|that is all|that will be all)", "(goodbye|bye|see you) argus"], () => (talkLive.convo ? op("atalkend") : null)),
  E("whisper mode", "whisper mode on", ["[turn on|start] whisper mode [on]", "(talk|speak) (quietly|softly) [please]", "whisper to me"], () => op("atalkwhisper", "on")),
  E("whisper mode off", "whisper mode off", ["(turn off|stop|end) whisper mode", "whisper mode off", "(talk|speak) normally [again]"], () => op("atalkwhisper", "off")),
  E("only obey my voice", "only listen to my voice", ["only (listen to|obey|answer) (me|my voice)", "(turn on|use) voice (lock|recognition)"], () => op("atalkowner", "on")),
  E("listen to anyone", "listen to anyone", ["(listen to|obey|answer) (anyone|everyone|everybody)", "(turn off|stop) voice (lock|recognition)"], () => op("atalkowner", "off")),
  E("learn my voice", "learn my voice", ["(learn|remember|enroll|record) my voice", "set up voice (recognition|lock)"], () => op("atalkenroll")),
  // ---- personality (answer 3) ----
  E("butler personality", "be a butler", ["(be|act like|talk like) a butler", "(use|switch to) [the] butler [personality]"], () => op("atalkstyle", "butler")),
  E("professional personality", "be professional", ["be [more] (professional|formal)", "(use|switch to) [the] professional [personality]", "no more jokes"], () => op("atalkstyle", "professional")),
  E("adaptive personality", "adapt to me", ["adapt to (me|what im doing)", "(use|switch to) [the] adaptive [personality]", "be yourself"], () => op("atalkstyle", "adaptive")),
  // ---- proactivity (answer 1) ----
  E("speak up more", "be more proactive", ["be more proactive", "(speak|talk) up more [often]", "tell me (everything|more things) [by yourself]"], () => op("atalkpro", "very")),
  E("only when asked", "only speak when i ask", ["only (speak|talk) when (i ask|asked|spoken to|i talk to you)", "dont speak up [by yourself]", "stop speaking up"], () => op("atalkpro", "asked")),
  E("speak up when it matters", "only speak up when it matters", ["[only] speak up when it matters", "(normal|usual) proactivity", "be less proactive"], () => op("atalkpro", "matters")),
  // ---- monitors (answer 18) ----
  E("follow my attention", "follow my attention", ["follow (my attention|my eyes)", "follow me across [the] (screens|monitors)", "go where i look"], () => op("atalkmon", "follow")),
  E("stay on this monitor", "stay where i put you", ["stay (where i put you|on this (screen|monitor))", "dont follow me across [the] (screens|monitors)"], () => op("atalkmon", "stay")),
  E("home monitor", "make this monitor your home", ["make this (screen|monitor) your home", "(live|stay home) on this (screen|monitor)", "this is your [home] (screen|monitor)"], () => op("atalkmon", "home")),
  // ---- moving it to another monitor (2026-12-27, camMove.ts) ----
  E("move one monitor left", "move to the left screen", ["(go|move|jump|head|slide) [over] [to] [the] [one] left (screen|monitor|display) [please]", "(go|move|jump|head|slide) [one] (screen|monitor|display) [over] to the left", "(go|move|jump|slide) [one] (screen|monitor|display) left"], () => op("atalkmove", "left")),
  E("move one monitor right", "move to the right screen", ["(go|move|jump|head|slide) [over] [to] [the] [one] right (screen|monitor|display) [please]", "(go|move|jump|head|slide) [one] (screen|monitor|display) [over] to the right", "(go|move|jump|slide) [one] (screen|monitor|display) right"], () => op("atalkmove", "right")),
  E("go to monitor N", "go to monitor 3", ["(go|move|jump|head) [over] to (monitor|screen|display) [number] {n} [please]", "(go|move|jump|head) [over] to [the] {n} (monitor|screen|display) [please]"], (s) => (monitorNum(s.n) ? op("atalkmove", String(monitorNum(s.n))) : null)),
  E("come to the monitor I look at", "come to this screen", ["come [over] to (this|my) (screen|monitor|display)", "come to the (screen|monitor) im looking at"], () => op("atalkmove", "look")),
  // ---- the owner's place, HUD ----
  E("my city (for the weather)", "my city is denver", ["my (city|town|location) is {place}", "i live in {place}", "set my (city|location) to {place}"], (s) => (s.place && s.place.split(" ").length <= 5 ? op("atalkplace", s.place) : null)),
  E("clear the panels", "clear the panels", ["(clear|hide|close) (the|your|all) (panels|hud|screens|popups|cards)"], () => op("atalkhud", "hide")),
  // ---- popup cards (2026-12-27, cardsRt.ts): "What I'm doing" ----
  E("what are you doing", "what are you doing", ["(what are you|whatre you|what you) (doing|working on|up to) [right now|now]", "(what|whats) (are you busy with|keeping you busy)", "show me (what youre doing|your tasks)"], () => op("atalkdoing")),
];
