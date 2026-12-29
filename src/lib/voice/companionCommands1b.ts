// Companion voice commands, Part 1b (spec docs/superpowers/specs/2026-12-26-companion-voice-commands.md):
// fun, attention, timers, modes, personality, pet care, chat, Omnex, media, info, routines, capture and the
// What's New tour. Every phrase works with or without the character's name ("Bot, tell me a joke"); the
// natural wordings sit in the patterns and in COMPANION_SYNONYMS (the meaning ladder's rung 2). Commands
// that would change an existing meaning ("copy that", "good morning") only count while the companion is on.
// Tests: tests/ui/companionCommands1b.test.mjs. Loaded after start-up (companionCommands.ts installs it).
import type { ArgValue, Step } from "./commands.ts";
import type { CatalogEntry } from "./catalog.ts";
import { live } from "../companion/live.ts";
import { parseDuration } from "./everyday.ts";

type Slots = Record<string, string>;
const N = "[hey] [crt bot|crt|robot|bot|companion|buddy] ";
const st = (action: string, args: Record<string, ArgValue> = {}): Step => ({ action, args });
const op = (o: string, arg = "") => st("companion", arg ? { op: o, arg } : { op: o });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Companion", describe, example, phrases: phrases.map((p) => (p.startsWith("!") ? p.slice(1) : N + p)), to });
const brainPick = (w: string) => (/fast|quick/.test(w) ? op("brain", "faster") : /big|smart|better|clever/.test(w) ? op("brain", "smarter") : null);
/** Only while the companion is on (else the phrase keeps its old meaning). */
const whenOn = (f: (s: Slots) => Step | null) => (s: Slots) => (live.on ? f(s) : null);

const MODE_RE = "(focus|game|gaming|party|night)";
export const modeOf = (w: string) => (w === "gaming" ? "game" : w);

export const COMPANION_1B: CatalogEntry[] = [
  // ---- fun ----
  E("tell a joke", "tell me a joke", ["(tell me|tell|say) a [funny] joke", "make me laugh", "[got|know] any [good] jokes", "joke please"], () => op("joke")),
  E("a fun fact", "tell me a fun fact", ["(tell me|give me|say) a [fun|cool|random] fact", "teach me something [new|cool]", "did you know something"], () => op("fact")),
  E("how it feels", "how are you feeling", ["how (are you|do you feel) [feeling|doing|today]", "hows it going", "are you (ok|okay|happy|bored|tired)", "whats your mood", "how is your mood"], () => op("feel")),
  E("do a trick", "do a trick", ["(do|show me) a trick", "show off", "do something cool"], () => op("trick")),
  E("high five", "high five", ["[give me a] high (five|5)", "gimme five", "up top"], () => op("highfive")),
  E("play a mini game", "play rock paper scissors", ["[lets] play rock paper (scissors|scissor)", "rock paper scissors"], () => op("game", "rps")),
  E("guess the number", "play guess the number", ["[lets] play guess the number", "guess (my|the) number", "pick a secret number"], () => op("game", "guess")),
  E("play catch", "play catch", ["[lets] play catch", "throw me (the|a) ball"], () => op("game", "catch")),
  E("play a game", "play a game", ["[lets] play a [mini] game", "(i am|im) bored [lets play]"], () => op("game", "")),
  // ---- attention ----
  E("look at me", "look at me", ["look at me", "eyes on me", "over here"], () => op("look")),
  E("watch this", "watch this", ["watch this", "check this out", "look at this"], () => op("watch")),
  E("mute for an hour", "be quiet for an hour", ["(be quiet|mute [yourself]|stop talking|go quiet|hush) for (an|1|one) hour", "mute (yourself|your voice) for a while"], () => op("mute", "60")),
  E("mute for minutes", "be quiet for 20 minutes", ["(be quiet|mute [yourself]|stop talking|go quiet) for {n} minutes"], (s) => (/^\d+$/.test(s.n) ? op("mute", s.n) : null)),
  // Quiet mode (owner, 2026-12-27): stays silent (answers only in its bubble) until "you can talk again".
  E("quiet mode", "you talk too much", ["(you talk|youre talking|you are talking) too much", "too much talking", "(stay|keep|go) quiet", "be quiet (from now on|until i say so|for now)", "[turn on] quiet mode [on]", "stop talking so much", "silence yourself"], () => op("hush")),
  E("talk again", "you can talk again", ["you can (talk|speak) (again|now)", "(talk|speak) (again|normally) [again]", "unmute yourself", "quiet mode off", "(turn off|end|stop) quiet mode"], () => op("talkagain")),
  E("talk louder", "talk louder", ["(talk|speak) (louder|up)", "speak up", "i cant hear you"], () => op("louder")),
  E("talk softer", "talk softer", ["(talk|speak) (softer|quieter|more quietly)", "(be|a bit) quieter", "too loud"], () => op("softer")),
  // ---- timers ----
  E("remind me at a time", "remind me at 5 pm to stretch", ["!remind me at {time} to {text}", "!remind me to {text} at {time}"], (s) => op("remindat", `${s.time}|${s.text}`)),
  E("a timer it holds", "hold a timer for 5 minutes", ["(hold|show|give me) a timer for {duration}", "count down [from] {duration}"], (s) => (parseDuration(s.duration) ? st("timer", { duration: s.duration }) : null)),
  E("focus timer (pomodoro)", "start a focus timer", ["(start|begin) a (focus|pomodoro) (timer|session)", "pomodoro [time|timer]", "focus timer", "help me focus"], () => op("pomodoro", "start")),
  E("stop the focus timer", "stop the focus timer", ["(stop|end|cancel) the (focus|pomodoro) [timer|session]", "(stop|end) (pomodoro|focusing)"], () => op("pomodoro", "stop")),
  E("tell me when it finishes", "tell me when the download finishes", ["(tell|let) me [know] when {what} (finishes|is done|is finished|completes|ends)", "ping me when {what} (finishes|is done)"], (s) => op("watchfor", s.what)),
  // ---- modes ----
  E("a mode", "focus mode", ["[go into|start|turn on|enter|switch to] {m} mode [on|please]"], (s) => (/^(focus|game|gaming|party|night)$/.test(s.m) ? op("mode", modeOf(s.m)) : null)),
  E("party mode", "time to party", ["(lets|time to) party", "party time"], () => op("mode", "party")),
  E("game mode", "im going to play a game", ["(im|i am) (going to|gonna) (game|play a game)", "game time"], () => op("mode", "game")),
  E("end a mode", "stop focus mode", [`(stop|end|exit|leave|quit|turn off|cancel) [the] ${MODE_RE} mode`, `${MODE_RE} mode off`, "(back to normal|normal mode|regular mode)", "(im|i am) done (gaming|focusing|partying)"], () => op("mode", "off")),
  // ---- personality ----
  E("be calmer", "be calmer", ["(be|act) (calmer|more calm|less hyper|chill)", "calm down", "relax"], () => op("calmer")),
  E("be more playful", "be more playful", ["(be|act) (more playful|playful|more fun|sillier|more silly)", "liven up"], () => op("playful")),
  E("talk less", "talk less", ["(talk|say) less", "(shorter|short) answers", "less talking", "keep it short"], () => op("talkless")),
  E("talk more", "talk more", ["(talk|say) more", "(longer|long) answers", "tell me more stuff"], () => op("talkmore")),
  E("call me a name", "call me sam", ["!call me {name}", "!my name is {name}"], (s) => (s.name.split(" ").length <= 3 && !/^(back|later|maybe|tomorrow)$/.test(s.name) ? op("callme", s.name) : null)),
  E("rename the companion", "your name is pip", ["!your name is [now] {name}", "!(i will|ill|i'll) call you {name}", "!(change|set) your name to {name}"], (s) => (s.name.split(" ").length <= 2 ? op("rename", s.name) : null)),
  // ---- pet care ----
  E("play fetch", "play fetch", ["[lets] play fetch", "fetch [the ball]", "go fetch"], () => op("game", "fetch")),
  E("good job", "good job", ["(good|great|nice) (job|work|one|boy|girl|bot|companion)", "well done", "(you are|youre) (the best|awesome|great)", "i like that"], whenOn(() => op("goodjob"))),
  E("that was bad", "bad companion", ["bad (boy|girl|bot|companion|job)", "that was (bad|annoying)", "(dont|do not) do that [again]", "naughty"], whenOn(() => op("bad"))),
  E("come say hi", "come say hi", ["come (say|and say) (hi|hello)", "say hi", "say hello"], () => op("sayhi")),
  // ---- chat ----
  E("let's chat", "chat with me", ["lets (chat|have a chat|talk for a bit|hang out)", "(chat|hang out) with me", "have a chat [with me]", "talk for a bit", "keep me company"], () => op("chat")),
  E("remember that", "remember that i like green tea", ["!remember that {text}", "!remember {text}", "!dont forget that {text}"], (s) => (s.text.split(" ").length >= 2 ? op("remember", s.text) : null)),
  E("what it remembers", "what do you remember about me", ["what do you (remember|know) about me", "what have i told you", "what do you know about me"], () => op("recall")),
  // ---- Omnex ----
  E("switch your brain", "use your faster brain", ["use your {pick} brain", "think {pick}"], (s) => brainPick(s.pick)),
  E("improve yourself", "improve yourself", ["(improve|upgrade|better) yourself", "get better at (listening|this|commands)", "practice your commands"], () => st("voice_teach", { op: "train" })),
  E("how's my PC", "hows my pc", ["(hows|how is) (my|the) (pc|computer)", "is my (pc|computer) (ok|okay|hot|busy)", "(pc|computer) check"], () => op("pc")),
  E("what's downloading", "whats downloading", ["(whats|what is) downloading", "(any|how are [my]) downloads [going]", "(check|show) [my] downloads"], () => op("downloads")),
  E("pause all downloads", "pause my downloads", ["pause [all] [the|my] downloads"], whenOn(() => op("pausedl"))),
  // ---- media ----
  E("play music and dance", "play music and dance", ["play [some] music and dance", "(lets|time to) dance", "music time"], () => op("musicdance")),
  E("rate this song", "rate this song 5 stars", ["rate (this|the) (song|track) [{stars} stars]", "(i|we) (like|love) this (song|track)", "(i|we) (hate|dont like) this (song|track)"], (s) => op("rate", s.stars ?? "")),
  E("songs you rated", "what songs do i like", ["what songs do i (like|love)", "(my|list my) (liked|favorite) songs"], () => op("songs")),
  // ---- info ----
  E("calendar today", "whats on my calendar", ["(whats|what is) on my (calendar|schedule|agenda) [today]", "(my|show my) (calendar|schedule|agenda) [today]", "what do i have today"], () => op("calendar")),
  E("weather", "whats the weather", ["(whats|what is|hows|how is) the weather [like] [today|outside]", "weather [today|forecast]", "is it (raining|cold|hot) [outside]"], () => op("weather")),
  E("news headlines", "whats in the news", ["(whats|what is) in the news", "[the] news headlines", "(tell me|read me) the news", "any news"], whenOn(() => op("news"))),
  E("look it up", "find out about axolotls", ["find out about {q}", "(what do|check) the wikis [say] about {q}", "look {q} up"], (s) => op("lookup", s.q)),
  // ---- routines ----
  E("good morning", "good morning", ["(good morning|morning|rise and shine everyone)"], whenOn(() => op("morning"))),
  E("good night", "good night", ["(good night|goodnight|night night|time for bed)"], whenOn(() => op("night"))),
  E("I'm back", "im back", ["(im|i am) back", "(im|i am) home", "back again"], whenOn(() => op("back"))),
  E("I'm leaving", "im leaving", ["(im|i am) (leaving|heading out|going out|off|stepping out)", "see you later", "be right back", "brb"], whenOn(() => op("leaving"))),
  // ---- capture ----
  E("note this", "note this", ["(note|save) (this|that) [as a note]", "take a note of (this|that)", "make (this|that) a note"], () => op("notethis")),
  E("summarize this page", "summarize this page", ["summarize (this|the) (page|screen|window|article)", "give me the (gist|summary) of (this|the) page", "tldr this page"], () => op("summarize")),
  E("copy that", "copy that", ["copy (that|what you said|your answer)"], whenOn(() => st("copy_last_answer"))),
];

/** Rung 2 of the meaning ladder for the companion: everyday wordings → a phrase above. */
export const COMPANION_SYNONYMS: [RegExp, string][] = [
  [/^(?:i need|i could use|cheer me up with) a (?:laugh|joke)$/, "tell me a joke"],
  [/^(?:say|tell me) something funny$/, "tell me a joke"],
  [/^(?:tell me|say) something (?:interesting|cool|neat)$/, "tell me a fun fact"],
  [/^(?:you (?:ok|okay|alright|good))$|^how (?:are|r) (?:u|ya)$/, "how are you feeling"],
  [/^(?:i(?:m| am) going to|i(?:ll| will)) bed$|^(?:i(?:m| am)) off to bed$/, "good night"],
  [/^(?:hello again|i(?:m| am) here again|guess who is back)$/, "im back"],
  [/^(?:shh+|zip it|pipe down)(?: for (?:an|1) hour)$/, "be quiet for an hour"],
  [/^(?:i want to|lets|help me) (?:concentrate|focus|get work done)$/, "focus mode"],
  [/^(?:party time|turn up|lets get this party started)$/, "party mode"],
  [/^(?:sleepy time|its late|dim yourself)$/, "night mode"],
  [/^(?:wanna|want to|do you want to) play(?: a game)?$/, "play a game"],
  [/^(?:what can you remember|what do you know)$/, "what do you remember about me"],
  [/^(?:lets talk|talk with me|i want to talk)$/, "lets chat"],
];

/** "Bot, remind me…" → "remind me…" for the rules that see the bare words. */
export function withoutName(n: string, extra = ""): string {
  const names = ["crt bot", "crt", "robot", "bot", "companion", "buddy", ...(extra ? [extra] : [])].sort((a, b) => b.length - a.length);
  let t = n.replace(/^hey /, "");
  for (const w of names) if (t.startsWith(`${w} `)) return t.slice(w.length + 1);
  return t;
}

/** Rules that run first: answers while a game, the tour or an offer waits; the companion's own name; "bye". */
export function firstRules(match: (said: string) => Step | null): ((n: string, s: string) => Step | null)[] {
  return [
    (n) => {
      if (!live.name) return null;
      const rest = withoutName(n, live.name);
      return rest !== n && rest !== n.replace(/^hey /, "") ? match(rest) : null;
    },
    (raw) => {
      const n = withoutName(raw, live.name);
      if (live.offerUntil > Date.now()) {
        if (/^(yes|yeah|yep|sure|ok|okay|show me|go ahead|please|yes please|lets go|do it)$/.test(n)) return op("offeryes");
        if (/^(no|nope|not|not now|later|maybe later|no thanks|skip it|another time)$/.test(n)) return op("offerno");
      }
      if (live.tour) {
        if (/^(next|next one|go on|continue|keep going|ok next|okay next|and then)$/.test(n)) return op("tour", "next");
        if (/^(back|go back|previous|last one|the last one)$/.test(n)) return op("tour", "back");
        if (/^(skip|skip it|skip this|skip that one)$/.test(n)) return op("tour", "skip");
        if (/^(later|stop|stop the tour|enough|thats enough|not|not now|end the tour|quit)$/.test(n)) return op("tour", "later");
        if (/^(tell me more|more|more about (it|that)|explain|what does that mean|say more)$/.test(n)) return op("tour", "more");
        if (/^(repeat|again|say that again|what)$/.test(n)) return op("tour", "repeat");
      }
      const g = live.game;
      if (g) {
        if (/^(stop|stop playing|i quit|quit|enough|thats enough|game over|end the game|no more)$/.test(n)) return op("gameend");
        if (g.kind === "rps") {
          const m = n.match(/^(?:i (?:pick|choose|go with) )?(rock|paper|scissors?)$/);
          if (m) return op("rps", m[1].replace(/s$/, "").replace(/^scissor$/, "scissors"));
        }
        if (g.kind === "guess") {
          if (/^(i give up|tell me|what is it|you win)$/.test(n)) return op("guess", "giveup");
          const m = n.match(/^(?:is it |i guess |my guess is |how about |maybe )?(\d{1,3})$/);
          if (m) return op("guess", m[1]);
        }
      }
      if (live.chat && /^(bye|goodbye|bye bye|thats all|that is all|see you|see ya|talk later|stop chatting|end chat)$/.test(n)) return op("chatend");
      if (live.lastMemory && Date.now() - live.lastMemory.at < 120000 && /^(forget that|forget it|never mind forget that)$/.test(n)) return op("forgetmem");
      // "Let's chat" and "let's party" reach here as "chat" and "party" ("let's" is a filler word).
      if (live.on && n === "chat") return op("chat");
      if (live.on && n === "party") return op("mode", "party");
      const b = n.match(/^(?:switch|change|set|use) (?:your|the) (?:brain|mind)(?: to)?(?: (?:a|the))? (\w+)(?: 1| one| brain| model)?$/);
      if (b) return brainPick(b[1]);
      if (live.on && /^(?:whats|what is|tell me whats|show me whats) new(?: in omnex)?$/.test(n)) return op("whatsnew");
      const v = live.on ? n.match(/^what (?:was|is|s) new in (?:omnex |version )?(\d+) (\d+)(?: (\d+))?$/) : null;
      if (v) return op("whatsnew", [v[1], v[2], v[3] ?? "0"].join("."));
      return null;
    },
  ];
}

/** "When I say party time, dance": a custom command for anything Omnex knows (the built-in teach rule takes most verbs). */
export function teachRule(match: (said: string) => Step | null) {
  return (_n: string, s: string): Step | null => {
    const m = s.replace(/[.!?]+$/, "").match(/^when i say (.+)$/i);
    if (!m) return null;
    const clean = (t: string) => t.replace(/^["“']|["”']$/g, "").trim();
    const comma = m[1].match(/^(.+?)[,:]\s*(?:then |please |you should |do |go and )?(.+)$/);
    const tries: [string, string][] = comma ? [[comma[1], comma[2]]] : [];
    const w = m[1].split(/\s+/);
    for (let k = 1; k < w.length; k++) tries.push([w.slice(0, k).join(" "), w.slice(k).join(" ").replace(/^(?:then|do|please) /, "")]);
    for (const [phrase, what] of tries) if (clean(phrase) && match(what)) return st("macro_create", { phrase: clean(phrase).toLowerCase(), commands: what.trim() });
    return null;
  };
}
