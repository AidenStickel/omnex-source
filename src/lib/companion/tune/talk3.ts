// Tune everything: his little sounds (sounds.ts) and the local clap / laugh / whistle reactions (micDetect.ts).
// Defaults are the values the code used before.
import { tuneDefs } from "../tuneKit.ts";

const snd = tuneDefs("Sounds and hearing");

export const DEFS = [
  // His sounds
  snd.num("sound.pitch", "Sound pitch", "How high his beeps are. Higher = squeakier, lower = deeper.", 0.75, 0.25, 2, 0.05, "×"),
  snd.num("sound.speed", "Sound speed", "How fast his beeps play. Higher = quicker, snappier sounds.", 1, 0.25, 3, 0.05, "×"),
  snd.num("sound.glide", "Sound pitch slide", "How much each beep slides in pitch. 1 = flat, above 1 slides up, below 1 slides down.", 1, 0.5, 2, 0.05, "×"),
  snd.pick("sound.wave", "Sound tone", "The kind of tone his beeps use: buzzy retro, soft, mellow or sharp.", "square", ["square", "sine", "triangle", "sawtooth"], ["Retro (square)", "Soft (sine)", "Mellow (triangle)", "Sharp (sawtooth)"]),
  snd.num("sound.vol.poke", "Poke sound volume", "How loud the poke sound is, next to the main sound volume.", 1, 0, 2, 0.05, "×"),
  snd.num("sound.vol.wake", "Wake sound volume", "How loud the wake-up sound is, next to the main sound volume.", 1, 0, 2, 0.05, "×"),
  snd.num("sound.vol.sleep", "Sleep sound volume", "How loud the falling-asleep sound is, next to the main sound volume.", 1, 0, 2, 0.05, "×"),
  snd.num("sound.vol.cheer", "Cheer sound volume", "How loud the happy cheer is, next to the main sound volume.", 1, 0, 2, 0.05, "×"),
  snd.num("sound.vol.pet", "Pet sound volume", "How loud the petting sound is, next to the main sound volume.", 1, 0, 2, 0.05, "×"),
  snd.num("sound.vol.drop", "Drop sound volume", "How loud the drop sound is, next to the main sound volume.", 1, 0, 2, 0.05, "×"),
  snd.num("sound.vol.worried", "Worried sound volume", "How loud the worried sound is, next to the main sound volume.", 1, 0, 2, 0.05, "×"),
  snd.num("sound.vol.hello", "Hello sound volume", "How loud the waving hello is, next to the main sound volume.", 1, 0, 2, 0.05, "×"),
  snd.num("sound.vol.chime", "Alert chime volume", "How loud the usage and job alert chimes are, next to the main sound volume.", 1, 0, 2, 0.05, "×"),

  // Hearing claps, laughs and whistles
  snd.ms("mic.clapCooldownMs", "Clap reaction at most every", "The least time between two reactions to a double clap.", 2500, 0, 60000, 250),
  snd.ms("mic.laughCooldownMs", "Laugh reaction at most every", "The least time between two reactions to laughing.", 20000, 0, 300000, 1000),
  snd.ms("mic.whistleCooldownMs", "Whistle reaction at most every", "The least time between two reactions to a whistle.", 6000, 0, 120000, 500),
  snd.num("mic.clapLoudness", "Clap loudness needed", "How loud a clap must be to count. Lower = hears softer claps (and more false ones).", 0.06, 0.01, 0.5, 0.01),
  snd.ms("mic.clapMinGapMs", "Double clap: shortest gap", "The two claps of a double clap must be at least this far apart.", 150, 50, 1000, 10),
  snd.ms("mic.clapMaxGapMs", "Double clap: longest gap", "The two claps of a double clap must be at most this far apart. Higher = slower double claps count.", 800, 200, 3000, 50),
  snd.num("mic.laughBursts", "Laugh: “ha”s needed", "How many short “ha” bursts in a row count as laughing. Lower = reacts sooner.", 4, 2, 6, 1),
  snd.ms("mic.laughMinGapMs", "Laugh: fastest rhythm", "The shortest time between two “ha”s that still counts as laughing.", 120, 40, 1000, 10),
  snd.ms("mic.laughMaxGapMs", "Laugh: slowest rhythm", "The longest time between two “ha”s that still counts as laughing.", 400, 100, 700, 10),
  snd.ms("mic.whistleHoldMs", "Whistle held for", "How long a whistle must be held to count. Lower = reacts to shorter whistles.", 300, 50, 3000, 10),
  snd.num("mic.whistleClarity", "Whistle clarity needed", "How pure the tone must be to count as a whistle. Lower = more sounds count (and more false ones).", 0.85, 0.5, 0.99, 0.01),
  snd.num("mic.whistleLoudness", "Whistle loudness needed", "How loud a whistle must be to count. Lower = hears softer whistles.", 0.02, 0.005, 0.3, 0.005),
];
