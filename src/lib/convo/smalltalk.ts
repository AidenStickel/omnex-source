// Smarter conversation (owner's answer 1, 2026-12-27): the everyday phrases that are not commands ("thank you",
// "you're the best", "how are you", "good night"…). Matched with plain rules, zero model calls, so the reply can
// start at once. Names ("Argus", "buddy", "bot"…) and fillers ("oh", "well") are ignored. A phrase that only
// starts with small talk ("thanks, open Spotify") hands the rest on, so commands are never swallowed.
// Pure: tests in tests/ui/convoSmallTalk.test.mjs.
import { normalize } from "../voice/text.ts";

export type Intent =
  | "thanks" | "praise" | "love" | "hello" | "morning" | "afternoon" | "evening" | "goodnight" | "bye"
  | "howAreYou" | "whatsUp" | "whoAreYou" | "sorry" | "ack" | "laugh" | "noWorries" | "insult" | "present"
  | "tired" | "stressed" | "sad" | "happy" | "bored" | "more";

/** Words that only name who is spoken to: dropped before matching. */
const NAME = "(?:argus|omnex|buddy|bud|bot|crt bot|crt|robot|mate|man|dude|pal|sir|friend|my friend|bro|companion|old chap|old friend|jarvis|pip)";
const FILL_START = new RegExp(`^(?:(?:oh|well|so|um+|uh+|ah|hey|okay so|ok so|alright so)\\s+)+`);
const NAME_START = new RegExp(`^(?:(?:hey|ok|okay|oh)\\s+)?${NAME}\\s+`);
const NAME_END = new RegExp(`\\s+${NAME}$`);
const TAIL = /\s+(?:again|very much|so much|a lot|a bunch|a million|a ton|man|then|too|as well)$/;

const P = (s: string) => new RegExp(`^(?:${s})$`);
const OK_WORDS = "ok|okay|great|perfect|awesome|cool|nice|good|brilliant|lovely|excellent|alright|all right|wonderful|fantastic|amazing|sweet|oh";

/** Order matters: the first rule that matches the whole phrase wins. */
const RULES: [Intent, RegExp][] = [
  ["thanks", P(`(?:(?:${OK_WORDS}|yes|yeah|wow)\\s+)?(?:thanks|thank you|thank u|thankyou|thanx|thx|ty|cheers|ta|many thanks|much appreciated|appreciate it|i appreciate (?:it|that|you|the help|your help)|thank you kindly|that helps|that helped|thats (?:very |really )?helpful|very helpful)(?:\\s+(?:for (?:that|this|the help|your help|everything|doing that|that one)|you|a lot|so much|very much|a bunch|a million|kindly|loads|heaps))*`)],
  ["love", P(`(?:i love you|love you|love ya|i missed you|missed you|youre my favou?rite(?: assistant| robot| ai)?)`)],
  ["insult", P(`(?:(?:youre|you are|ur) (?:so |really |such an? )?(?:stupid|dumb|useless|an idiot|idiot|terrible|annoying|bad at this|the worst|hopeless|rubbish|garbage)|i hate you|you suck|bad bot|stupid bot|dumb bot|thats (?:not helpful|useless|stupid|dumb))`)],
  ["praise", P(`(?:(?:youre|you are|ur) (?:so |really |truly |the |simply )?(?:best|the best|awesome|amazing|great|brilliant|a genius|genius|smart|clever|the man|a legend|legend|incredible|helpful|so helpful|the greatest|a star|a lifesaver|cool|funny|fantastic|wonderful|perfect)|good (?:job|work|boy|bot|robot|stuff)|nice (?:job|work|one)|well done|great (?:job|work|stuff)|you rock|bravo|kudos|(?:that was|thats|that is) (?:great|awesome|amazing|perfect|brilliant|impressive|excellent|fantastic|spot on|exactly right)|youre doing (?:great|well|good)|you did (?:great|well|good)|top notch|spot on|legend|genius)`)],
  ["goodnight", P(`(?:good ?night|night night|nighty night|sleep well|sweet dreams|nite)`)],
  ["bye", P(`(?:bye|goodbye|good bye|bye bye|bye for now|see you|see ya|see you later|see you soon|later|catch you later|talk to you later|talk later|ttyl|farewell|im off|im leaving|gotta go|got to go|i have to go|im heading out|im out|cya)`)],
  ["morning", P(`(?:good )?morning`)],
  ["afternoon", P(`good afternoon|afternoon`)],
  ["evening", P(`good evening|evening`)],
  ["howAreYou", P(`(?:how are (?:you|u|ya)|how r u|how are you doing|how are you today|how are you feeling|how do you feel|hows it going|how is it going|how are things|hows everything|how is everything|how have you been|how do you do|(?:are )?you (?:ok|okay|alright|all right|good|well)|how are you holding up|hows your day(?: going)?|how is your day(?: going)?|how was your day|hows life|how are you keeping|you doing (?:ok|okay|alright|good))(?: today| tonight| this morning)?`)],
  ["whatsUp", P(`(?:whats up|what is up|sup|wassup|whats new|whats happening|whats going on|anything new|whats the news)`)],
  ["whoAreYou", P(`(?:who are you|what are you|whats your name|what is your name|tell me about yourself|introduce yourself|who am i talking to|what do you do)`)],
  ["hello", P(`(?:hello|hi|hey|hiya|howdy|yo|greetings|hey there|hi there|hello there|hello again|hi again|hey again|good day|ahoy)`)],
  ["sorry", P(`(?:sorry|im sorry|i am sorry|so sorry|my bad|my apologies|apologies|oops|whoops|i apologi[sz]e|sorry about that|my mistake|pardon me|excuse me)`)],
  ["present", P(`(?:are you there|you there|are you listening|can you hear me|are you awake|you awake|still there|are you still there|anyone there|hello are you there)`)],
  ["laugh", P(`(?:lol|lmao|rofl|ha(?:ha)+|ha ha(?: ha)*|he(?:he)+|thats (?:so |really )?funny|very funny|so funny|funny|good one|hilarious|youre funny)`)],
  ["noWorries", P(`(?:no worries|no problem|its fine|its okay|its ok|thats okay|thats fine|all good|doesnt matter|it doesnt matter|forget it|forget about it|nothing|nothing really|not much|youre welcome|you are welcome|np|no big deal|dont worry about it)`)],
  ["tired", P(`(?:im|i am|i feel|feeling|im feeling|i feel so|im so|im really|i am so) (?:tired|exhausted|sleepy|worn out|knackered|drained|wiped out|beat)|(?:what a|its been a|such a) long day|long day`)],
  ["stressed", P(`(?:im|i am|i feel|feeling|im feeling|im so|im really|i am so) (?:stressed|stressed out|overwhelmed|anxious|frustrated|annoyed|angry|mad|fed up)|(?:ugh+|argh+|this is (?:so )?(?:frustrating|annoying|stressful))|(?:what a|its been a|such a) (?:rough|bad|terrible|hard) day|(?:rough|bad|terrible) day`)],
  ["sad", P(`(?:im|i am|i feel|feeling|im feeling|im so|im really) (?:sad|down|upset|lonely|depressed|blue|miserable|low)`)],
  ["happy", P(`(?:im|i am|i feel|feeling|im feeling|im so|im really) (?:happy|great|excited|good|awesome|fantastic|amazing|pumped|stoked)|(?:what a|its been a|such a) (?:great|good|wonderful|fantastic) day|great day|good day today`)],
  ["bored", P(`(?:im|i am|i feel|im so|im really) bored|(?:this is )?(?:so )?boring|i have nothing to do|nothing to do`)],
  ["more", P(`(?:tell me more|go on|continue|keep going|more|more please|more details|more detail|elaborate|explain more|explain that|explain further|and then|what else|say more|give me more|tell me more about (?:it|that)|go into detail|in more detail|whats more)`)],
  ["ack", P(`(?:ok|okay|k|kk|alright|all right|got it|gotcha|i see|makes sense|understood|fair enough|sure|right|cool|nice|neat|sweet|awesome|great|perfect|good|excellent|wow|interesting|oh|ah|oh nice|oh cool|ok cool|okay cool|cool cool|sounds good|very good|good to know|noted|fine|yep|yup|yeah|yes|i know|true|exactly|indeed|nice one|lovely|brilliant|amazing|wonderful|fantastic|oh wow|oh really|really|is that so|huh|hmm+)`)],
];

const REST_NAME = new RegExp(`^${NAME}\\b[\\s,.;:!-]*`, "i");

/** Small talk that can be the start of a longer sentence ("thanks, open Spotify"). */
const LEADS: Intent[] = ["thanks", "hello", "ack", "sorry", "praise", "noWorries", "morning", "afternoon", "evening"];

/** The phrase without names, fillers and soft endings: "oh thanks Argus!" → "thanks". */
export function cleanSmall(text: string): string {
  let n = normalize(text);
  let prev = "";
  while (n !== prev) {
    prev = n;
    n = n.replace(FILL_START, "").replace(NAME_START, "").replace(NAME_END, "").replace(TAIL, "").trim();
  }
  return n;
}

const whole = (n: string): Intent | null => RULES.find(([, re]) => re.test(n))?.[0] ?? null;
const ONLY_NAME = new RegExp(`^((?:hey|hi|hello|yo|ok|okay|oh)\\s+)*${NAME}$`);

/** The small-talk meaning of the whole phrase, or null. */
export function smallTalkOf(text: string): Intent | null {
  const n = normalize(text);
  if (!n || n.split(" ").length > 14) return null;
  // Just the name: "hey Argus" is a hello, "Argus?" asks whether it's there.
  const only = ONLY_NAME.exec(n);
  if (only) return only[1] ? "hello" : "present";
  return whole(n) ?? whole(cleanSmall(text));
}

export interface Lead {
  intent: Intent;
  /** The rest of the sentence in the owner's words ("open Spotify"). */
  rest: string;
}

/** "Thanks, open Spotify" → { thanks, "open Spotify" }: small talk at the start and something more after it. */
export function smallTalkLead(text: string): Lead | null {
  const toks = text.trim().split(/\s+/).filter(Boolean);
  if (toks.length < 2) return null;
  // Longest small-talk opening first (up to six words), never the whole sentence.
  for (let k = Math.min(6, toks.length - 1); k >= 1; k--) {
    const head = toks.slice(0, k).join(" ");
    const intent = smallTalkOf(head);
    if (!intent || !LEADS.includes(intent)) continue;
    const rest = toks.slice(k).join(" ").replace(/^[\s,.;:!-]+/, "").replace(REST_NAME, "").trim();
    if (!normalize(rest) || !normalize(cleanSmall(rest))) continue;
    return { intent, rest };
  }
  return null;
}

/** Mood words → the mood they show (answer 10). */
export const MOOD_INTENTS: Partial<Record<Intent, "tired" | "stressed" | "sad" | "happy" | "bored">> = { tired: "tired", stressed: "stressed", sad: "sad", happy: "happy", bored: "bored" };

/** Phrases that end the reply's need to say anything back beyond a word ("ok", "cool"). */
export const isQuietIntent = (i: Intent) => i === "ack" || i === "noWorries";
