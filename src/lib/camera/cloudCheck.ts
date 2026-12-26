// Camera gap 1 (window side): a cloud vision model double-checks an unsure presence, gesture or expression reading,
// only when that feature is set to "Cloud allowed" and at most once every 30 s. Everything else stays local.
import { invoke } from "@tauri-apps/api/core";
import { checkQuestion, CloudGate, doubleCheckOk, yesNo } from "./cloudGate";
import { grab, jpegBase64 } from "./frame";
import type { Gesture } from "./gestures";
import type { Feature, Where } from "./settings";

const gate = new CloudGate(30000);

async function ask(feature: Feature, video: HTMLVideoElement | null, where: Where, question: string): Promise<string | null> {
  if (!video || !doubleCheckOk(where) || !gate.take(Date.now())) return null;
  try {
    const r = await invoke<{ answer: string }>("camera_cloud_look", { feature, question, imageBase64: jpegBase64(grab(video, 640), 0.8), asked: false });
    return r.answer;
  } catch {
    return null;
  }
}

/** Is someone there after all? (`feature` is "presence", or "calls" during a call.) */
export async function checkPresence(video: HTMLVideoElement | null, where: Where, feature: Feature = "presence"): Promise<boolean> {
  return yesNo((await ask(feature, video, where, checkQuestion("person", ""))) ?? "") === true;
}

const GESTURES: [RegExp, Gesture][] = [
  [/thumbs? up/, "thumbsUp"],
  [/thumbs? down/, "thumbsDown"],
  [/open palm|stop/, "stop"],
  [/point(ing)? left/, "pointLeft"],
  [/point(ing)? right/, "pointRight"],
];

/** Which gesture a vague hand shows, or null. */
export async function checkGesture(video: HTMLVideoElement | null, where: Where, feature: Feature = "gestures"): Promise<Gesture | null> {
  const a = (await ask(feature, video, where, "Which hand gesture is the person in this webcam picture making? Answer with exactly one of: thumbs up, thumbs down, open palm, pointing left, pointing right, none.")) ?? "";
  const t = a.toLowerCase();
  return GESTURES.find(([re]) => re.test(t))?.[1] ?? null;
}

/** Does the face really show this expression? */
export async function checkExpr(video: HTMLVideoElement | null, where: Where, label: string, feature: Feature = "expressions"): Promise<boolean> {
  return yesNo((await ask(feature, video, where, checkQuestion("expr", label))) ?? "") === true;
}
