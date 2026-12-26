// Camera by voice (zero tokens): "what is this?", "read this", "show me how this works", "tell me more",
// "take a photo", "scan this page", "start / stop recording", "call CRT Bot". The character's name may come
// first ("CRT Bot, what is this?"). Installed after start-up by lib/camera/boot.ts; the work runs in
// lib/camera/voiceOps.ts (loaded on first use). Tests: tests/ui/cameraCommands.test.mjs.
import { addActions, type Step } from "./commands.ts";
import { addCatalog, type CatalogEntry } from "./catalog.ts";

type Slots = Record<string, string>;
const N = "[hey] [vio|axo|axolotl|holo|crt bot|bot|companion|buddy|omnex] ";
const st = (op: string, arg = ""): Step => ({ action: "camera", args: { op, arg } });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Camera", describe, example, phrases, to });

/** Live flags from the camera settings (boot.ts keeps them in step): "read this" only takes over while show-and-ask is on. */
export const cameraVoice = { showAsk: true };

export const CAMERA_CATALOG: CatalogEntry[] = [
  E("what is this?", "what is this", [N + "(whats|what is) (this|that) [thing|object|here]", N + "what am i holding [up]", N + "what (do you see|is in my hand)", N + "can you see (this|what this is)"], () => st("ask", "what")),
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
  E("camera on", "turn on the camera", ["(turn|switch) on the (camera|webcam)", "(turn|switch) the (camera|webcam) on", "(camera|webcam) on"], () => st("power", "on")),
];

let installed = false;
/** Puts the camera phrases and the action in (once). */
export function installCameraVoice() {
  if (installed) return;
  installed = true;
  addActions(
    [{ id: "camera", describe: "Use the webcam: show-and-ask, read text, photos, scans, recordings, a call with the companion.", params: [{ name: "op", type: "text", required: true, describe: "ask|lesson|details|photo|scan|code|record|call|power" }, { name: "arg", type: "text", required: false, describe: "details" }], risk: "safe", examples: ["what is this"], group: "Camera" }],
    [],
    (s) => (s.action === "camera" ? `Camera: ${s.args.op}` : null),
  );
  addCatalog(CAMERA_CATALOG);
  // The handler: registry.ts is part of the window (not loaded in the phrase tests).
  if (typeof window !== "undefined")
    void import("./registry.ts").then(({ EXTRA }) => {
      EXTRA.camera = async (a, ctx) => (await import("../camera/voiceOps")).cameraVoiceOp(String(a.op), String(a.arg ?? ""), ctx);
    }).catch(() => {});
}
