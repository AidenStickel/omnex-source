// Camera by voice (zero tokens): "what is this?", "read this", "show me how this works", "tell me more",
// "take a photo", "scan this page", "start / stop recording", "call CRT Bot", "mouse mode on / off", "finger mouse",
// "head mouse", "guest mode on", "only me", and Part 3's camera games ("let's play
// rock paper scissors", "Simon says", "staring contest"…, "stop the game"). The character's name may come
// first ("CRT Bot, what is this?"). Installed after start-up by lib/camera/boot.ts; the work runs in
// lib/camera/voiceOps.ts (loaded on first use). Tests: tests/ui/cameraCommands.test.mjs.
import { addActions, type Step } from "./commands.ts";
import { addCatalog, CATALOG, type CatalogEntry } from "./catalog.ts";
import { gameVoice } from "../camera/gameFlags.ts";
import { correctionOf } from "../camera/track/corrections.ts";
import { answerOf, askFlag } from "../camera/track/active.ts";
import { GAME_ANSWER, GAME_PHRASES } from "./gameCommands.ts";
import { screenWins } from "../companion/screenHelp.ts";
import { installGestureHubVoice } from "./gestureCommands.ts";
import { hsFlag, meansHands } from "../camera/handscreen/flag.ts";

type Slots = Record<string, string>;
const N = "[hey] [vio|axo|axolotl|holo|crt bot|bot|companion|buddy|omnex] ";
const st = (op: string, arg = ""): Step => ({ action: "camera", args: { op, arg } });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Camera", describe, example, phrases, to });

/** Live flags from the camera settings (boot.ts keeps them in step): "read this" only takes over while show-and-ask is on. */
export const cameraVoice = { showAsk: true, games: true };
const G = (id: string): Step | null => (cameraVoice.games ? st("game", id) : null);
const WITH = "(with|on|using) [the|my] (camera|webcam|hands)";

/** Part 3: the camera games. "Let's play rock paper scissors" starts the camera game while camera games are on
 *  (else the companion's spoken game answers, as before); the others name their game. */
export const CAMERA_GAMES: CatalogEntry[] = [
  E("rock paper scissors (camera)", "lets play rock paper scissors", [N + "[lets] play rock paper (scissors|scissor)", N + "[lets] play rock paper (scissors|scissor) " + WITH, N + "rock paper (scissors|scissor) " + WITH, N + "(camera|hand) rock paper (scissors|scissor)"], () => G("rps")),
  E("Simon says", "lets play simon says", [N + "[lets] play simon says", N + "simon says game"], () => G("simon")),
  E("staring contest", "staring contest", [N + "[lets] (have|do|play) a staring contest", N + "staring contest"], () => G("stare")),
  E("peekaboo / hide and seek (camera)", "camera peekaboo", [N + "[play] (peekaboo|peek a boo) " + WITH, N + "camera (peekaboo|peek a boo)", N + "[play] hide and seek " + WITH, N + "camera hide and seek"], () => G("peek")),
  E("copy me / mirror dance", "lets play copy me", [N + "[lets] play copy me", N + "copy me", N + "[lets] (do|play) [a|the] mirror dance", N + "mirror dance"], () => G("copy")),
  E("guess my face", "guess my face", [N + "[lets] play (charades|guess my face|guess the face)", N + "guess my face", N + "face charades"], () => G("charades")),
  E("reaction speed", "test my reaction speed", [N + "[lets] play [a] reaction (game|speed|test)", N + "test my (reaction|reactions|reflexes) [speed]", N + "reaction (speed|test) [game]"], () => G("reaction")),
  E("finger math", "lets play finger math", [N + "[lets] play finger (math|maths)", N + "finger (math|maths)", N + "math with my fingers"], () => G("math")),
  E("air drawing", "lets draw in the air", [N + "[lets] (draw|doodle|write) in the air", N + "air (drawing|draw|doodle|writing)", N + "[lets] play air drawing"], () => G("draw")),
  E("stop the camera game", "stop the game", ["(stop|end|quit|exit) [the] [camera] game", "game over", "i (quit|give up)"], () => (cameraVoice.games ? st("game", "stop") : null)),
  E("save the air drawing", "save the drawing", ["save [the|my] (drawing|doodle|picture)"], () => st("game", "save")),
  E("guess the air drawing", "what did i draw", ["what did i draw", "show [the] (ai|computer) my (drawing|doodle)", "guess my (drawing|doodle)"], () => st("game", "guess")),
  // Part 4: calibration, the doodle's tools by voice, and corrections the auto-improver learns from.
  E("teach the camera my hand", "teach me your hand", [N + "(teach|learn) (me|my) (your|my) (hand|hands)", N + "learn my (hand|hands)"], () => G("calibrate")),
  // The camera calibration window (step by step, stop any time): everything, or one section.
  E("calibrate the camera", "calibrate my camera", [N + "calibrate [my|the] (camera|webcam|tracking)", N + "(start|open) [the] camera calibration"], () => st("calibrate")),
  E("calibrate my hands", "calibrate my hands", [N + "calibrate [my] (hand|hands|gestures|signs)"], () => st("calibrate", "hands")),
  E("calibrate my face", "calibrate my expressions", [N + "calibrate [my] (face|expressions|emotions)"], () => st("calibrate", "face")),
  // Calibration limits fix 2: Chapter 4 learns your swipe distance and speed and your wave.
  E("calibrate my swipes", "calibrate my swipes", [N + "calibrate [my] (swipe|swipes|wave|waves|swipes and waves)", N + "learn my (swipes|swipe|waves)"], () => st("calibrate", "angles")),
  E("undo in the air doodle", "undo the drawing", ["undo [the|that|my] (drawing|stroke|line|doodle)"], () => st("game", "undo")),
  E("clear the air doodle", "clear the drawing", ["(clear|erase|wipe) [the|my] (drawing|doodle|canvas)"], () => st("game", "clear")),
  E("doodle color", "change the color", ["(change|next|switch) [the] (color|colour)", "(another|different) (color|colour)"], () => st("game", "color")),
  E("doodle thicker", "thicker pen", ["(thicker|bigger|fatter) (pen|brush|line|lines)"], () => st("game", "thicker")),
  E("doodle thinner", "thinner pen", ["(thinner|smaller) (pen|brush|line|lines)"], () => st("game", "thinner")),
  E("send the doodle to AI Chat", "send my drawing to chat", ["(send|put|share) [the|my] (drawing|doodle) (in|into|to) [ai] chat"], () => st("game", "chat")),
  E("put the doodle in Notes", "put my drawing in notes", ["(send|put|save) [the|my] (drawing|doodle) (in|into|to) [my] notes"], () => st("game", "notes")),
  E("correct the camera", "no im not sad", ["{said}"], (sl) => {
    const c = sl.said ? correctionOf(sl.said) : null;
    return c ? st("learn", `${c.kind}:${c.label}:${c.yes ? 1 : 0}`) : null;
  }),
  // Part 4b: the answer to "Was that a 3?" (only while that question waits), and the self-improve pass by voice.
  E("answer the camera's question", "no it was four", ["{said}"], (sl) => (askFlag.pending && sl.said && answerOf(sl.said, askFlag.pending) ? st("learn", `ask:${sl.said}`) : null)),
  E("improve tracking now", "improve the tracking", [N + "improve [the|my] [camera|hand] tracking [now]", N + "make [the|my] tracking (smarter|better)"], () => st("learn", "improve")),
  E("game scores", "show my game scores", ["(show|open) [my] [camera] (game scores|scoreboard|trophies)", "my (game scores|trophies)", "camera games"], () => st("game", "scores")),
  // While a game waits for a spoken answer (charades: "is it happy?", "yes"), anything said goes to the game.
  E("answer a camera game", "is it happy", [N + "(is it|are you|you look|youre|you are|its|thats|you were) {guess}", "{guess}"], (sl) => (gameVoice.guessing && !gameVoice.full && sl.guess ? st("game", `say:${sl.guess}`) : null)),
];

export const CAMERA_CATALOG: CatalogEntry[] = [
  // A bare "what is this?" asks about the screen while the camera is off and screen help is on (companion screen
  // awareness, screenHelp.ts); "what am I holding?" always means the camera.
  E("what is this?", "what is this", [N + "(whats|what is) (this|that) [thing|object|here]"], () => (screenWins() ? null : st("ask", "what"))),
  E("what am I holding?", "what am i holding", [N + "what am i holding [up]", N + "what (do you see|is in my hand)", N + "can you see (this|what this is)", N + "(whats|what is) (this|that) (im holding|in my hand)"], () => st("ask", "what")),
  E("read this", "read this", [N + "read (this|that) [for me|out loud|label|paper|note|sign|screen|text]", N + "what does (this|that) say"], () => (cameraVoice.showAsk ? st("ask", "read") : null)),
  E("show me how this works", "show me how this works", [N + "show me how (this|that) works", N + "how does (this|that) [thing] work", N + "teach me (about this|how this works)"], () => st("lesson")),
  E("tell me more", "tell me more", ["tell me more [about (it|that|this)]", "more details", "(yes|yeah) [give me] [the] details", "give me the details", "explain more"], () => st("details")),
  E("take a photo", "take a photo", [N + "take a (photo|picture|selfie|snapshot) [of me]", N + "say cheese"], () => st("photo")),
  E("scan a page", "scan this page", [N + "scan (this|the|a) (page|document|paper|letter|receipt)", N + "scan this"], () => st("scan")),
  E("read a QR code", "read this qr code", [N + "(read|scan) (this|the|a) (qr|qr code|barcode|bar code|code)"], () => st("code")),
  E("start recording", "start recording", [N + "(start|begin) (recording|a recording|a video|filming)", N + "record (a video|me|a clip)"], () => st("record", "start")),
  E("stop recording", "stop recording", [N + "(stop|end|finish) (recording|the recording|the video|filming)"], () => st("record", "stop")),
  E("call CRT Bot", "call crt bot", ["[start a] (video call|face to face) [with] [crt bot|the companion|you]", "call (crt bot|the companion|my companion)", "lets (talk|chat) face to face"], () => st("call")),
  E("camera off", "turn off the camera", ["(turn|switch) off the (camera|webcam)", "(turn|switch) the (camera|webcam) off", "(camera|webcam) off"], () => st("power", "off")),
  // Part 6: "what do my gestures do?" says the gesture manager's summary and opens Camera → Gestures.
  E("what my hand gestures do", "what do my gestures do", [N + "what do my (gestures|hand gestures|hand signs) do", N + "(show|list) [me] my (gestures|hand gestures|hand signs)", N + "what (gestures|hand gestures) can i (use|do)"], () => st("gestures")),
  // The hands-free mouse (turned on only on purpose) and who may use gestures with more than one person in view.
  E("mouse mode on", "mouse mode on", [N + "[turn|switch] [on] [the] (mouse mode|hands free mouse|camera mouse) [on]", N + "(start|use|enable) [the] (mouse mode|hands free mouse|camera mouse)"], () => st("mouse", "on")),
  E("mouse mode off", "mouse mode off", [N + "[turn|switch] [off] [the] (mouse mode|hands free mouse|camera mouse) off", N + "(turn|switch) off [the] (mouse mode|hands free mouse|camera mouse)", N + "(stop|end|disable|exit) [the] (mouse mode|hands free mouse|camera mouse)"], () => st("mouse", "off")),
  // Hands on screen (2026-12-27): glowing hands on every monitor that grab, move, resize, minimize and close windows.
  // "Hands off" means this only while it's on (otherwise Argus's own "hands off" answers).
  E("hands on screen on", "hands on", [N + "hands on", N + "(show|put) my hands [on] [the|my] [screen|screens|monitors]", N + "[turn|switch] on (hand|hands) (on screen|control|mode)", N + "(start|use|enable) (hand|hands) (on screen|control|mode)", N + "(hand|hands) (on screen|control|mode) on"], () => st("hands", "on")),
  E("hands on screen off", "hide my hands", [N + "(hide|remove) my hands", N + "[turn|switch] off (hand|hands) (on screen|control|mode)", N + "(stop|end|disable) (hand|hands) (on screen|control|mode)", N + "(hand|hands) (on screen|control|mode) off"], () => st("hands", "off")),
  E("hands off (hands on screen)", "hands off", [N + "hands off"], () => (hsFlag.on ? st("hands", "off") : null)),
  E("set up my hands", "set up my hands", [N + "(set up|setup) my (hand|hands) [again]", N + "(redo|run|start) [the|my] hand setup"], () => st("hands", "setup")),
  E("reset my hands", "reset my hands", [N + "(reset|forget|clear) my (hand|hands) [setup]"], () => st("hands", "reset")),
  E("put the window back", "put it back", [N + "put (it|that|the window) back [where it was]", N + "undo (the|that) window [move]"], () => (meansHands(Date.now()) ? st("hands", "undo") : null)),
  E("finger mouse", "finger mouse", [N + "[turn on|start|use] [the] finger mouse [on|mode]"], () => st("mouse", "finger")),
  E("head mouse", "head mouse", [N + "[turn on|start|use] [the] head mouse [on|mode]"], () => st("mouse", "head")),
  E("guest mode on", "guest mode on", [N + "[turn|switch] [on] guest mode [on]", N + "(start|use|enable) guest mode", N + "(we have|i have) (a guest|guests|company)"], () => st("people", "guest")),
  E("only me (guest mode off)", "only me", [N + "[turn|switch] [off] guest mode off", N + "(turn|switch) off guest mode", N + "(stop|end|disable) guest mode", N + "only (me|my hands|i can use gestures)", N + "(lock|only) gestures to me"], () => st("people", "lock")),
  E("anyone can use gestures", "anyone can use gestures", [N + "(anyone|everyone|anybody) can use (gestures|the camera|hand gestures)"], () => st("people", "anyone")),
  E("face recognition for gestures", "only people i know", [N + "only people (i know|i set up|you know)", N + "use face recognition [for gestures]"], () => st("people", "recognize")),
  // The phone as the PC's camera (Camera source), and back to this PC's webcam.
  E("use my phone as the camera", "use my phone camera", [N + "(use|switch to) (my|the) phone (camera|as [the|a|my] (camera|webcam))", N + "(make|let) my phone (the|be the|my) (camera|webcam)"], () => st("source", "phone")),
  E("use this PC's camera", "use the pc camera", [N + "(use|switch to) (the|my|this) (pc|computer|desktop) (camera|webcam)", N + "(use|switch to) my webcam [again]", N + "(stop using|switch off) (my|the) phone camera"], () => st("source", "pc")),
  E("camera on", "turn on the camera", ["(turn|switch) on the (camera|webcam)", "(turn|switch) the (camera|webcam) on", "(camera|webcam) on"], () => st("power", "on")),
];

let installed = false;
/** Puts the camera phrases and the action in (once). */
export function installCameraVoice() {
  if (installed) return;
  installed = true;
  addActions(
    [{ id: "camera", describe: "Use the webcam: show-and-ask, read text, photos, scans, recordings, a call with the companion.", params: [{ name: "op", type: "text", required: true, describe: "ask|lesson|details|photo|scan|code|record|call|power|game|gestures|mouse|hands|people|source" }, { name: "arg", type: "text", required: false, describe: "details" }], risk: "safe", examples: ["what is this"], group: "Camera" }],
    [],
    (s) => (s.action === "camera" ? `Camera: ${s.args.op}` : null),
  );
  addCatalog([...CAMERA_CATALOG, ...CAMERA_GAMES]);
  // The rock paper scissors phrase goes first so it wins over the companion's spoken game while camera games are on
  // (its handler returns nothing when they're off, and the companion's phrase answers as before).
  const first = CAMERA_GAMES[0];
  const at = CATALOG.indexOf(first);
  if (at > 0) CATALOG.unshift(...CATALOG.splice(at, 1));
  // Part 5's games (trivia, hangman, tic-tac-toe…) go just before "correct the camera": after the camera games' own
  // phrases, and their word-for-word answers ahead of the camera's catch-all phrases.
  const mine = [...GAME_PHRASES, GAME_ANSWER];
  addCatalog(mine);
  for (const e of mine) CATALOG.splice(CATALOG.indexOf(e), 1);
  const corr = CATALOG.findIndex((e) => e.describe === "correct the camera");
  CATALOG.splice(corr < 0 ? CATALOG.length : corr, 0, ...mine);
  // Gestures hub: "make thumbs up pause the music", "switch gestures to gaming"… (first; only when a gesture is named).
  installGestureHubVoice();
  // The handler: registry.ts is part of the window (not loaded in the phrase tests).
  if (typeof window !== "undefined")
    void import("./registry.ts").then(({ EXTRA }) => {
      EXTRA.camera = async (a, ctx) => (await import("../camera/voiceOps")).cameraVoiceOp(String(a.op), String(a.arg ?? ""), ctx);
    }).catch(() => {});
}
