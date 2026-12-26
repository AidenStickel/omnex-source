// Camera: what the companion does with what the camera sees. Greets you when you sit down (it wakes, waves and
// says hi), mirrors you playfully (waves back, smiles back), and runs gestures: wave = wake / hi, thumbs up / down
// = yes / no to its question (or like / dislike the answer), open palm = stop talking (or pause media),
// point / swipe = next / back in a tour, else skip / previous song. Part 2: what a thumbs up / down rates is a
// setting (a waiting question first; then the last AI answer, the playing song or his current move).
import { invoke } from "@tauri-apps/api/core";
import { bubble, tell, voiceCtl } from "../companion/cmdKit";
import { live as companion } from "../companion/live";
import type { Gesture } from "./gestures";
import { hello } from "./meaning";
import { handAction, route } from "./gestureRun";
import type { GestureCfg } from "./gestureCfg";
import type { CameraSettings } from "./settings";
import { DEFAULT_PLUS, type CameraPlus } from "./plus";
import { thumbTarget } from "./reactPlan";
import { botAnim, botLine, nowPlaying } from "./botKit";
import { guestTalk } from "../companion/talk";
import { memNote } from "../companion/memBus";

async function speak(text: string) {
  bubble(text);
  await (await voiceCtl()).speak(text).catch(() => {});
}

/** You sat down: it wakes up, waves and says hi (only while the companion is on). With face recognition it may say
 *  your name; with a guest here (guest mode) it only waves. */
export async function greet(name = "") {
  if (!companion.on) return;
  tell("wake");
  tell("play", "waving", 300);
  if (guestTalk()) return;
  const hi = hello();
  const base = name ? `${hi.replace(/[.!?]+$/, "")}, ${name}!` : hi;
  // Memory of you: "You're early today!", "Want your usual lo-fi?" or a moment (memory/learn.ts).
  const extra = await import("../companion/memory/learn").then((m) => m.memGreeting()).catch(() => "");
  await speak(extra ? `${base} ${extra}` : base);
}

/** You left: nothing happens on purpose (owner: arrive only, no pause or lock). */
export function left() {}

export function smiledBack() {
  if (companion.on) tell("play", "happy");
}

const tourOpen = () => !!document.querySelector(".tour[role=dialog]");
const key = (k: string) => window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
const media = (op: string) => invoke("pc_action", { kind: "media", args: { op }, confirmed: true }).catch(() => {});

/** Songs you rated with a thumb (this PC only). */
export const SONGS_KEY = "omnex.camera.songs";
function rateSong(title: string, like: boolean) {
  try {
    const o = JSON.parse(localStorage.getItem(SONGS_KEY) ?? "{}") as { liked?: string[]; disliked?: string[] };
    const k = like ? "liked" : "disliked";
    o[k] = [title, ...(o[k] ?? []).filter((t) => t !== title)].slice(0, 200);
    localStorage.setItem(SONGS_KEY, JSON.stringify(o));
    if (like) memNote({ kind: "song", title, liked: true, at: Date.now() });
  } catch {
    // private mode
  }
}

/** Thumbs up / down on whatever the setting says it rates. Returns false when it fell through to the old meaning. */
async function thumbs(up: boolean, px: CameraPlus, details: boolean, phaseAsking: boolean): Promise<boolean> {
  const title = px.thumbs === "song" || px.thumbs === "context" ? await nowPlaying() : "";
  const { chatStatus } = await import("../voice/registry");
  const st = px.thumbs === "answer" || px.thumbs === "context" ? await chatStatus() : null;
  // "Depends on context" rates an answer while a chat with answers is on screen.
  const chatOnScreen = !!document.querySelector('[aria-label="Thumbs up"]');
  const target = thumbTarget(px.thumbs, { asking: phaseAsking, details, music: !!title, answerAgoMs: st?.lastId && chatOnScreen ? 0 : Infinity });
  if (target === "song") {
    if (!title) return void (await botLine("Nothing's playing right now.", "bubble")), true;
    rateSong(title, up);
    botAnim(up ? "thumbsup" : "shakeno", up ? "happy" : "sorry");
    if (!up) void media("next");
    await botLine(up ? `Saved “${title}” to songs you like.` : "Skipping that one.", "bubble");
    return true;
  }
  if (target === "answer") {
    if (!st?.lastId) return void (await botLine("There's no AI answer to rate yet.", "bubble")), true;
    await invoke("score_vote", { runId: st.lastId, vote: up ? 1 : -1 }).catch(() => {});
    botAnim(up ? "thumbsup" : "shrug", up ? "happy" : "sorry");
    await botLine(up ? "Noted: good answer." : "Noted: not a great answer.", "bubble");
    return true;
  }
  return false;
}

/** Part 6: a hand gesture runs what the gesture manager says (off = nothing, Try-it = nothing, only reported). */
export async function gesture(g: Gesture, s: CameraSettings, px: CameraPlus = DEFAULT_PLUS, cfg: GestureCfg = { items: {} }) {
  const ctl = await voiceCtl();
  const { isSpeaking } = await import("../voice/v3/speechMeter");
  const ask = await import("./showAsk");
  // A lesson's quiz question counts as a question: thumbs answer true / false (lessons/wiki.ts).
  const m = handAction(cfg, g, { phase: companion.quiz && companion.quizGest ? "ask" : ctl.ui.phase, speaking: isSpeaking(), tour: tourOpen(), details: ask.detailsWaiting() });
  route(g, m, (a) => void runAction(a, s, px));
}

/** Runs a gesture's action: a meaning keyword (meaning.ts, or a built-in action picked in the gesture manager) or
 *  "say:<text>", run as if typed to voice control. Signs and moves use it too (moves.ts). */
export async function runAction(m: string, s: CameraSettings, px: CameraPlus = DEFAULT_PLUS) {
  const ctl = await voiceCtl();
  const on = companion.on;
  if (m.startsWith("say:")) return void ctl.handleTyped(m.slice(4)).catch(() => {});
  switch (m) {
    case "wake":
      if (on) {
        tell("wake");
        if (s.mirror) tell("play", "waving");
      }
      void ctl.listen();
      break;
    case "yes":
    case "no":
      void ctl.handleTyped(m);
      if (on) tell("anim", m === "yes" ? "thumbsup|happy" : "shrug|sorry");
      break;
    case "details":
      void (await import("./showAsk")).moreDetails();
      break;
    case "like":
    case "dislike":
      if (await thumbs(m === "like", px, false, false)) break;
      if (on) tell(m === "like" ? "goodjob" : "bad");
      break;
    case "stopTalking":
      ctl.escape();
      break;
    case "pauseMedia":
      void media("pause");
      break;
    case "tourNext":
      key("ArrowRight");
      break;
    case "tourBack":
      key("ArrowLeft");
      break;
    case "nextSong":
      void media("next");
      break;
    case "previousSong":
      void media("previous");
      break;
    case "mouseMode":
      void import("./mouse/control").then((c) => c.toggleMouse("action"));
      break;
  }
}

/** You're holding something up: it offers to look (a thumbs up or "what is this?" says yes). */
export async function noticedHeld() {
  const ask = await import("./showAsk");
  ask.offerLook();
  if (companion.on) {
    tell("anim", "binoculars|pointing");
    await speak("Want me to look at what you're holding? Give me a thumbs up.");
  }
}
