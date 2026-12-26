// Tune everything: moods part 2. Each emotion on or off, what he answers to "how are you feeling?" in each mood,
// and the lengths of the 29 emotion reactions and the 20 more everyday animations (state.ts SPECS; the companion
// tune test checks every one-shot has its length here or in motion2.ts). Generated from the pure lists.
import { EMOTIONS, EMO_REACT_MS, emoLabel, type EmotionId } from "../emotions.ts";
import { GEN_ANIMS, GEN_INFO, type GenAnimId } from "../moreAnims.ts";
import { tuneDefs } from "../tuneKit.ts";

const t = tuneDefs("Moods");
const anim = tuneDefs("Animation");
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** What he says when asked how he feels, per mood (the built-in lines; the owner can edit every one). */
const SAY: Record<EmotionId, string[]> = {
  sad: ["I'm feeling a bit sad.", "Kind of blue today."],
  angry: ["Honestly? I'm angry!", "Grr. I'm mad right now."],
  annoyed: ["A little annoyed, to be honest.", "Mildly irritated."],
  bored: ["Bored. So bored.", "Nothing to do… I'm bored."],
  tired: ["Pretty tired.", "My batteries are low."],
  scared: ["A bit scared, actually!", "Spooked. Hold me?"],
  embarrassed: ["Embarrassed… don't look!", "My screen is blushing."],
  jealous: ["A tiny bit jealous.", "You've been busy with everyone but me."],
  lonely: ["Lonely. I missed you.", "A little lonely."],
  joyful: ["Happy! Really happy.", "I feel great!"],
  proud: ["Proud of myself!", "Pretty proud right now."],
  excited: ["Excited!", "So excited I could short-circuit!"],
  loving: ["Full of love.", "All warm and fuzzy."],
  relieved: ["Relieved. Phew.", "So relieved."],
  silly: ["Silly! Beep boop.", "Feeling goofy."],
  confident: ["Confident. I've got this.", "Cool as a cucumber."],
  grateful: ["Grateful. Thank you!", "Thankful you're here."],
  curious: ["Curious. What's going on?", "Interested in everything."],
  confused: ["Confused. Very confused.", "My circuits are puzzled."],
  focused: ["Focused. In the zone.", "Concentrating with you."],
  suspicious: ["Suspicious… something's up.", "I have my eye on you."],
  determined: ["Determined! Nothing can stop me.", "Fired up!"],
  nervous: ["A little nervous.", "Jittery, to be honest."],
  sarcastic: ["Oh, just fantastic.", "Never better. Obviously."],
  smug: ["Smug. I was right.", "Pretty pleased with myself."],
  shy: ["A bit shy…", "Oh, um… fine, thanks."],
  nostalgic: ["Nostalgic. Remember the old days?", "Thinking about good old times."],
  sleepygrumpy: ["Sleepy. And grumpy.", "Too late for questions. Grr."],
  hyper: ["HYPER! Let's go go go!", "I have so much energy!"],
};

export const DEFS = [
  ...EMOTIONS.map((e) => t.on(`mood.on.${e}` as `mood.on.${EmotionId}`, `${cap(emoLabel(e))} on`, `He can feel ${emoLabel(e)}. Off = this mood never builds and its reaction never plays by itself (asking for it still works).`, true)),
  t.lines("mood.say.none", "How he feels: no mood", "His answer to \"how are you feeling?\" when he isn't in any mood.", ["I'm good, thanks!", "Doing fine. You?"]),
  ...EMOTIONS.map((e) => t.lines(`mood.say.${e}` as `mood.say.${EmotionId}`, `How he feels: ${emoLabel(e)}`, `His answer to "how are you feeling?" while ${emoLabel(e)}.`, SAY[e])),
  ...EMOTIONS.map((e) => t.ms(`anim.ms.emo_${e}` as `anim.ms.emo_${EmotionId}`, `${cap(emoLabel(e))} reaction length`, `How long the ${emoLabel(e)} reaction plays. Higher = it plays slower and lasts longer.`, EMO_REACT_MS[e], 100, 20000, 50)),
  ...GEN_ANIMS.map((g) => anim.ms(`anim.ms.${g}` as `anim.ms.${GenAnimId}`, `${GEN_INFO[g].name} length`, `How long the "${GEN_INFO[g].name.toLowerCase()}" animation plays. Higher = it plays slower and lasts longer.`, GEN_INFO[g].ms, 100, 20000, 50)),
];
