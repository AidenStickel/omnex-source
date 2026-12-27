// Gestures hub: the "what can I do" guide's data. Every camera control: the 8 hand gestures, signs, finger counts,
// taught gestures, air drawings, head and body moves, face gestures (nod, smile, wink…) and the hands-free mouse.
// Each gets "how to do it" in a few words, and goes in one or more activity groups (owner: by what I'm doing:
// Music, Windows & PC, Companion & Argus, Lessons & quizzes, Games, Mouse) from what it does now and what it is
// for. Pure: tests/ui/gestureHub.test.mjs.
import { catalog, type GDef } from "../gestureList.ts";
import { FACE_MAPPABLE } from "../moveCmds.ts";
import type { GCtx, Item } from "../gestureCfg.ts";
import { listOf } from "./acts.ts";

export type Group = "music" | "pc" | "companion" | "lessons" | "games" | "mouse";
export const GROUPS: [Group, string, string][] = [
  ["music", "Music", "Play, pause, skip and like songs"],
  ["pc", "Windows & PC", "Windows, slides, keys and volume"],
  ["companion", "Companion & Argus", "Wake, answer, stop talking, run commands"],
  ["lessons", "Lessons & quizzes", "Next step, answers and picks"],
  ["games", "Games", "Camera games read your hands their own way"],
  ["mouse", "Mouse", "Move the pointer with a finger or your head"],
];

/** Which groups an action belongs to. */
export function actionGroups(a: string): Group[] {
  if (a.startsWith("say:")) return ["companion"];
  if (a.startsWith("key:")) return ["pc"];
  switch (a) {
    case "nextSong":
    case "previousSong":
    case "pauseMedia":
    case "like":
    case "dislike":
      return ["music"];
    case "volumeUp":
    case "volumeDown":
    case "mute":
      return ["music", "pc"];
    case "slideNext":
    case "slidePrev":
    case "nextWindow":
    case "showDesktop":
    case "minimize":
    case "maximize":
      return ["pc"];
    case "lessonNext":
    case "lessonBack":
      return ["lessons"];
    case "yes":
    case "no":
      return ["companion", "lessons"];
    case "wake":
    case "stopTalking":
    case "details":
    case "tourNext":
    case "tourBack":
      return ["companion"];
    case "mouseMode":
      return ["mouse"];
    default:
      return [];
  }
}
const CTX_GROUP: Record<GCtx, Group | null> = { music: "music", lesson: "lessons", present: "pc", game: "games", desktop: null };

/** Groups a gesture's default (with its context rules) covers. */
function defaultGroups(id: string): Group[] {
  if (id === "wave") return ["companion"];
  if (id === "thumbsUp" || id === "thumbsDown") return ["companion", "music", "lessons"];
  if (id === "stop") return ["music", "companion"];
  if (/^(swipe|point)(Left|Right)$/.test(id)) return ["music", "pc", "lessons"];
  if (id.startsWith("count:") || id === "sign:ok" || id === "draw:check" || id === "draw:x") return ["companion", "lessons"];
  if (id === "draw:circle") return ["companion"];
  if (id === "draw:arrow") return ["companion", "lessons", "pc"];
  if (id === "expr:nod" || id === "expr:shake" || id === "expr:smile" || id === "expr:sad") return ["companion", "lessons"];
  if (id === "expr:browRaise") return ["companion"];
  if (id.startsWith("sign:custom:")) return ["companion"];
  return [];
}
/** Camera games use these whatever their settings say. */
const IN_GAMES = new Set(["wave", "thumbsUp", "thumbsDown", "stop", "swipeLeft", "swipeRight", "pointLeft", "pointRight", "sign:peace", "sign:ok", "pose:armsUp", "pose:clap", "pose:leanIn", "pose:leanBack", "count:1", "count:2", "count:3", "count:4", "count:5", "draw:check", "draw:x", "draw:circle", "draw:arrow", "expr:smile", "expr:surprise", "expr:sad", "expr:angry"]);

/** Every group a gesture shows in: what its ticked actions (and their contexts) do, what its default covers, and
 *  the camera games. An off gesture still shows where it would work. */
export function groupsOf(id: string, it: Item): Group[] {
  const out = new Set<Group>();
  for (const s of listOf(it)) {
    if (!s.on && listOf(it).some((x) => x.on)) continue;
    for (const g of s.a === "" ? defaultGroups(id) : actionGroups(s.a)) out.add(g);
    for (const c of s.when ?? []) {
      const g = CTX_GROUP[c];
      if (g) out.add(g);
    }
  }
  if (IN_GAMES.has(id)) out.add("games");
  if (it.acts.some((s) => s.a === "mouseMode")) out.add("mouse");
  return GROUPS.map(([g]) => g).filter((g) => out.has(g));
}

const FACE_LABEL: Record<string, string> = { smile: "Smile", laugh: "Laugh", surprise: "Surprised face", sad: "Frown", angry: "Annoyed face", wink: "Wink", kiss: "Kiss", tongue: "Tongue out", browRaise: "Raise your eyebrows", mouthOpen: "Open your mouth", nod: "Nod", shake: "Shake your head", eyesClosed: "Close your eyes", cover: "Cover your face" };
/** Face gestures the hub lists (the face shortcuts' expressions), as gestures ("expr:nod"). */
export const FACE_IDS = FACE_MAPPABLE.map((e) => `expr:${e}`);

/** Every gesture the hub lists: the gesture manager's list, then the face gestures. */
export function hubCatalog(customs: { id: string; name: string }[] = []): GDef[] {
  const order = ["nod", "shake", "smile", "wink", "browRaise", "mouthOpen", "laugh", "surprise", "sad", "angry", "kiss", "tongue", "eyesClosed", "cover"];
  const faces = order.filter((e) => FACE_MAPPABLE.includes(e)).map((e) => ({ id: `expr:${e}`, label: FACE_LABEL[e] ?? e, kind: "face" as const, sensable: false }));
  return [...catalog(customs), ...faces];
}

const HOW: Record<string, string> = {
  wave: "Wave your open hand side to side a few times",
  thumbsUp: "Hold a thumbs up for a moment",
  thumbsDown: "Hold a thumbs down for a moment",
  stop: "Hold your open palm up, fingers together",
  swipeLeft: "Move your open hand quickly to the left",
  swipeRight: "Move your open hand quickly to the right",
  pointLeft: "Point your index finger to the left and hold it",
  pointRight: "Point your index finger to the right and hold it",
  "sign:ok": "Touch thumb and index finger in a ring",
  "sign:peace": "Hold up index and middle finger in a V",
  "sign:rockOn": "Index and little finger up, the rest folded",
  "sign:pinch": "Pinch thumb and index finger together",
  "sign:three": "Hold up three fingers as a sign",
  "sign:heart": "Make a heart with both hands",
  "head:lookLeft": "Turn your head to the left",
  "head:lookRight": "Turn your head to the right",
  "head:lookUp": "Tilt your head up",
  "pose:armsUp": "Raise both arms above your head",
  "pose:clap": "Clap your hands once",
  "pose:leanIn": "Lean toward the camera",
  "pose:leanBack": "Lean back in your chair",
  "pose:standUp": "Stand up from your seat",
  "draw:check": "Hold the pen sign still, draw a check in the air, lift the pen",
  "draw:x": "Hold the pen sign still, draw an X in the air, lift the pen",
  "draw:circle": "Hold the pen sign still, draw a circle in the air, lift the pen",
  "draw:arrow": "Hold the pen sign still, draw an arrow in the air, lift the pen",
  "expr:nod": "Nod your head a couple of times",
  "expr:shake": "Shake your head a couple of times",
  "expr:smile": "Smile at the camera",
  "expr:wink": "Wink one eye",
  "expr:browRaise": "Raise your eyebrows",
  "expr:mouthOpen": "Open your mouth wide",
  "expr:laugh": "Laugh",
  "expr:surprise": "Make a surprised face",
  "expr:sad": "Frown",
  "expr:angry": "Make an annoyed face",
  "expr:kiss": "Pucker up for a kiss",
  "expr:tongue": "Stick your tongue out",
  "expr:eyesClosed": "Close your eyes for a moment",
  "expr:cover": "Cover your face with your hands",
};
/** How to do a gesture, in a few words. */
export function howTo(id: string): string {
  if (HOW[id]) return HOW[id];
  if (id.startsWith("count:")) return `Hold up ${id.slice(6)} finger${id.endsWith(":1") ? "" : "s"}`;
  if (id.startsWith("sign:custom:")) return "The hand shape you taught, held for a moment";
  return "";
}

/** The hands-free mouse in the guide (it is a mode, not a gesture: it starts and stops from its own buttons). */
export const MOUSE_ROWS: { id: "finger" | "head"; label: string; how: string; does: string }[] = [
  { id: "finger", label: "Finger mouse", how: "Point at the screen to move, pinch to click, two fingers to scroll", does: "moves and clicks the mouse pointer" },
  { id: "head", label: "Head mouse", how: "Move your head to move, a long blink (or your mouth) clicks", does: "moves and clicks the mouse pointer hands-free" },
];

/** The guide's rows for a group, in list order. */
export function inGroup(defs: GDef[], g: Group, item: (id: string) => Item): GDef[] {
  return defs.filter((d) => !item(d.id).hidden && groupsOf(d.id, item(d.id)).includes(g));
}
