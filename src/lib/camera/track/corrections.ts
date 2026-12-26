// Camera Part 4: spoken corrections the auto-improver learns from ("no, I'm not sad", "I'm not slouching", "yes, I
// am tired"): which expression or pose move, and yes or no. Pure (the voice table uses it): tests/ui/cameraLearn.test.mjs.

const FACE: Record<string, string> = { sad: "sad", upset: "sad", unhappy: "sad", happy: "smile", smiling: "smile", angry: "angry", mad: "angry", annoyed: "angry", tired: "tired", sleepy: "tired", yawning: "yawn", surprised: "surprise", shocked: "surprise", laughing: "laugh", winking: "wink", talking: "talking" };
const POSE: Record<string, string> = { slouching: "slouch", slumping: "slouch", leaning: "leanIn", "leaning in": "leanIn", "leaning back": "leanBack", standing: "standUp", "standing up": "standUp", stretching: "stretch", dancing: "dance", clapping: "clap", away: "away" };

export interface Correction {
  kind: "face" | "pose";
  label: string;
  yes: boolean;
}

/** The correction in what was said, or null. `what` is the words after "I'm not" / "I am" (or the whole phrase). */
export function correctionOf(text: string): Correction | null {
  const t = text.toLowerCase().replace(/['’]/g, "").replace(/[.,!?]/g, " ").replace(/\s+/g, " ").trim();
  const m = t.match(/^(?:(no|nope|yes|yeah|yep)\s+)?(?:im|i am|i was|i wasnt|i was not|im not|i am not)\s+(not\s+)?(?:feeling\s+|being\s+)?(.+)$/);
  if (!m) return null;
  const neg = /\bnot\b|wasnt/.test(t.slice(0, t.indexOf(m[3]))) || m[1] === "no" || m[1] === "nope";
  const what = m[3].replace(/^(a bit|really|very|so)\s+/, "").trim();
  if (FACE[what]) return { kind: "face", label: FACE[what], yes: !neg };
  if (POSE[what]) return { kind: "pose", label: POSE[what], yes: !neg };
  return null;
}
