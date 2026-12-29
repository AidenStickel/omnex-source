// Show-and-ask: hold something up and ask "what is this?" or "read this". The picture goes to the local vision
// model in the Eyes slot (senses_look, src-tauri/src/senses.rs). Gap 1: a cloud vision model (camera_cloud_look)
// only as the feature's setting allows: "Local + cloud when I ask" offers a cloud button, "Cloud allowed" uses it by
// itself when the local model can't answer. Scanning and recording use the same path with their own setting. Answers are short with "Want details?" by
// default (a setting); "show me how this works" names the object and hands it to the companion to explain
// (narrated lessons arrive with Companion Part 2).
import { invoke } from "@tauri-apps/api/core";
import { bubble, voiceCtl } from "../companion/cmdKit";
import { jpegBase64, snapPicture } from "./frame";
import { allowed, cloudOk, FEATURE_LABEL, type Detail, type Feature } from "./settings";
import { lookRoute } from "./cloudGate";
import { objectName, promptFor, withDetailsOffer, type AskMode } from "./askText";
import { loadCameraSettings } from "./stream";

export type { AskMode };

export interface AskResult {
  question: string;
  answer: string;
  model: string;
  ms: number;
  /** The picture (JPEG base64), shown beside the answer. */
  picture: string;
  /** A cloud AI may look at this picture (the setting allows it): the page offers "Copy for AI Chat". */
  cloud: boolean;
  /** "Local + cloud when I ask": the local model couldn't answer; a cloud AI may try if you press the button. */
  cloudOffer?: boolean;
  via?: "local" | "cloud";
  error?: string;
}

let pending: { kind: "details" | "look"; picture?: string; until: number } | null = null;
const history: AskResult[] = [];
const listeners = new Set<(h: AskResult[]) => void>();
export const askHistory = () => history;
export function onAsk(f: (h: AskResult[]) => void): () => void {
  listeners.add(f);
  return () => void listeners.delete(f);
}
const push = (r: AskResult) => {
  history.unshift(r);
  history.splice(12);
  listeners.forEach((f) => f([...history]));
};

/** True while "Want details?" (or "want me to look?") waits for a yes. */
export const detailsWaiting = () => !!pending && Date.now() < pending.until;
/** The camera noticed something held up and offered to look. */
export function offerLook() {
  pending = { kind: "look", until: Date.now() + 30000 };
}

/** Takes a picture (or uses `picture`) and asks the local vision model. Never throws: errors come back in the result. */
const errOf = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : String(e));
type Look = { answer: string; model: string; ms: number };

/** Takes a picture (or uses `picture`) and asks the local vision model, and a cloud one only as the feature's
 *  setting allows. `feature` = "showAsk" (default), "scan" or "record"; `askCloud` = the owner asked for the cloud. */
export async function askCamera(mode: AskMode, opts: { custom?: string; picture?: string; detail?: Detail; feature?: Feature; askCloud?: boolean } = {}): Promise<AskResult> {
  const s = await loadCameraSettings();
  const feature = opts.feature ?? "showAsk";
  const detail = opts.detail ?? s.detail;
  const question = promptFor(mode, detail, opts.custom);
  const cloud = cloudOk(s, feature, true);
  const where = s.where[feature];
  if (!allowed(s, feature, false)) return { question, answer: "", model: "", ms: 0, picture: "", cloud, error: `${FEATURE_LABEL[feature]} is off. Turn it on in Camera → Settings.` };
  let picture = opts.picture ?? "";
  const asked = !!opts.askCloud;
  const viaCloud = () => invoke<Look>("camera_cloud_look", { feature, question, imageBase64: picture, asked });
  let r: Look | null = null;
  let via: "local" | "cloud" = "local";
  let error = "";
  try {
    if (!picture) picture = jpegBase64(await snapPicture("show-and-ask"));
    if (lookRoute(where, asked, false) === "cloud") {
      via = "cloud";
      r = await viaCloud();
    } else {
      try {
        r = await invoke<Look>("senses_look", { question, imageBase64: picture, mediaType: "image/jpeg", modelKey: null });
      } catch (e) {
        error = errOf(e);
        if (lookRoute(where, asked, true) === "cloud") {
          via = "cloud";
          r = await viaCloud();
          error = "";
        }
      }
    }
  } catch (e) {
    error = errOf(e);
  }
  if (!r) {
    const out: AskResult = { question, answer: "", model: "", ms: 0, picture, cloud, cloudOffer: where === "ask" && !asked && !!picture, error: error || "The camera couldn't answer." };
    push(out);
    return out;
  }
  const answer = withDetailsOffer(r.answer, mode, detail);
  pending = feature === "showAsk" && mode === "what" && detail === "short" ? { kind: "details", picture, until: Date.now() + 90000 } : null;
  const out: AskResult = { question, answer, model: via === "cloud" ? `${r.model} (cloud)` : r.model, ms: r.ms, picture, cloud, via };
  push(out);
  return out;
}

async function sayIt(text: string) {
  bubble(text);
  await (await voiceCtl()).speak(text).catch(() => {});
}

/** "Tell me more" / thumbs up after "Want details?" (or after "want me to look?"). */
export async function moreDetails(): Promise<string> {
  const p = detailsWaiting() ? pending : null;
  pending = null;
  if (!p) return "";
  // Argus out with "show and act" on: the look also offers what to do with the thing held up.
  const act = p.kind === "look" ? await import("../argus/aware/actions").catch(() => null) : null;
  if (act && (await act.showActOn())) {
    const t = await act.showAndAct();
    await sayIt(t);
    return t;
  }
  const r = p.kind === "look" ? await askCamera("what") : await askCamera("what", { picture: p.picture, detail: "full" });
  const text = r.error ?? r.answer;
  await sayIt(text);
  return text;
}

/** "Show me how this works": names the object, then a wiki lesson on it (lessons/wiki.ts), else the AI explains it. */
export async function lessonFor(): Promise<string> {
  const r = await askCamera("lesson");
  if (r.error) return r.error;
  const name = objectName(r.answer);
  if (!name) return "I couldn't tell what that is. Hold it a little closer and try again.";
  // Lessons: a short lesson with a quiz from your offline wikis when they have it, else the AI explains.
  const why = await import("../companion/lessons/wiki").then((m) => m.teach(name)).catch(() => "x");
  if (!why) return `That looks like a ${name}. Here's a short lesson.`;
  const ctl = await voiceCtl();
  window.setTimeout(() => void ctl.handleTyped(`Explain simply, in a few short steps, how a ${name} works.`), 2500);
  return `That looks like a ${name}. Here's a quick explanation.`;
}

/** Copies the picture so it can be pasted into AI Chat (Ctrl+V), when the setting allows a cloud AI. */
export async function copyPicture(picture: string): Promise<void> {
  const bin = atob(picture);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  // The clipboard takes PNG pictures; re-encode the JPEG.
  const img = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  c.getContext("2d")?.drawImage(img, 0, 0);
  const png = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
  if (!png) throw new Error("The picture is empty.");
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}
