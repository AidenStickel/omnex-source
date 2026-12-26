// Tune everything: animation (state.ts lengths and speed, pools.ts swaps, fx.ts effects, engine.ts) and pokes.
// Defaults are the values the code used before, so nothing changes until the owner tunes it.
import { tuneDefs } from "../tuneKit.ts";

const anim = tuneDefs("Animation");
const rough = tuneDefs("Rough handling");
const music = tuneDefs("Music");

/** Every one-shot in state.ts SPECS: its length there (ms) and its name on the panel. Keep in step with SPECS
 *  (tests/ui/companionTuneMotion.test.mjs checks it). */
const ONE_SHOTS = {
  rare1: [2800, "Surprise idle 1"], rare2: [2800, "Surprise idle 2"], rare3: [2800, "Surprise idle 3"],
  yawn: [1700, "Yawn"], wake: [1400, "Wake-up stretch"], waving: [1900, "Wave"], pointing: [2600, "Point"],
  happy: [1700, "Happy"], worried: [2100, "Worried"], surprised: [1200, "Surprised"], sorry: [2100, "Sorry"],
  excited: [1900, "Excited"], pet: [1500, "Petted"], poke: [700, "Poked"], dizzy: [2600, "Dizzy"],
  annoyed: [1900, "Annoyed"], drop: [750, "Dropped"],
  reading: [3600, "Reading"], coffee: [3600, "Coffee"], glitch: [3000, "Glitch"], boot: [3600, "Boot up"],
  shutdown: [3000, "Shut down"], loadbar: [3200, "Loading bar"], radar: [3000, "Radar"], robodance: [3200, "Robot dance"],
  jump: [1700, "Jump"], juggle: [3600, "Juggle"], sneeze: [2600, "Sneeze"], rocket: [3400, "Rocket"],
  laser: [3000, "Laser scan"], thumbsup: [1700, "Thumbs up"], facepalm: [2400, "Facepalm"], shrug: [1700, "Shrug"],
  salute: [1900, "Salute"], clap: [2000, "Clap"], sit: [4000, "Sit down"], tinker: [3600, "Tinker"],
  charging: [3600, "Charging"], headphones: [4000, "Headphones"], binoculars: [3400, "Binoculars"],
  hearteyes: [2600, "Heart eyes"], pong: [3600, "Pong"], weather: [3800, "Weather"], clockface: [3200, "Clock face"],
  victory: [2800, "Victory"], raincloud: [3800, "Rain cloud"],
  smileback: [1800, "Smile back"], laughback: [2200, "Laugh back"], gasp: [1500, "Gasp"], comfort: [3200, "Comfort"],
  calmdown: [3200, "Calm down"], yawnback: [2400, "Yawn back"], peekaround: [2600, "Peek around"],
  winkback: [1600, "Wink back"], kissback: [2000, "Kiss back"], tongueback: [1800, "Tongue out back"],
  nodyes: [1600, "Nod yes"], shakeno: [1600, "Shake no"], browraise: [1800, "Eyebrow raise"],
  countdown: [3200, "Countdown"], rps_rock: [2400, "Rock (rock paper scissors)"],
  rps_paper: [2400, "Paper (rock paper scissors)"], rps_scissors: [2400, "Scissors (rock paper scissors)"],
  windance: [2800, "Win dance"], soreloser: [2600, "Sore loser"], tiegame: [2000, "Tie game"],
  simonpoint: [2400, "Simon points"], staredown: [6000, "Staredown"], wateryeyes: [2600, "Watery eyes"],
  peeksearch: [3200, "Peekaboo search"], peekfound: [1800, "Peekaboo found"], trophy: [3200, "Trophy"],
  copyme: [3000, "Copy me"], flashready: [3600, "Get ready flash"], guessing: [3000, "Guessing"],
  drawguess: [3600, "Air drawing guess"], stretchlead: [4000, "Stretch leader"], posturetip: [2600, "Posture tip"],
  dancealong: [4000, "Dance along"],
} as const;
export type OneShotId = keyof typeof ONE_SHOTS;
/** The key of a one-shot's length ("anim.ms.happy"). */
export type AnimMsKey = `anim.ms.${OneShotId}`;

const lengths = (Object.keys(ONE_SHOTS) as OneShotId[]).map((id) =>
  anim.ms(`anim.ms.${id}` as AnimMsKey, `${ONE_SHOTS[id][1]} length`, `How long the "${ONE_SHOTS[id][1].toLowerCase()}" animation plays. Higher = it plays slower and lasts longer.`, ONE_SHOTS[id][0], 100, 20000, 50),
);

export const DEFS = [
  anim.num("anim.speed", "Animation speed", "Speeds up or slows down every animation. Higher = faster and shorter; 1 is normal.", 1, 0.25, 4, 0.05, "×"),
  ...lengths,
  // pools.ts: how often a fancier animation from the character's pool replaces the plain one.
  anim.odds("anim.swap.rare", "Fancy surprise idles", "How often a surprise idle is one of the fancy extras (coffee, juggling, rocket…) instead of the plain one.", 0.7),
  anim.odds("anim.swap.happy", "Fancy happy moves", "How often a happy moment uses a fancy cheer (victory, jump, clap…) instead of the plain happy face.", 0.5),
  anim.odds("anim.swap.excited", "Fancy excited moves", "How often an excited moment uses a fancy cheer instead of the plain excited face.", 0.5),
  anim.odds("anim.swap.sorry", "Fancy sorry moves", "How often a sorry moment uses a fancy one (rain cloud, facepalm) instead of the plain sorry face.", 0.6),
  anim.odds("anim.swap.worried", "Fancy worried moves", "How often a worried moment uses a fancy sorry animation instead of the plain worried face.", 0.3),
  anim.odds("anim.swap.surprised", "Fancy surprised moves", "How often a surprise uses a scan animation instead of the plain surprised face.", 0.15),
  // fx.ts: the little effects drawn over him.
  anim.num("fx.speed", "Effects speed", "Speeds up or slows down the little effects (Zzz, hearts, sparkles, dizzy stars, steam, sweat, ?). Higher = faster.", 1, 0.25, 4, 0.05, "×"),
  anim.ms("fx.zzzMs", "Zzz rise time", "How long each Zzz takes to float up while he sleeps. Higher = slower Zzz.", 2100, 300, 10000, 50),
  anim.ms("fx.heartsMs", "Hearts rise time", "How long each heart takes to float up when you pet him. Higher = slower hearts.", 1260, 200, 10000, 20),
  anim.ms("fx.sparkleMs", "Sparkle life", "How long each sparkle shows before it pops somewhere new. Higher = slower sparkles.", 460, 80, 5000, 20),
  anim.ms("fx.dotsMs", "Thinking dots step", "How long each thinking dot stays bright. Higher = slower dots.", 220, 40, 2000, 10),
  anim.ms("fx.starsMs", "Dizzy stars spin", "How slowly the dizzy stars circle his head. Higher = slower spin.", 260, 40, 2000, 10),
  anim.ms("fx.steamMs", "Steam puff time", "How long each steam puff takes to rise when he is fed up. Higher = slower steam.", 1040, 200, 10000, 20),
  // engine.ts: bobbing to music.
  music.num("music.bobSquash", "Music bob squash", "How much he squashes on each beat while bobbing to music. 1 = no squash; higher = bouncier.", 1.06, 1, 1.4, 0.01, "×"),
  music.num("music.bobShare", "Music bob lift share", "How much of each beat he spends lifted while bobbing. Higher = he stays up longer per beat.", 0.3, 0, 1, 0.01, ""),
  // state.ts: pokes.
  rough.ms("anim.pokeWindowMs", "Poke counting window", "Pokes closer together than this count as one burst. Longer = he gets dizzy from slower poking.", 3000, 300, 20000, 100),
  rough.num("anim.pokesDizzy", "Pokes until dizzy", "How many pokes in a burst make him dizzy. Lower = he gets dizzy sooner.", 4, 1, 30, 1),
  rough.num("anim.pokesAnnoyed", "Pokes until annoyed", "How many pokes in a burst make him annoyed. Keep it above the dizzy count.", 7, 1, 40, 1),
];
