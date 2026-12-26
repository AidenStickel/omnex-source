// Camera calibration (spec docs/superpowers/specs/2026-12-26-calibration.md): the sections and steps of "Calibrate
// camera". Each step is short (5–20 s), has a stable id (saved progress refers to it), the shortest length that
// includes it (1 Quick, 2 Normal, 3 Thorough), the CRT Bot animation that demonstrates it and what he says. The
// step body (components/calibrate/camera/CameraStep.tsx) reads `kind` and `data`. It grows out of Part 4's
// "Teach me your hand" (games/gCalib.ts), which stays as the Hands quick start before the first hand game.
// Pure: tests/ui/cameraCalib.test.mjs.
import type { CalSection, CalStep, CalTool, Json } from "../../calibrate/types.ts";

export const CAMERA_TOOL_ID = "camera";

export const SECTIONS: Omit<CalSection, "apply">[] = [
  { id: "setup", title: "Setup check", blurb: "Light, distance, camera angle and framing, with tips.", icon: "💡" },
  { id: "hands", title: "Hands", blurb: "Open and closed hands, finger counts and every sign.", icon: "✋" },
  { id: "draw", title: "Air drawing", blurb: "Pen down and up, shapes, digits and letters in your own style.", icon: "✏" },
  { id: "face", title: "Expressions and emotions", blurb: "Your neutral face, smiles, surprise, sad, angry and more.", icon: "🙂" },
  { id: "head", title: "Head moves", blurb: "Nod, shake and looking around.", icon: "↔" },
  { id: "body", title: "Body and pose", blurb: "Leaning, standing, arms up, clapping, stretching, posture.", icon: "🧍" },
  { id: "game", title: "Game check", blurb: "A quick round of rock paper scissors, finger math and Simon says.", icon: "🎮" },
];

type D = Record<string, Json>;
const S = (section: string, id: string, kind: string, title: string, level: number, data: D, o: { anim?: string; say?: string; hint?: string; seconds?: number } = {}): CalStep => ({ id: `${section}.${id}`, section, kind, title, level, data, seconds: o.seconds ?? 10, anim: o.anim, say: o.say, hint: o.hint });

const sign = (id: string, l: string | null, count: number | null, title: string, level: number, anim?: string, hint?: string) => S("hands", id, "sign", title, level, { sign: l, count }, { anim, hint: hint ?? "Hold it still until the bar fills.", say: `${title}.` });
const draw = (l: string, title: string, level: number) => S("draw", `d-${l}`, "draw", title, level, { l }, { anim: "drawguess", seconds: 15, hint: "Draw it big, then lift the pen and wait a moment." });
const face = (expr: string, title: string, level: number, anim: string, say?: string) => S("face", expr, "face", title, level, { expr }, { anim, say: say ?? `${title}.`, hint: "Hold it until the bar fills. Overdo it a little!" });
const head = (move: string, title: string, level: number, anim: string) => S("head", move, "head", title, level, { move }, { anim, say: `${title}.`, seconds: 8, hint: "Do it a few times at your normal speed." });
const pose = (move: string | null, id: string, title: string, level: number, anim: string) => S("body", id, "pose", title, level, { move }, { anim, say: `${title}.`, seconds: 12, hint: "Step back so your shoulders are in view." });

export const STEPS: CalStep[] = [
  S("setup", "scene", "scene", "Sit where you usually do, about an arm's length from the camera", 1, {}, { anim: "binoculars", say: "First, sit where you usually do, about an arm's length from the camera. I'll check the light.", seconds: 8 }),
  S("setup", "frame", "scene", "Raise one open hand next to your face", 2, { hand: true }, { anim: "salute", say: "Now raise one open hand next to your face so I can see how big it looks.", seconds: 8 }),
  sign("palm", "palm", 5, "Show an open hand, all five fingers", 1, "salute"),
  sign("fist", "fist", 0, "Make a fist", 1, "rps_rock"),
  sign("point", "point", 1, "One finger up", 1, "simonpoint"),
  sign("peace", "peace", 2, "Two fingers, a peace sign", 1, "victory"),
  sign("three", "three", 3, "Three fingers", 1),
  sign("four", null, 4, "Four fingers, thumb tucked in", 2),
  sign("thumbsUp", "thumbsUp", null, "A thumbs up", 1, "thumbsup"),
  sign("thumbsDown", "thumbsDown", null, "A thumbs down", 2),
  sign("ok", "ok", null, "An OK sign", 2),
  sign("rockOn", "rockOn", null, "Rock on: index and pinky up", 2),
  sign("pinch", "pinch", null, "A pinch: thumb and index tips together", 2),
  sign("palmOther", "palm", 5, "Now an open hand with your other hand", 2, "salute"),
  sign("fistOther", "fist", 0, "And a fist with your other hand", 3, "rps_rock"),
  S("hands", "count7", "count2", "Seven: five on one hand, two on the other", 3, { n: 7 }, { hint: "Both hands in view, held still." }),
  S("hands", "count10", "count2", "Ten: both hands open", 3, { n: 10 }, { hint: "Both hands in view, held still." }),
  S("hands", "wave", "gesture", "Wave at me", 2, { gesture: "wave" }, { anim: "salute", say: "Wave at me!", seconds: 8 }),
  S("hands", "swipe", "gesture", "Swipe your hand to the side", 3, { gesture: "swipe" }, { say: "Swipe your hand to the side, like turning a page.", seconds: 8 }),
  S("draw", "pen", "pen", "Pen down, then pen up", 1, {}, { anim: "drawguess", say: "Let's check your air pen. Put the pen down and hold it, then lift it when I say.", seconds: 12 }),
  draw("circle", "Draw a circle in the air", 1),
  draw("square", "Draw a square", 2),
  draw("triangle", "Draw a triangle", 2),
  draw("star", "Draw a star", 3),
  draw("3", "Write the number 3", 2),
  draw("7", "Write the number 7", 3),
  draw("A", "Write a capital A", 2),
  draw("a", "Write a small a", 3),
  draw("B", "Write a capital B", 3),
  face("neutral", "Make your normal, relaxed face", 1, "staredown", "Make your normal, relaxed face, like you're reading."),
  face("smile", "Give me a big smile", 1, "smileback"),
  face("surprise", "Look surprised", 1, "gasp"),
  face("sad", "Make your best sad face", 2, "comfort"),
  face("angry", "Make an angry face", 2, "calmdown"),
  face("laugh", "Laugh!", 2, "laughback"),
  face("browRaise", "Raise your eyebrows", 2, "browraise"),
  face("tired", "Look tired, or yawn", 3, "yawnback"),
  face("wink", "Wink at me", 3, "winkback"),
  face("kiss", "Blow a kiss", 3, "kissback"),
  face("tongue", "Stick your tongue out", 3, "tongueback"),
  face("eyesClosed", "Close your eyes for a moment", 3, "sit"),
  face("lookAway", "Look away from the screen", 3, "peekaround"),
  head("nod", "Nod yes", 1, "nodyes"),
  head("shake", "Shake your head no", 1, "shakeno"),
  head("lookLeft", "Look to your left", 2, "peekaround"),
  head("lookRight", "Look to your right", 2, "peekaround"),
  head("lookUp", "Look up", 3, "binoculars"),
  head("lookDown", "Look down", 3, "reading"),
  pose(null, "sitStraight", "Sit up straight", 2, "posturetip"),
  pose("leanIn", "leanIn", "Lean in toward the screen", 2, "peekaround"),
  pose("leanBack", "leanBack", "Lean back in your chair", 2, "sit"),
  pose("armsUp", "armsUp", "Put both arms up", 2, "victory"),
  pose("clap", "clap", "Clap a few times", 3, "clap"),
  pose("stretch", "stretch", "Stretch your arms out wide", 3, "stretchlead"),
  pose("slouch", "slouch", "Slouch for a moment (then sit up again)", 3, "posturetip"),
  pose("standUp", "standUp", "Stand up", 3, "jump"),
  pose("dance", "dance", "Dance a little, bob to a beat", 3, "dancealong"),
  S("game", "rps", "game", "Rock paper scissors: show the shape I ask for", 1, { game: "rps", rounds: 3 }, { anim: "rps_rock", say: "Quick game check! Show me the shape I ask for.", seconds: 15 }),
  S("game", "math", "game", "Finger math: show the answer with your fingers", 2, { game: "math", rounds: 3 }, { anim: "countdown", seconds: 15 }),
  S("game", "simon", "game", "Simon says: copy the sign", 2, { game: "simon", rounds: 3 }, { anim: "simonpoint", seconds: 15 }),
];

/** The tool without its apply hooks (the window adds them; tests use this). */
export const cameraTool = (apply?: Record<string, CalSection["apply"]>): CalTool => ({
  id: CAMERA_TOOL_ID,
  title: "Calibrate camera",
  sections: SECTIONS.map((s) => ({ ...s, apply: apply?.[s.id] })),
  steps: STEPS,
});

/** What each section needs from the vision loop. */
export const NEEDS: Record<string, { hands?: boolean; mesh?: boolean; pose?: boolean; presence?: boolean }> = {
  setup: { presence: true, hands: true },
  hands: { hands: true },
  draw: { hands: true },
  face: { mesh: true, presence: true },
  head: { mesh: true, presence: true },
  body: { pose: true, presence: true },
  game: { hands: true },
};

/** The round's targets for a game-check step (seeded so a resumed step asks the same). */
export function gameTargets(game: string, rounds: number, seed: number): { ask: string; want: string; count?: number }[] {
  let a = seed >>> 0 || 1;
  const rnd = () => ((a = (Math.imul(a, 1103515245) + 12345) >>> 0) / 4294967296);
  const out: { ask: string; want: string; count?: number }[] = [];
  for (let i = 0; i < rounds; i++) {
    if (game === "rps") {
      const s = ["rock", "paper", "scissors"][Math.floor(rnd() * 3)];
      out.push({ ask: `Show ${s}!`, want: s === "rock" ? "fist" : s === "paper" ? "palm" : "peace" });
    } else if (game === "math") {
      const x = 1 + Math.floor(rnd() * 3);
      const y = 1 + Math.floor(rnd() * 2);
      out.push({ ask: `What is ${x} + ${y}?`, want: "", count: x + y });
    } else {
      const s = ["thumbsUp", "peace", "fist", "palm", "point"][Math.floor(rnd() * 5)];
      const say: Record<string, string> = { thumbsUp: "a thumbs up", peace: "a peace sign", fist: "a fist", palm: "an open hand", point: "one finger up" };
      out.push({ ask: `Simon says: ${say[s]}!`, want: s });
    }
  }
  return out;
}
