// Hands on: runs what a hands on gesture is set to do (main window; loaded with hands on). Keys go straight to the app
// in front through handscreen_input's "keys:" word (also over Omnex; voice control's press-keys is the fallback),
// "app:<name>" opens an app like saying "open <name>", "say:" runs a voice command (Argus commands too), "macro:" runs
// its steps in order, media and volume use the PC's own keys, and any other built-in goes to the camera's action
// runner (actions.ts).
import { invoke } from "@tauri-apps/api/core";
import { macroSteps } from "../gestureCfg";

const pc = (kind: string, args: Record<string, string>) => invoke("pc_action", { kind, args, confirmed: true });
const voice = async (text: string) => (await (await import("../../companion/cmdKit")).voiceCtl()).handleTyped(text);

/** Presses a key combo in the app in front. */
export async function pressKeys(keys: string): Promise<void> {
  await invoke("handscreen_input", { op: `keys:${keys}`, x: -1, y: -1 }).catch(() => pc("press_keys", { keys }));
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runHandsAction(a: string): Promise<void> {
  if (!a || a === "none") return;
  if (a.startsWith("key:")) return pressKeys(a.slice(4));
  if (a.startsWith("say:")) return void (await voice(a.slice(4)).catch(() => {}));
  if (a.startsWith("app:")) return void (await voice(`open ${a.slice(4)}`).catch(() => {}));
  if (a.startsWith("macro:")) {
    for (const step of macroSteps(a)) {
      if (step.startsWith("wait:")) await wait(Math.min(5000, Number(step.slice(5)) || 0));
      else {
        await runHandsAction(step);
        await wait(120);
      }
    }
    return;
  }
  switch (a) {
    case "pauseMedia":
      return void pc("media", { op: "pause" }).catch(() => {});
    case "nextSong":
      return void pc("media", { op: "next" }).catch(() => {});
    case "previousSong":
      return void pc("media", { op: "previous" }).catch(() => {});
    case "volumeUp":
    case "volumeDown":
    case "mute":
      return void pc("volume", { op: a === "volumeUp" ? "up" : a === "volumeDown" ? "down" : "mute" }).catch(() => {});
    case "nextWindow":
      return pressKeys("alt+tab");
    case "showDesktop":
      return void pc("show_desktop", {}).catch(() => {});
  }
  const [{ runAction }, { loadCameraSettings }] = await Promise.all([import("../actions"), import("../stream")]);
  await runAction(a, await loadCameraSettings());
}
