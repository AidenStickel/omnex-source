// Camera voice commands (phrases in lib/voice/cameraCommands.ts). Show-and-ask answers are spoken; photos, scans,
// recordings and calls open the Camera page on the right tab.
import { NAVIGATE } from "../api";
import type { RunCtx, RunResult } from "../voice/registry";
import { CAMERA_RECORD, CAMERA_TAB } from "./events";
import { allowed, type Feature } from "./settings";
import { loadCameraSettings, stopAll } from "./stream";

const openTab = (tab: string, then?: () => void) => {
  window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "camera" }));
  // The page may need a moment to load before it hears the tab change.
  window.setTimeout(() => {
    window.dispatchEvent(new CustomEvent(CAMERA_TAB, { detail: tab }));
    then?.();
  }, 400);
};

const OFF = (what: string) => `${what} is off. Turn it on in Camera, Settings.`;

export async function cameraVoiceOp(op: string, arg: string, _ctx?: RunCtx): Promise<RunResult> {
  const s = await loadCameraSettings();
  const need = (f: Feature) => allowed(s, f, false);
  const ask = () => import("./showAsk");
  switch (op) {
    case "ask": {
      if (!need("showAsk")) return { say: OFF("Show-and-ask") };
      const r = await (await ask()).askCamera(arg === "read" ? "read" : "what");
      return { say: r.error ?? (r.answer || "I couldn't make that out.") };
    }
    case "lesson":
      if (!need("showAsk")) return { say: OFF("Show-and-ask") };
      return { say: await (await ask()).lessonFor() };
    case "details": {
      const a = await ask();
      if (!a.detailsWaiting()) return { say: "There's nothing waiting for details. Ask me “what is this?” first." };
      await a.moreDetails();
      return { say: "", quiet: true };
    }
    case "photo":
      if (!need("record")) return { say: OFF("Photos") };
      openTab("record", () => window.dispatchEvent(new CustomEvent(CAMERA_RECORD, { detail: "photo" })));
      return { say: "Say cheese!" };
    case "scan":
    case "code":
      if (!need("scan")) return { say: OFF("Scanning") };
      openTab("scan", () => window.dispatchEvent(new CustomEvent(CAMERA_RECORD, { detail: op === "code" ? "code" : "scan" })));
      return { say: op === "code" ? "Hold the code up to the camera." : "Hold the page up to the camera." };
    case "record":
      if (!need("record")) return { say: OFF("Recording") };
      openTab("record", () => window.dispatchEvent(new CustomEvent(CAMERA_RECORD, { detail: arg === "stop" ? "stop" : "start" })));
      return { say: arg === "stop" ? "Stopping the recording." : "Recording." };
    case "call":
      if (!need("calls")) return { say: OFF("Calls") };
      openTab("call");
      return { say: "Calling! I can see you now." };
    case "power":
      if (arg === "off") {
        stopAll();
        return { say: "Camera off." };
      }
      openTab("preview");
      return { say: "Camera on." };
    default:
      return { say: "The camera can't do that yet." };
  }
}
