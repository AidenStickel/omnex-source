// "Say it like this" (Argus voice 2.4, zero tokens): "pronounce Nguyen like win", "say Omnex as …", "you say it
// wrong, it's …" right after a reply, "forget how to say …", "how do you say …". Saved into the pronunciation list
// the voice server already reads (Settings → Voice control). Installed lazily, like autonomyCommands.ts.
// Tests: tests/ui/speakableLearn.test.mjs.
import { addActions, type Step } from "./commands.ts";
import { checkEntry, fromEntries, refreshWords, setKnownWords, toEntries } from "./pronunciations.ts";
import { lastRead } from "./speakable.ts";
import { similarity } from "./text.ts";

const LEAD = /^(?:(?:hey|ok|okay) )?(?:(?:argus|omnex|computer|jarvis)[,:]? )?(?:(?:no|actually)[,:]? )?(?:please |can you |could you )?/i;
const WRONG = "(?:you(?:'re| are)? (?:say|said|saying|pronounce|pronounced|pronouncing) (?:it|that) (?:wrong|wrongly|incorrectly)|that(?:'s| is) not how you (?:say|pronounce) (?:it|that)|you (?:mispronounce|mispronounced) (?:it|that))";
const IT = "(?:it(?:'s| is)(?: (?:said|pronounced))?|say(?: it)?(?: like| as)?|it should (?:be|sound like))";
const LANGUAGE = / in (?:english|french|spanish|german|italian|portuguese|japanese|chinese|mandarin|korean|russian|arabic|hindi|dutch|polish|swedish|greek|turkish|latin|sign language)\b/i;

type Rule = [RegExp, (m: RegExpExecArray) => Record<string, string> | null];
const RULES: Rule[] = [
  [/^(?:forget|remove|delete) (?:how (?:to|you) (?:say|pronounce)|the pronunciation (?:of|for)) (.*)$/i, (m) => ({ op: "forget", word: m[1] })],
  [/^how do you (say|pronounce) (.*)$/i, (m) => {
    const word = m[2];
    // "how do you say hello in French" is a question for the AI, not about Argus's voice.
    if (LANGUAGE.test(word) || /^(?:it|that|this)$/i.test(word) || (m[1].toLowerCase() === "say" && word.split(" ").length > 3)) return null;
    return { op: "how", word };
  }],
  [new RegExp(`^${WRONG}[,.;:]* ?(?:${IT} ?(.*))?$`, "i"), (m) => ({ op: "fix", say: m[1] ?? "" })],
  [new RegExp(`^you(?:'re| are)? (?:say|said|saying|pronounce|pronounced|pronouncing) (.+?) (?:wrong|wrongly|incorrectly)[,.;:]* ?(?:${IT} ?(.*))?$`, "i"), (m) => ({ op: "learn", word: m[1], say: m[2] ?? "" })],
  [/^(?:it(?:'s| is) (?:said|pronounced)|(?:say|pronounce) (?:it|that) (?:like|as))(?! (?:a|an|the|you|this|that|i|if)\b) (.*)$/i, (m) => ({ op: "fix", say: m[1] })],
  [/^pronounce (?!it\b|that\b|this\b)(.+?) (?:like|as) (.*)$/i, (m) => ({ op: "learn", word: m[1], say: m[2] })],
  [/^pronounce (?!it\b|that\b|this\b)(.+?) (?:like|as)$/i, (m) => ({ op: "learn", word: m[1], say: "" })],
  [/^say (?!it\b|that\b|this\b|something\b)((?:\S+ ){0,3}?\S+) as (?!soon\b|well\b|loud|quiet|if\b|much\b|many\b|a\b|an\b|the\b)(.*)$/i, (m) => ({ op: "learn", word: m[1], say: m[2] })],
  [/^(?!it\b|that\b|this\b|what\b|how\b)((?:\S+ ){0,3}?\S+) is (?:pronounced|said) (?!wrong|right)(.*)$/i, (m) => ({ op: "learn", word: m[1], say: m[2] })],
];

const bare = (s: string) => s.trim().replace(/^["'“‘]+|["'”’.!?,;:]+$/g, "").trim();

/** The step for a "say it like this" phrase, or null. */
export function pronounceStep(text: string): Step | null {
  const said = text.trim().replace(/[’]/g, "'").replace(LEAD, "").replace(/(?:,? please)?[.!?]*$/i, "");
  for (const [re, make] of RULES) {
    const m = re.exec(said);
    if (!m) continue;
    const args = make(m);
    if (!args) return null;
    for (const k of ["word", "say"]) if (k in args) args[k] = bare(args[k]);
    return { action: "pronounce", args };
  }
  return null;
}

// Changing how these sound could make a question or a warning mean something else.
const GUARDED = new Set("yes no not never stop cancel delete remove send confirm approve deny allow buy pay on off shut restart the a an and or i is it you to of".split(" "));

/** Why this can't be learned (said politely), or null. */
export function refusal(word: string, say: string): string | null {
  const w = word.trim();
  const s = say.trim();
  if (!w) return "Forgive me, I didn't catch which word.";
  if (!s) return `Forgive me, I didn't catch how to say ${w}. Say, pronounce ${w} like, and then the sound.`;
  if (w.length < 2 || w.split(/\s+/).length > 4 || s.split(/\s+/).length > 8 || checkEntry(w, s)) return "I'd rather not: keep it to a short word or name.";
  if (!/^[\p{L}][\p{L} '.-]*$/u.test(s)) return "I'd rather not: spell the sound with ordinary letters only.";
  if ([w, s].some((x) => x.toLowerCase().split(/\s+/).some((p) => GUARDED.has(p)))) return "I'd rather not change that one; it could change what I seem to mean.";
  return null;
}

const PLAIN = new Set("the this that these those there here your you yes sir madam done okay good morning afternoon evening night it its is i i'm i'll i've and but or so now then what when where who how why can will would may one all right very well of course certainly sorry please thank thanks today tomorrow".split(" "));

/** Which word of the last reply was meant: the one unusual word, or the one that sounds clearly closest. */
export function guessWord(reply: string, say: string): { word: string | null; choices: string[] } {
  const found = reply.match(/[\p{L}][\p{L}'’-]*[\p{L}]/gu) ?? [];
  const words = [...new Set(found.map((w) => w.replace(/['’]s$/, "")))].filter((w) => !PLAIN.has(w.toLowerCase()));
  const names = words.filter((w) => /^\p{Lu}/u.test(w));
  if (names.length === 1) return { word: names[0], choices: names };
  const sound = (s: string) => s.toLowerCase().replace(/ph/g, "f").replace(/[^a-z]/g, "").replace(/(.)\1+/g, "$1");
  const scored = words.map((w) => ({ w, s: similarity(sound(w), sound(say)) })).sort((a, b) => b.s - a.s);
  if (scored[0] && scored[0].s >= 0.6 && scored[0].s - (scored[1]?.s ?? 0) >= 0.15) return { word: scored[0].w, choices: [] };
  return { word: null, choices: (names.length ? names : scored.map((x) => x.w)).slice(0, 3) };
}

export interface PronIo {
  get: () => Promise<{ words: Record<string, string> }>;
  save: (words: Record<string, string>) => Promise<{ words: Record<string, string> }>;
}

/** A reply is "right after" for this long. */
const RECENT_MS = 3 * 60_000;

/** Does the step and returns what Argus says. */
export async function runPronounce(args: Record<string, unknown>, io: PronIo, last = lastRead, now = Date.now()): Promise<string> {
  const op = String(args.op);
  const say = String(args.say ?? "").trim();
  let word = String(args.word ?? "").trim();
  if (op === "fix") {
    if (!say) return "My apologies. How should it sound? Say, pronounce, the word, like, and then the sound.";
    const guess = now - last.at < RECENT_MS ? guessWord(last.text, say) : { word: null, choices: [] as string[] };
    if (!guess.word) return `Which word, if I may? ${guess.choices.length ? `${guess.choices.join(", or ")}? ` : ""}Say, pronounce, the word, like ${say}.`;
    word = guess.word;
  }
  try {
    const { words } = await io.get();
    setKnownWords(words);
    const key = Object.keys(words).find((k) => k.toLowerCase() === word.toLowerCase());
    if (op === "how") {
      if (!word) return "Which word would you like to hear?";
      return key ? `I say ${key} like “${words[key]}”.` : `I say it like this: ${word}.`;
    }
    const rows = toEntries(words).filter((r) => r.word.toLowerCase() !== word.toLowerCase());
    if (op === "forget") {
      if (!key) return word ? `I had no special way of saying ${word}.` : "Which word shall I forget?";
    } else {
      const no = refusal(word, say);
      if (no) return no;
      rows.push({ word, say });
    }
    const next = fromEntries(rows);
    if (next.errors.length) return "I'm afraid the pronunciation list is full.";
    setKnownWords((await io.save(next.words)).words);
    return op === "forget" ? `Forgotten. I'll say ${word} as it's written.` : `Very good. I'll say ${word} like “${say}”.`;
  } catch {
    return "I'm afraid I couldn't reach the pronunciation list. Is the voice lab folder there?";
  }
}

export function describePronounce(s: Step): string | null {
  if (s.action !== "pronounce") return null;
  const { op, word, say } = s.args;
  if (op === "how") return `Say how ${word} sounds`;
  if (op === "forget") return `Forget how to say ${word}`;
  return op === "fix" ? `Say it like ${say}` : `Say ${word} like ${say}`;
}

let installed = false;
export function installPronounceCommands() {
  if (installed) return;
  installed = true;
  addActions(
    [{ id: "pronounce", describe: "Learn, forget or say how a word is pronounced.", params: [{ name: "op", type: "text", required: true, describe: "learn|fix|forget|how" }, { name: "word", type: "text", required: false, describe: "the word" }, { name: "say", type: "text", required: false, describe: "how it sounds" }], risk: "safe", examples: ["pronounce Nguyen like win", "forget how to say Nguyen", "how do you say Nguyen"], group: "Omnex pages and chat" }],
    [(n, s) => pronounceStep(s || n)],
    describePronounce,
    true,
  );
  if (typeof window === "undefined") return;
  refreshWords();
  void import("./registry.ts")
    .then(({ EXTRA }) => {
      EXTRA.pronounce = async (a) => {
        const { invoke } = await import("@tauri-apps/api/core");
        return { say: await runPronounce(a, { get: () => invoke("voice_pronunciations_get"), save: (words) => invoke("voice_pronunciations_save", { words }) }) };
      };
    })
    .catch(() => {});
}
