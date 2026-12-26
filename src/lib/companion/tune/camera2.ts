// Tune everything: how the camera reads your face and head (src/lib/camera/face.ts, headMoves.ts): the score each
// expression needs, how long it must be held, blinks, winks, yawns, talking, nods, shakes, looks and head bobs.
// Defaults are the values the code used before, so nothing changes until the owner tunes it.
import { tuneDefs } from "../tuneKit.ts";

const c = tuneDefs("Camera reactions");
const need = (e: string) => `How clear a ${e} must be before it counts (0 to 1, at careful sensitivity). Lower catches smaller ones; higher needs a clearer face.`;

export const DEFS = [
  // Expression thresholds.
  c.num("cam.need.smile", "Smile needs", need("smile"), 0.55, 0.05, 1, 0.01),
  c.num("cam.need.laugh", "Laugh needs", need("laugh"), 0.5, 0.05, 1, 0.01),
  c.num("cam.need.surprise", "Surprise needs", need("surprised look"), 0.45, 0.05, 1, 0.01),
  c.num("cam.need.browRaise", "Raised eyebrows need", need("eyebrow raise"), 0.5, 0.05, 1, 0.01),
  c.num("cam.need.sad", "Sad / frown needs", need("frown"), 0.4, 0.05, 1, 0.01),
  c.num("cam.need.angry", "Annoyed needs", need("annoyed look"), 0.45, 0.05, 1, 0.01),
  c.num("cam.need.kiss", "Kiss needs", need("kiss"), 0.55, 0.05, 1, 0.01),
  c.num("cam.need.tongue", "Tongue out needs", need("tongue out"), 0.5, 0.05, 1, 0.01),
  c.num("cam.need.mouthOpen", "Mouth open needs", need("open mouth"), 0.5, 0.05, 1, 0.01),
  c.num("cam.sensTop", "Sensitivity: careful end", "Thresholds are multiplied by this at the lowest sensitivity. Higher makes careful even more careful.", 1.15, 0.5, 2, 0.01, "×"),
  c.num("cam.sensDrop", "Sensitivity: how much it lowers", "How much the highest sensitivity lowers every face and head threshold. Higher makes the sensitivity slider stronger.", 0.4, 0, 1, 0.01, "×"),
  // Holding.
  c.ms("cam.holdSlowMs", "Hold an expression (careful)", "How long an expression must be held at the lowest sensitivity before he reacts. Higher means fewer false reactions.", 700, 0, 5000, 50),
  c.ms("cam.holdFastMs", "Hold an expression (sensitive)", "How long an expression must be held at the highest sensitivity.", 300, 0, 5000, 50),
  c.ms("cam.mouthOpenExtraMs", "Mouth open: extra hold", "An open mouth must be held this much longer than other expressions (so talking doesn't trigger it).", 600, 0, 5000, 50),
  c.num("cam.relaxRatio", "Relax before it fires again", "An expression fires again only after it drops below this share of its threshold. Lower means you must relax more.", 0.6, 0.1, 1, 0.05, "×"),
  c.num("cam.unsureRatio", "Unsure band", "Just under the threshold (above this share of it) counts as unsure, and a cloud AI may double-check it when allowed.", 0.8, 0.3, 0.99, 0.01, "×"),
  c.ms("cam.unsureMs", "Unsure for", "How long an expression must stay just under its threshold before a double-check.", 1500, 100, 10000, 100),
  c.ms("cam.coverMs", "Covering your face for", "How long your hands must hide your face before “covering your face” counts.", 500, 0, 5000, 50),
  c.num("cam.coverPad", "Covering: face box margin", "How far around your face (as a share of its size) your hands count as covering it. Higher catches hands farther out.", 0.2, 0, 1, 0.05, "×"),
  // Eyes.
  c.ms("cam.blinkMaxMs", "A blink is at most", "Eyes closed shorter than this count as a blink (staring contest). Longer counts slower blinks.", 450, 50, 2000, 10),
  c.ms("cam.eyesClosedMs", "Eyes closed after", "Eyes shut this long count as “eyes closed”.", 1500, 200, 10000, 100),
  c.ms("cam.winkMinMs", "A wink is at least", "One eye shut at least this long counts as a wink.", 80, 0, 1000, 10),
  c.ms("cam.winkMaxMs", "A wink is at most", "One eye shut longer than this is not a wink.", 900, 100, 5000, 50),
  // Yawn, tired, talking.
  c.num("cam.yawnOpen", "Yawn: mouth this open", "How wide your mouth must open for a yawn (0 to 1, at careful sensitivity). Lower catches smaller yawns.", 0.65, 0.2, 1, 0.01),
  c.ms("cam.yawnMs", "Yawn: held for", "How long a wide-open mouth must last to count as a yawn.", 1100, 100, 5000, 50),
  c.num("cam.tiredEyesMin", "Tired: eyes at least this heavy", "How closed your eyes must be to look tired (0 open, 1 shut). Lower catches lighter tiredness.", 0.35, 0, 1, 0.01),
  c.num("cam.tiredEyesMax", "Tired: eyes at most this heavy", "Eyes more closed than this count as a blink or closed eyes, not tired.", 0.75, 0, 1, 0.01),
  c.ms("cam.tiredMs", "Tired: heavy eyes for", "How long heavy eyes must last before you look tired.", 4000, 500, 30000, 250),
  c.num("cam.talkCycles", "Talking: jaw moves needed", "How many jaw open-and-close moves in 1.5 s count as talking. Higher needs more talking.", 3, 1, 10, 1),
  c.ms("cam.talkGapMs", "Talking: notice at most every", "The least time between two “you're talking” readings (he nods along).", 10000, 0, 120000, 1000),
  // Head moves.
  c.ms("cam.nod.windowMs", "Nod / shake: within", "A nod or head shake must swing back and forth within this time. Longer catches slower nods.", 1400, 400, 5000, 50),
  c.num("cam.nod.turns", "Nod / shake: swings needed", "How many back-and-forth swings make a nod or shake. Higher needs a clearer nod.", 2, 1, 8, 1),
  c.num("cam.nod.range", "Nod: how far", "How far your head must move up and down for a nod (share of your face height). Lower catches smaller nods.", 0.07, 0.01, 0.4, 0.005),
  c.num("cam.nod.step", "Nod: smallest swing", "The smallest up or down move that counts as a swing.", 0.025, 0.005, 0.2, 0.005),
  c.num("cam.shake.range", "Shake: how far", "How far your head must turn side to side for a head shake (share of your face width). Lower catches smaller shakes.", 0.1, 0.01, 0.5, 0.005),
  c.num("cam.shake.step", "Shake: smallest swing", "The smallest side move that counts as a swing.", 0.03, 0.005, 0.2, 0.005),
  c.ms("cam.nod.quietMs", "Nod / shake: pause after", "After a nod or shake, nothing new is read for this long.", 1200, 0, 10000, 100),
  c.num("cam.look.yaw", "Look left / right: how far", "How far you must turn your head to count as looking left or right. Lower catches smaller turns.", 0.17, 0.02, 0.6, 0.01),
  c.num("cam.look.pitch", "Look up / down: how far", "How far you must tilt your head to count as looking up or down.", 0.12, 0.02, 0.6, 0.01),
  c.ms("cam.look.holdMs", "Look: held for", "How long a look must be held before it counts.", 600, 0, 5000, 50),
  c.num("cam.away.yaw", "Looking away: turned this far", "How far you must turn away for “looking away”.", 0.28, 0.05, 0.8, 0.01),
  c.num("cam.away.pitch", "Looking away: tilted this far", "How far you must tilt up or down for “looking away”.", 0.24, 0.05, 0.8, 0.01),
  c.ms("cam.away.ms", "Looking away: for", "How long you must look away before he notices.", 1500, 0, 20000, 100),
  c.ms("cam.bob.ms", "Head bob: steady for", "How long a small steady nodding (to music) must last to count as a head bob.", 3800, 1000, 4400, 100),
  c.num("cam.bob.turns", "Head bob: swings needed", "How many small swings make a head bob. Lower catches gentler bobbing.", 6, 2, 20, 1),
  c.ms("cam.bob.gapMs", "Head bob: at most every", "The least time between two head bobs.", 8000, 0, 120000, 500),
];
