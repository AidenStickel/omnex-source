// Camera: started a few seconds after Omnex opens (App.tsx, one dynamic import). Puts in the camera voice
// commands and starts the background vision loop when a feature may watch "whenever Omnex runs" (presence,
// gestures, expressions, noticing a held-up object). Re-applies when the camera settings change. Fully closing
// Omnex stops the camera (the window and its stream go away). Force camera off keeps everything stopped.
import { listen } from "@tauri-apps/api/event";
import { installCameraVoice, cameraVoice } from "../voice/cameraCommands";
import { backgroundFeatures, allowed, CAMERA_SETTINGS_EVENT } from "./settings";
import { forcedOff, loadCameraSettings } from "./stream";
import { CMD_EVENT } from "../companion/events";
import { GAME_OP } from "./games/card";

let booted = false;
let loopUsed = false;

async function apply() {
  const s = await loadCameraSettings();
  cameraVoice.showAsk = allowed(s, "showAsk", false);
  cameraVoice.games = allowed(s, "games", false) && !forcedOff();
  const bg = backgroundFeatures(s).filter((f) => f === "presence" || f === "gestures" || f === "expressions" || (f === "showAsk" && s.noticeHeld));
  if (!bg.length && !loopUsed) return;
  loopUsed = true;
  const loop = await import("./loop");
  await loop.want("background", bg.length > 0 && !forcedOff());
}

export async function bootCamera() {
  if (booted) return;
  booted = true;
  // Ready on open (owner, 2026-12-27): Argus out, voice listening, camera tracking and the boot checklist.
  void import("../startup/ready").then((m) => m.bootReady()).catch(() => {});
  // Tune everything: the camera's reactions and games read the owner's values (tune.ts), kept live here.
  void import("../companion/tuneLive").then((m) => m.startTuneLive()).catch(() => {});
  // Part 4: the auto-improver's nightly retune when the PC is idle (the setting decides whether it runs).
  void import("./track/learn").then((m) => m.startNightly()).catch(() => {});
  // Calibration profiles: the camera's learned data follows the active person ("it's Sam").
  void import("./track/personSync").then((m) => m.startPersonSync()).catch(() => {});
  // Advanced calibration: the daily "next chapter" suggestion (only with "when it would help" reminders).
  window.setTimeout(() => void import("../../components/calibrate/camera/cameraDrift").then((m) => m.nextChapterNudge()).catch(() => {}), 240_000);
  installCameraVoice();
  // Smart gloves: the glove runtime and "calibrate my gloves" (only does anything with gloves on).
  void import("../gloves/boot").then((m) => m.bootGloves()).catch(() => {});
  await apply().catch(() => {});
  void listen(CAMERA_SETTINGS_EVENT, () => void apply().catch(() => {}));
  // Gestures hub: the quick menu from Ctrl+Alt+G anywhere in this window, or the companion's Gestures button (which
  // brings this window up first).
  window.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey && e.key.toLowerCase() === "g")) return;
    e.preventDefault();
    void import("./hub/quick").then((m) => (m.quickOpen() ? m.closeQuickMenu() : m.openQuickMenu())).catch(() => {});
  });
  // Part 3: the Companion's Games entry in its right-click menu and the game card's Stop button.
  void listen<{ op: string; text?: string }>(CMD_EVENT, (e) => {
    if (e.payload?.op === "gestures") {
      void import("@tauri-apps/api/core").then(({ invoke }) => invoke("app_show_main", {})).catch(() => {});
      void import("./hub/quick").then((m) => m.openQuickMenu()).catch(() => {});
      return;
    }
    if (e.payload?.op !== "camgame") return;
    const t = e.payload.text ?? "";
    // Part 5: a click on the companion window's game card goes to the running game.
    if (t.startsWith("op:")) return void window.dispatchEvent(new CustomEvent(GAME_OP, { detail: t.slice(3) }));
    void import("./games/host")
      .then(async (m) => {
        if (t === "stop") return m.stopGame();
        const why = await m.startGame(t);
        if (why) m.notice(why);
      })
      .catch(() => {});
  });
}
