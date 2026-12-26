// Camera calibration (spec docs/superpowers/specs/2026-12-26-calibration.md, "Advanced camera calibration"): about
// ten chapters of 3–6 minutes (Thorough), each a section of the shared calibration window, so any chapter runs alone,
// resumes, and gets its own "last calibrated" / "needs a refresh". Every step has a stable id, the shortest length
// that includes it (1 Quick, 2 Normal, 3 Thorough), CRT Bot's demonstrating animation and what he says. Steps are
// generated from tables: signs at distances, frame positions and angles with the live outline guide, both hands,
// counts 0–10, confusable-pair drills, pen practice, shapes, commands, every letter and digit at sizes and speeds,
// faces with a neutral baseline, strength levels and head angles, posture, game moves, stand / sit / leave, head
// moves at speeds, conditions (light, standing, accessories), and the blind verify test at the end.
// "Teach me your hand" (games/gCalib.ts) stays as the Hands quick start. Pure: tests/ui/cameraCalib.test.mjs.
import type { CalSection, CalStep, CalTool, Json } from "../../calibrate/types.ts";
import { target } from "./outline.ts";

export const CAMERA_TOOL_ID = "camera";

export const SECTIONS: Omit<CalSection, "apply">[] = [
  { id: "setup", title: "1. Setup and baseline", blurb: "Light, distance and angle with tips, your relaxed face and good posture as the baseline, other light and accessories.", icon: "💡" },
  { id: "hands", title: "2. Hand signs", blurb: "Every sign held until I read it right, with each hand.", icon: "✋" },
  { id: "reach", title: "3. Distances and places", blurb: "Close, far and standing; left, right, high and low in the picture, with a green outline to aim for.", icon: "↔" },
  { id: "angles", title: "4. Angles and speed", blurb: "Tilted, turned, side-on and back of the hand; slow and fast waves and swipes.", icon: "🔄" },
  { id: "counts", title: "5. Finger counts", blurb: "0 to 5 on each hand, and 6 to 10 with both.", icon: "🖐" },
  { id: "drills", title: "6. Mix-up drills", blurb: "Pairs that get confused, side by side; skipped when you already do them clearly.", icon: "⚖" },
  { id: "draw", title: "7. Air pen and shapes", blurb: "Pen practice, shapes and air commands at different sizes and speeds.", icon: "✏" },
  { id: "letters", title: "8. Digits and capitals", blurb: "0–9 and A–Z in your own style, in short rounds.", icon: "🔤" },
  { id: "lower", title: "9. Small letters", blurb: "a–z in your own style.", icon: "🔡" },
  { id: "face", title: "10. Expressions", blurb: "Each face at slight, medium and strong, and with your head turned.", icon: "🙂" },
  { id: "body", title: "11. Body and head", blurb: "Posture, game moves, standing up, leaving and coming back, head moves at different speeds.", icon: "🧍" },
  { id: "verify", title: "12. Blind test", blurb: "Random signs, counts, faces and letters it didn't train on: your true accuracy and what needs work.", icon: "✅", applyBefore: true },
];

type D = Record<string, Json>;
type O = { anim?: string; say?: string; hint?: string; seconds?: number };
const S = (section: string, id: string, kind: string, title: string, level: number, data: D, o: O = {}): CalStep => ({ id: `${section}.${id}`, section, kind, title, level, data, seconds: o.seconds ?? 10, anim: o.anim, say: o.say ?? `${title}.`, hint: o.hint });

const SIGN: Record<string, { title: string; count: number | null; anim?: string }> = {
  palm: { title: "an open hand, all five fingers", count: 5, anim: "salute" },
  fist: { title: "a fist", count: 0, anim: "rps_rock" },
  point: { title: "one finger up", count: 1, anim: "simonpoint" },
  peace: { title: "a peace sign", count: 2, anim: "victory" },
  three: { title: "three fingers", count: 3 },
  thumbsUp: { title: "a thumbs up", count: null, anim: "thumbsup" },
  thumbsDown: { title: "a thumbs down", count: null },
  ok: { title: "an OK sign", count: null },
  rockOn: { title: "rock on: index and pinky up", count: null },
  pinch: { title: "a pinch: thumb and index tips together", count: null },
};
const HOLD = "Hold it still until the bar fills; I may ask again until I read it right.";
const tgt = (place: string, dist: string) => target(place, dist) as unknown as Json;
const sign = (sec: string, id: string, s: string, level: number, extra: D = {}, title?: string) =>
  S(sec, id, "sign", title ?? `Show ${SIGN[s].title}`, level, { sign: s, count: SIGN[s].count, ...extra }, { anim: SIGN[s].anim, hint: extra.target ? "Put your hand in the outline; it turns green and captures on its own." : HOLD, seconds: 15 });

const CORE = ["palm", "fist", "point", "peace", "three", "thumbsUp"];
const MORE = ["thumbsDown", "ok", "rockOn", "pinch"];

const hands: CalStep[] = [
  ...CORE.map((s) => sign("hands", s, s, 1)),
  S("hands", "four", "sign", "Four fingers, thumb tucked in", 1, { sign: null, count: 4 }, { hint: HOLD, seconds: 15 }),
  ...MORE.map((s) => sign("hands", s, s, 2)),
  ...["palm", "fist", "peace", "point"].map((s) => sign("hands", `${s}Other`, s, 2, { other: true }, `Now with your other hand: ${SIGN[s].title}`)),
  ...["three", "thumbsUp", "ok", "rockOn"].map((s) => sign("hands", `${s}Other`, s, 3, { other: true }, `Other hand: ${SIGN[s].title}`)),
];

const reach: CalStep[] = [
  sign("reach", "palmClose", "palm", 2, { target: tgt("center", "close") }, "Open hand, close to the camera"),
  sign("reach", "peaceClose", "peace", 2, { target: tgt("center", "close") }, "Peace sign, close to the camera"),
  sign("reach", "palmFar", "palm", 2, { target: tgt("center", "far") }, "Lean back: open hand, farther away"),
  sign("reach", "fistFar", "fist", 3, { target: tgt("center", "far") }, "Fist, farther away"),
  sign("reach", "pointFar", "point", 3, { target: tgt("center", "far") }, "One finger up, farther away"),
  sign("reach", "standPalm", "palm", 2, { target: tgt("center", "far"), stand: true }, "Stand up and show an open hand"),
  sign("reach", "standThumbs", "thumbsUp", 3, { target: tgt("center", "far"), stand: true }, "Still standing: a thumbs up"),
  sign("reach", "palmLeft", "palm", 2, { target: tgt("left", "normal") }, "Open hand on the left of the picture"),
  sign("reach", "palmRight", "palm", 2, { target: tgt("right", "normal") }, "Open hand on the right"),
  sign("reach", "peaceHigh", "peace", 3, { target: tgt("high", "normal") }, "Peace sign up high"),
  sign("reach", "fistLow", "fist", 3, { target: tgt("low", "normal") }, "Fist down low"),
  sign("reach", "pointLeft", "point", 3, { target: tgt("left", "normal") }, "One finger up, on the left"),
  sign("reach", "threeRight", "three", 3, { target: tgt("right", "normal") }, "Three fingers, on the right"),
];

const angles: CalStep[] = [
  sign("angles", "palmTilt", "palm", 2, { angle: "tilt" }, "Open hand, tilted to the side"),
  sign("angles", "peaceTurn", "peace", 2, { angle: "turn" }, "Peace sign, turned a little away"),
  sign("angles", "fistSide", "fist", 3, { angle: "side" }, "Fist, seen from the side"),
  sign("angles", "palmBack", "palm", 3, { angle: "back" }, "Open hand, back of the hand to the camera"),
  sign("angles", "pointTilt", "point", 3, { angle: "tilt" }, "One finger up, tilted"),
  sign("angles", "thumbsSide", "thumbsUp", 3, { angle: "side" }, "Thumbs up, side-on"),
  S("angles", "wave", "gesture", "Wave at me", 2, { gesture: "wave", speed: "normal" }, { anim: "salute", say: "Wave at me!", seconds: 8 }),
  S("angles", "waveSlow", "gesture", "Wave slowly", 3, { gesture: "wave", speed: "slow" }, { anim: "salute", seconds: 8 }),
  S("angles", "waveFast", "gesture", "Wave fast", 3, { gesture: "wave", speed: "fast" }, { anim: "salute", seconds: 8 }),
  S("angles", "swipe", "gesture", "Swipe your hand to the side", 2, { gesture: "swipe", speed: "normal" }, { say: "Swipe your hand to the side, like turning a page.", seconds: 8 }),
  S("angles", "swipeFast", "gesture", "Swipe fast", 3, { gesture: "swipe", speed: "fast" }, { seconds: 8 }),
];

const counts: CalStep[] = [
  ...[0, 1, 2, 3, 4, 5].map((n) => S("counts", `c${n}`, "sign", n ? `Show ${n} finger${n > 1 ? "s" : ""}` : "Show zero: a fist", n === 4 || n === 2 ? 1 : 2, { sign: null, count: n }, { anim: "countdown", hint: HOLD, seconds: 12 })),
  ...[1, 2, 3, 4, 5].map((n) => S("counts", `o${n}`, "sign", `Other hand: ${n} finger${n > 1 ? "s" : ""}`, 3, { sign: null, count: n, other: true }, { hint: HOLD, seconds: 12 })),
  ...[6, 7, 8, 9, 10].map((n) => S("counts", `count${n}`, "count2", n === 10 ? "Ten: both hands open" : `${n}: five on one hand, ${n - 5} on the other`, n % 2 === 0 ? 2 : 3, { n }, { hint: "Both hands in view, held still.", seconds: 10 })),
];

const pair = (id: string, a: D, b: D, title: string, level: number) => S("drills", id, "drill", title, level, { a: a as unknown as Json, b: b as unknown as Json }, { hint: "Back and forth until I tell them apart.", seconds: 20 });
const drawPair = (a: string, b: string, level: number) => S("drills", `d-${a}${b}`, "drawDrill", `Write ${a}, then ${b}`, level, { a, b }, { anim: "drawguess", hint: "Draw each big and clear, the way you normally would.", seconds: 25 });
const drills: CalStep[] = [
  pair("fourPalm", { sign: null, count: 4 }, { sign: "palm", count: 5 }, "Four fingers, then an open hand", 2),
  pair("okPinch", { sign: "ok", count: null }, { sign: "pinch", count: null }, "OK sign, then a pinch", 2),
  pair("peaceThree", { sign: "peace", count: 2 }, { sign: "three", count: 3 }, "Peace sign, then three fingers", 2),
  pair("pointThumb", { sign: "point", count: 1 }, { sign: "thumbsUp", count: null }, "One finger up, then a thumbs up", 3),
  pair("fistThumb", { sign: "fist", count: 0 }, { sign: "thumbsUp", count: null }, "A fist, then a thumbs up", 3),
  drawPair("B", "8", 3),
  drawPair("Z", "2", 3),
  drawPair("3", "W", 3),
  drawPair("O", "0", 3),
  drawPair("5", "S", 3),
];

const draw1 = (id: string, l: string, title: string, level: number, extra: D = {}) => S("draw", id, "draw", title, level, { l, ...extra }, { anim: "drawguess", seconds: 15, hint: "Lift the pen and wait a moment when you're done." });
const draw: CalStep[] = [
  S("draw", "pen", "pen", "Pen down, then pen up", 1, {}, { anim: "drawguess", say: "Let's check your air pen. Put the pen down and hold it, then make a fist to lift it.", seconds: 12 }),
  S("draw", "trace", "trace", "Pen practice: follow the line", 1, {}, { anim: "drawguess", say: "Pen practice! Put the pen down on the dot and follow the line.", hint: "Keep the pen down the whole way.", seconds: 20 }),
  draw1("d-circle", "circle", "Draw a circle in the air", 1),
  draw1("d-square", "square", "Draw a square", 2),
  draw1("d-triangle", "triangle", "Draw a triangle", 2),
  draw1("d-star", "star", "Draw a star", 3),
  draw1("d-heart", "heart", "Draw a heart", 3),
  draw1("d-diamond", "diamond", "Draw a diamond", 3),
  draw1("c-check", "check", "Air command: draw a check mark", 2),
  draw1("c-x", "x", "Air command: draw an X", 2),
  draw1("c-arrow", "arrow", "Air command: draw an arrow", 3),
  draw1("s-small", "circle", "Draw a small circle", 3, { size: "small" }),
  draw1("s-big", "square", "Draw a big square", 3, { size: "big" }),
  draw1("v-fast", "circle", "Draw a circle fast", 3, { speed: "fast" }),
  draw1("v-slow", "triangle", "Draw a triangle slowly", 3, { speed: "slow" }),
];

const DIGITS = "0123456789".split("");
const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const LOWER = "abcdefghijklmnopqrstuvwxyz".split("");
const letters: CalStep[] = [
  ...DIGITS.map((d) => S("letters", `d-${d}`, "draw", `Write the number ${d}`, d === "3" || d === "7" ? 2 : 3, { l: d }, { anim: "drawguess", seconds: 8 })),
  ...UPPER.map((u) => S("letters", `u-${u}`, "draw", `Write a capital ${u}`, "ABE".includes(u) ? 2 : 3, { l: u }, { anim: "drawguess", seconds: 8 })),
  ...LOWER.map((u) => S("lower", `l-${u}`, "draw", `Write a small ${u}`, u === "a" ? 2 : 3, { l: u }, { anim: "drawguess", seconds: 8 })),
];

const face1 = (id: string, expr: string, title: string, level: number, anim: string, extra: D = {}) => S("face", id, "face", title, level, { expr, ...extra }, { anim, hint: extra.strength === "slight" ? "Just a little: your everyday version." : "Hold it until the bar fills. Overdo it a little!" });
const face: CalStep[] = [
  face1("smile", "smile", "Give me a big smile", 1, "smileback"),
  face1("surprise", "surprise", "Look surprised", 1, "gasp"),
  face1("sad", "sad", "Make your best sad face", 2, "comfort"),
  face1("angry", "angry", "Make an angry face", 2, "calmdown"),
  face1("laugh", "laugh", "Laugh!", 2, "laughback"),
  face1("browRaise", "browRaise", "Raise your eyebrows", 2, "browraise"),
  face1("smileSlight", "smile", "A slight smile", 2, "smileback", { strength: "slight" }),
  face1("smileStrong", "smile", "Your biggest smile", 3, "smileback", { strength: "strong" }),
  face1("sadSlight", "sad", "A little sad", 3, "comfort", { strength: "slight" }),
  face1("surpriseSlight", "surprise", "A little surprised", 3, "gasp", { strength: "slight" }),
  face1("angrySlight", "angry", "A little annoyed", 3, "calmdown", { strength: "slight" }),
  face1("smileLeft", "smile", "Turn your head a little left and smile", 3, "smileback", { head: "left" }),
  face1("smileRight", "smile", "Turn a little right and smile", 3, "smileback", { head: "right" }),
  face1("smileDown", "smile", "Look down a little and smile", 3, "smileback", { head: "down" }),
  face1("neutralLeft", "neutral", "Head a little left, relaxed face", 3, "staredown", { head: "left" }),
  face1("tired", "tired", "Look tired, or yawn", 3, "yawnback"),
  face1("wink", "wink", "Wink at me", 3, "winkback"),
  face1("kiss", "kiss", "Blow a kiss", 3, "kissback"),
  face1("tongue", "tongue", "Stick your tongue out", 3, "tongueback"),
  face1("eyesClosed", "eyesClosed", "Close your eyes for a moment", 3, "sit"),
  face1("lookAway", "lookAway", "Look away from the screen", 3, "peekaround"),
];

const head = (id: string, move: string, title: string, level: number, anim: string, speed = "normal") => S("body", id, "head", title, level, { move, speed }, { anim, seconds: 8, hint: "Do it a few times." });
const pose = (id: string, move: string | null, title: string, level: number, anim: string, extra: D = {}, seconds = 12) => S("body", id, "pose", title, level, { move, ...extra }, { anim, seconds, hint: "Step back so your shoulders are in view." });
const body: CalStep[] = [
  head("nod", "nod", "Nod yes", 1, "nodyes"),
  head("shake", "shake", "Shake your head no", 1, "shakeno"),
  head("nodSlow", "nod", "Nod slowly", 3, "nodyes", "slow"),
  head("nodFast", "nod", "Nod quickly", 3, "nodyes", "fast"),
  head("shakeFast", "shake", "Shake your head quickly", 3, "shakeno", "fast"),
  head("lookLeft", "lookLeft", "Look to your left", 2, "peekaround"),
  head("lookRight", "lookRight", "Look to your right", 2, "peekaround"),
  head("lookUp", "lookUp", "Look up", 3, "binoculars"),
  head("lookDown", "lookDown", "Look down", 3, "reading"),
  pose("slouch", "slouch", "Slouch for a moment (then sit up again)", 2, "posturetip"),
  pose("leanIn", "leanIn", "Lean in toward the screen", 2, "peekaround"),
  pose("leanBack", "leanBack", "Lean back in your chair", 2, "sit"),
  pose("armsUp", "armsUp", "Put both arms up", 2, "victory"),
  pose("clap", "clap", "Clap a few times", 3, "clap"),
  pose("clapFar", "clap", "Step back and clap again", 3, "clap", { far: true }),
  pose("stretch", "stretch", "Stretch your arms out wide", 3, "stretchlead"),
  pose("dance", "dance", "Dance a little, bob to a beat", 3, "dancealong"),
  pose("punch", "punch", "Throw a few slow punches at the screen", 3, "laser", { game: true }),
  pose("dodge", "dodge", "Dodge to the side, then back", 3, "jump", { game: true }),
  pose("freeze", "freeze", "Dance… and freeze! Hold still", 3, "dancealong", { game: true }),
  pose("standUp", "standUp", "Stand up", 2, "jump"),
  pose("sitDown", null, "Sit back down", 2, "sit", {}, 6),
  pose("leave", "away", "Leave the camera's view for a few seconds", 3, "peeksearch", {}, 20),
  pose("comeBack", "back", "Come back and sit down", 3, "peekfound", {}, 15),
];

const setup: CalStep[] = [
  S("setup", "scene", "scene", "Sit where you usually do, about an arm's length from the camera", 1, {}, { anim: "binoculars", say: "First, sit where you usually do, about an arm's length from the camera. I'll check the light.", seconds: 8 }),
  pose("sitStraight", null, "Sit up straight, your good posture", 1, "posturetip", { baseline: true }, 6),
  face1("neutral", "neutral", "Make your normal, relaxed face", 1, "staredown"),
  S("setup", "frame", "scene", "Raise one open hand next to your face", 2, { hand: true }, { anim: "salute", say: "Now raise one open hand next to your face so I can see how big it looks.", seconds: 8 }),
  S("setup", "dim", "sign", "Make the room dimmer (a lamp off or a curtain closed), then show an open hand", 3, { sign: "palm", count: 5, light: "dim" }, { hint: "Skip this if you can't change the light.", seconds: 20 }),
  S("setup", "bright", "sign", "Now make it bright, then show a peace sign", 3, { sign: "peace", count: 2, light: "bright" }, { hint: "Skip this if you can't change the light.", seconds: 20 }),
  S("setup", "glasses", "sign", "If you wear glasses, a watch, rings or headphones, put them on and show an open hand", 3, { sign: "palm", count: 5, accessories: true }, { hint: "Skip if you don't wear any.", seconds: 15 }),
  face1("glassesSmile", "smile", "With them on: smile", 3, "smileback", { accessories: true }),
].map((s) => ({ ...s, section: "setup", id: s.id.replace(/^(body|face)\./, "setup.") }));

const verify: CalStep[] = [
  S("verify", "quick", "verify", "Blind test: show what I ask", 1, { n: 6, faces: false }, { anim: "guessing", say: "Blind test! I'll ask for random things and just watch. Nothing here is learned.", seconds: 25 }),
  S("verify", "more", "verify", "Blind test: signs, counts and faces", 2, { n: 8, faces: true }, { anim: "guessing", seconds: 30 }),
  S("verify", "letters", "verifyDraw", "Blind test: write what I ask", 3, { n: 3 }, { anim: "drawguess", seconds: 30 }),
  S("verify", "rps", "game", "Rock paper scissors: show the shape I ask for", 2, { game: "rps", rounds: 3 }, { anim: "rps_rock", say: "Quick game check! Show me the shape I ask for.", seconds: 15 }),
  S("verify", "simon", "game", "Simon says: copy the sign", 3, { game: "simon", rounds: 3 }, { anim: "simonpoint", seconds: 15 }),
];

export const STEPS: CalStep[] = [...setup, ...hands, ...reach, ...angles, ...counts, ...drills, ...draw, ...letters, ...face, ...body, ...verify];

/** The tool without its apply hooks (the window adds them; tests use this). */
export const cameraTool = (apply?: Record<string, CalSection["apply"]>): CalTool => ({
  id: CAMERA_TOOL_ID,
  title: "Calibrate camera",
  sections: SECTIONS.map((s) => ({ ...s, apply: apply?.[s.id] })),
  steps: STEPS,
});

/** What each chapter (and some step kinds) needs from the vision loop. */
export const NEEDS: Record<string, { hands?: boolean; mesh?: boolean; pose?: boolean; presence?: boolean }> = {
  setup: { presence: true, hands: true, mesh: true, pose: true },
  hands: { hands: true },
  reach: { hands: true, presence: true },
  angles: { hands: true },
  counts: { hands: true },
  drills: { hands: true },
  draw: { hands: true },
  letters: { hands: true },
  lower: { hands: true },
  face: { mesh: true, presence: true },
  body: { pose: true, presence: true, mesh: true },
  verify: { hands: true, mesh: true, presence: true },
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

/** Letters for the blind drawing test (seeded). */
export function verifyLetters(n: number, seed: number): string[] {
  let a = seed >>> 0 || 3;
  const pool = [...DIGITS, ...UPPER];
  return Array.from({ length: n }, () => pool[(a = (Math.imul(a, 1103515245) + 12345) >>> 0) % pool.length]);
}

/** Calibration limits fix 7: what "needs a refresh" watches per chapter. Every chapter but the blind test notices a
 *  camera or light change (its fingerprint); live accuracy over the last week (at least 10 confirmed answers) from
 *  the trend keys: signs for the hand chapters, counts, drawings by kind, expression answers, game checks. Body has no
 *  unbiased live measure (only false alarms get reported), so it relies on the setup and big updates. */
export function driftSignals(days: Record<string, { n: number; ok: number }>, fingerprint: string | null): Record<string, { fingerprint?: string; metric?: number | null }> {
  const acc = (keep: (k: string) => boolean) => {
    let n = 0;
    let ok = 0;
    for (const [k, d] of Object.entries(days)) if (keep(k)) (n += d.n), (ok += d.ok);
    return n >= 10 ? Math.round((ok / n) * 100) : null;
  };
  const glyph = (k: string, re: RegExp) => k.startsWith("draw:") && re.test(k.slice(5));
  const metric: Record<string, number | null> = {
    hands: acc((k) => k.startsWith("sign:")),
    reach: acc((k) => k.startsWith("sign:")),
    angles: acc((k) => k.startsWith("sign:")),
    counts: acc((k) => k.startsWith("count:")),
    drills: acc((k) => k.startsWith("sign:") || k.startsWith("count:")),
    draw: acc((k) => k.startsWith("draw:") && k.length > 6),
    letters: acc((k) => glyph(k, /^[0-9A-Z]$/)),
    lower: acc((k) => glyph(k, /^[a-z]$/)),
    face: acc((k) => k.startsWith("face:")),
    verify: acc((k) => k.startsWith("game:")),
  };
  const out: Record<string, { fingerprint?: string; metric?: number | null }> = {};
  for (const s of SECTIONS) {
    const o: { fingerprint?: string; metric?: number | null } = {};
    if (fingerprint && s.id !== "verify") o.fingerprint = fingerprint;
    if (s.id in metric) o.metric = metric[s.id];
    out[s.id] = o;
  }
  return out;
}
