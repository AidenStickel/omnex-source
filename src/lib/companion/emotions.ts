// CRT Bot's emotions (owner, 2026-12-26: "I want more animations for the companion as well as unique emotion looks
// and animations such as sad, angry, annoyed, bored, etc."; spec docs/superpowers/specs/2026-12-26-companion-voice-
// commands.md, "Emotions and more animations"). 29 moods in four groups. Each has a unique screen face, a screen
// tint and effects, a posture, antenna and side-light behaviour, and four animations: an idle loop, a reaction
// (the one-shot `emo_<id>`), a walk style and a talk style (drawn in chars/crtEmo.ts and chars/emo*.ts).
// Pure, no imports: state.ts, the tune registry and the voice phrases all read it.

export const EMOTIONS = [
  "sad", "angry", "annoyed", "bored", "tired", "scared", "embarrassed", "jealous", "lonely",
  "joyful", "proud", "excited", "loving", "relieved", "silly", "confident", "grateful",
  "curious", "confused", "focused", "suspicious", "determined", "nervous",
  "sarcastic", "smug", "shy", "nostalgic", "sleepygrumpy", "hyper",
] as const;
export type EmotionId = (typeof EMOTIONS)[number];
/** The reaction one-shot of an emotion ("emo_sad"). */
export type EmoReactId = `emo_${EmotionId}`;
export const emoReact = (e: EmotionId): EmoReactId => `emo_${e}`;
export const EMO_REACTS: EmoReactId[] = EMOTIONS.map(emoReact);
export const isEmotion = (s: string): s is EmotionId => (EMOTIONS as readonly string[]).includes(s);

export type EmoGroup = "negative" | "positive" | "thinking" | "mixed";
export const EMO_GROUPS: Record<EmoGroup, readonly EmotionId[]> = {
  negative: EMOTIONS.slice(0, 9),
  positive: EMOTIONS.slice(9, 17),
  thinking: EMOTIONS.slice(17, 23),
  mixed: EMOTIONS.slice(23),
};
export const groupOf = (e: EmotionId): EmoGroup => (Object.keys(EMO_GROUPS) as EmoGroup[]).find((g) => EMO_GROUPS[g].includes(e)) ?? "mixed";

/** Plain-words name ("sleepy-grumpy"). */
export const emoLabel = (e: EmotionId) => (e === "sleepygrumpy" ? "sleepy-grumpy" : e);

/** Reaction lengths (ms, 1.5–4 s like the other extra animations). */
export const EMO_REACT_MS: Record<EmotionId, number> = {
  sad: 3200, angry: 2600, annoyed: 2400, bored: 3400, tired: 3200, scared: 2200, embarrassed: 2600, jealous: 2600, lonely: 3400,
  joyful: 2400, proud: 2600, excited: 2200, loving: 2800, relieved: 2600, silly: 2600, confident: 2400, grateful: 2600,
  curious: 2600, confused: 2800, focused: 3000, suspicious: 2800, determined: 2400, nervous: 2400,
  sarcastic: 2600, smug: 2400, shy: 2600, nostalgic: 3600, sleepygrumpy: 3200, hyper: 2200,
};

/** What a character that doesn't draw the reaction shows instead (a core state every character has). */
export const EMO_FALLBACK: Record<EmotionId, "sorry" | "annoyed" | "yawn" | "worried" | "happy" | "excited" | "pet" | "rare2" | "waving" | "surprised" | "dizzy" | "thinking" | "watch" | "rare1"> = {
  sad: "sorry", angry: "annoyed", annoyed: "annoyed", bored: "yawn", tired: "yawn", scared: "worried", embarrassed: "sorry", jealous: "annoyed", lonely: "sorry",
  joyful: "happy", proud: "happy", excited: "excited", loving: "pet", relieved: "happy", silly: "rare2", confident: "waving", grateful: "pet",
  curious: "surprised", confused: "dizzy", focused: "thinking", suspicious: "watch", determined: "excited", nervous: "worried",
  sarcastic: "annoyed", smug: "happy", shy: "sorry", nostalgic: "rare1", sleepygrumpy: "yawn", hyper: "excited",
};

/** Walk speed in this mood (× his normal speed): he shuffles when sad, stomps when angry, zooms when hyper. */
export const EMO_SPEED: Record<EmotionId, number> = {
  sad: 0.6, angry: 1.25, annoyed: 1.1, bored: 0.7, tired: 0.5, scared: 1.4, embarrassed: 0.8, jealous: 1, lonely: 0.6,
  joyful: 1.2, proud: 0.9, excited: 1.4, loving: 0.9, relieved: 1, silly: 1.1, confident: 1, grateful: 0.9,
  curious: 1, confused: 0.7, focused: 1.1, suspicious: 0.7, determined: 1.3, nervous: 1.2,
  sarcastic: 0.9, smug: 0.85, shy: 0.7, nostalgic: 0.7, sleepygrumpy: 0.55, hyper: 1.6,
};

/** Words for each emotion in commands ("be sad", "act mad", "show me grumpy"). Longest phrases are tried first. */
const WORDS: Record<EmotionId, string[]> = {
  sad: ["sad", "unhappy", "blue", "upset", "gloomy", "crying"],
  angry: ["angry", "mad", "furious", "raging", "livid"],
  annoyed: ["annoyed", "irritated", "fed up", "bothered"],
  bored: ["bored", "boring", "uninterested"],
  tired: ["tired", "exhausted", "sleepy", "worn out", "drained"],
  scared: ["scared", "afraid", "frightened", "terrified", "spooked"],
  embarrassed: ["embarrassed", "blushing", "flustered"],
  jealous: ["jealous", "envious"],
  lonely: ["lonely", "alone", "lonesome"],
  joyful: ["joyful", "happy", "glad", "cheerful", "joyous", "delighted"],
  proud: ["proud"],
  excited: ["excited", "thrilled", "pumped", "stoked"],
  loving: ["loving", "in love", "lovey", "affectionate", "love"],
  relieved: ["relieved", "relaxed", "relief"],
  silly: ["silly", "goofy", "funny", "crazy", "derpy"],
  confident: ["confident", "cool", "boss", "sure of yourself"],
  grateful: ["grateful", "thankful"],
  curious: ["curious", "interested", "nosy"],
  confused: ["confused", "puzzled", "lost", "baffled"],
  focused: ["focused", "concentrating", "serious", "in the zone"],
  suspicious: ["suspicious", "sus", "skeptical", "sneaky"],
  determined: ["determined", "motivated", "fired up", "unstoppable"],
  nervous: ["nervous", "anxious", "worried", "jittery"],
  sarcastic: ["sarcastic", "sassy", "snarky"],
  smug: ["smug", "cocky", "full of yourself"],
  shy: ["shy", "bashful", "timid"],
  nostalgic: ["nostalgic", "sentimental", "wistful"],
  sleepygrumpy: ["sleepy grumpy", "sleepy-grumpy", "grumpy", "cranky", "grouchy"],
  hyper: ["hyper", "hyperactive", "wired", "energetic", "bouncy"],
};
const WORD_LIST: [string, EmotionId][] = (Object.entries(WORDS) as [EmotionId, string[]][])
  .flatMap(([e, ws]) => ws.map((w): [string, EmotionId] => [w, e]))
  .sort((a, b) => b[0].length - a[0].length);

/** The emotion named in what was said ("really sad" → sad, "grumpy" → sleepy-grumpy), or null. */
export function emotionFrom(text: string): EmotionId | null {
  const t = ` ${text.toLowerCase().replace(/[^a-z\- ]/g, " ").replace(/\s+/g, " ").trim()} `;
  for (const [w, e] of WORD_LIST) if (t.includes(` ${w} `)) return e;
  return null;
}

/** Only when the words are exactly one of the emotion words ("grumpy", "in love"), for commands: "show me something
 *  cool" must not count as "confident". */
export function emotionWord(text: string): EmotionId | null {
  const t = text.toLowerCase().replace(/[^a-z\- ]/g, " ").replace(/\s+/g, " ").trim();
  return WORD_LIST.find(([w]) => w === t)?.[1] ?? null;
}
