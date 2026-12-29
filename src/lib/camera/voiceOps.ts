// Camera voice commands (phrases in lib/voice/cameraCommands.ts). Show-and-ask answers are spoken; photos, scans,
// recordings and calls open the Camera page on the right tab.
import { NAVIGATE } from "../api";
import type { RunCtx, RunResult } from "../voice/registry";
import { CAMERA_RECORD, CAMERA_TAB, GAMES_PANEL } from "./events";
import { allowed, type Feature } from "./settings";
import { loadCameraSettings } from "./stream";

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
      // Argus out with "show and act" on: the answer also offers what to do with it (aware/actions.ts).
      const act = arg === "read" ? null : await import("../argus/aware/actions").catch(() => null);
      if (act && (await act.showActOn())) return { say: await act.showAndAct() };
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
    case "game": {
      const h = await import("./games/host");
      if (arg.startsWith("say:")) return h.gameHeard(arg.slice(4)) ? { say: "", quiet: true } : { say: "" };
      if (arg === "stop") {
        if (!h.currentGame()) return { say: "No game is running." };
        h.stopGame();
        return { say: "", quiet: true };
      }
      if (["save", "guess", "undo", "clear", "color", "thicker", "thinner", "chat", "notes"].includes(arg)) return { say: await h.gameCommand(arg) };
      if (arg === "scores") {
        window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "companion" }));
        window.setTimeout(() => window.dispatchEvent(new CustomEvent(GAMES_PANEL)), 400);
        return { say: "Here are your game scores and trophies." };
      }
      // Part 5's word and puzzle games don't need the camera, so they start with camera games off.
      const g0 = (await import("./games/scores")).GAMES.find((x) => x.id === arg.split(":")[0]);
      if ((!g0 || g0.cam === "need") && !need("games")) return { say: OFF("Camera games") };
      const why = await h.startGame(arg);
      return why ? { say: why } : { say: "", quiet: true };
    }
    case "calibrate": {
      // The camera calibration window (Calibrate camera), optionally one section.
      const { openCalibration } = await import("../calibrate/events");
      openCalibration("camera", arg ? [arg] : undefined);
      return { say: arg ? "Let's calibrate that. CRT Bot will show you each step." : "Let's calibrate your camera. CRT Bot will show you each step; stop any time." };
    }
    case "learn": {
      // Part 4: "no, I'm not sad" (kind:label:yes) teaches the auto-improver.
      const [kind, label, yes] = arg.split(":");
      // Part 4b: "yes" / "no, it was 4" to "Was that a 3?", and "improve the tracking".
      if (kind === "ask") return { say: (await import("./track/seeing")).answerAsk(arg.slice(4)) || "Okay!" };
      if (kind === "improve") {
        const r = await (await import("./track/learn")).improveNow();
        return { say: r ? `Done. ${r.decisions.filter((d) => d.kept).length ? "I kept what got better." : "Nothing beat what I have now, so I kept it."}` : "I'm already working on it." };
      }
      const l = await import("./track/learn");
      const ok = kind === "face" ? l.learnFace(label, yes === "1") : l.learnPose(label, yes === "1");
      return { say: ok ? (yes === "1" ? "Got it, thanks!" : "Got it, my mistake. I'll read that better.") : "Okay!" };
    }
    case "gestures": {
      // Part 6: what your hands do now (the gesture manager's summary), and the Gestures tab to change it.
      const [{ api }, cfgMod, list, smart] = await Promise.all([import("../api"), import("./gestureCfg"), import("./gestureList"), import("./track/smart")]);
      const cfg = cfgMod.decodeGestures(await api.settingsAll().catch(() => ({})), list.SIGN_IDS);
      const customs = smart.customGestures();
      const lines = list.summary(cfg, list.catalog(customs), (id) => customs.find((c) => cfgMod.customKey(c.id) === id)?.cmd ?? "");
      openTab("gestures");
      const off = s.when.gestures === "off" ? " Gestures are off right now: turn them on in Camera, Gestures." : "";
      if (!lines.length) return { say: `No gesture does anything right now.${off}` };
      return { say: `Here's what your hands do. ${lines.slice(0, 6).join(". ")}.${lines.length > 6 ? " The rest are in Camera, Gestures." : ""}${off}` };
    }
    case "ghub":
      return (await import("./hub/voiceRun")).hubVoiceOp(arg);
    case "mouse": {
      // The hands-free mouse: on (the mode in Settings), finger, head, or off.
      const c = await import("./mouse/control");
      if (arg === "off") return { say: await c.stopMouse("voice") };
      const r = await c.startMouse(arg === "finger" || arg === "head" ? arg : undefined, "voice");
      return { say: r.split(". ")[0].replace(/\.?$/, ".") };
    }
    case "hands": {
      // Hands on screen: glowing hands on every monitor that move, resize, minimize and close windows.
      const r = await import("./handscreen/run");
      if (arg === "undo") return { say: await r.undoHand() };
      // "Maximize", "half left"… for the window a hand holds (voice/handsWindowCommands.ts).
      if (arg.startsWith("snap:")) return { say: await r.snapHeldWindow(arg.slice(5) as "max" | "left" | "right" | "restore") };
      if (arg === "setup") return { say: await r.setupHands("voice") };
      // The hands on update: point and talk ("pt:click"…), gesture hints and coaching on / off.
      if (/^(pt|hints|coach):/.test(arg)) return { say: await (await import("./handsplus/voice")).handsPlusVoice(arg) };
      if (arg === "reset") return { say: r.resetHands() };
      return { say: arg === "off" ? await r.stopHandScreen("voice") : await r.startHandScreen("voice") };
    }
    case "people": {
      // More than one person: guest mode, only me (main user lock), anyone, or face recognition (once set up).
      const mode = ["guest", "lock", "anyone", "recognize"].includes(arg) ? arg : "lock";
      if (mode === "recognize" && !(await import("./people/faceId")).loadPeople().length) {
        openTab("settings:privacy");
        return { say: "Face recognition isn't set up yet. It's in Camera, Settings, Privacy and cloud." };
      }
      const [{ api }, { emit }, { CAMERA_SETTINGS_EVENT }] = await Promise.all([import("../api"), import("@tauri-apps/api/event"), import("./settings")]);
      await api.settingsSet("camera.people.mode", mode).catch(() => {});
      await emit(CAMERA_SETTINGS_EVENT, {}).catch(() => {});
      const said: Record<string, string> = { guest: "Guest mode on. When someone else shows up, I'll pause gestures and keep it down.", lock: "Okay, only you: the person closest to the camera.", anyone: "Okay, anyone in view can use gestures.", recognize: "Okay, gestures only work for people you set up." };
      return { say: said[mode] };
    }
    case "source": {
      // Camera source: the phone's camera over the live link, or this PC's webcam.
      const phone = arg === "phone";
      const [{ api }, { emit }, { CAMERA_SETTINGS_EVENT }, { reopen }] = await Promise.all([import("../api"), import("@tauri-apps/api/event"), import("./settings"), import("./stream")]);
      await api.settingsSet("device.camera.source", phone ? "phone" : "pc").catch(() => {});
      await emit(CAMERA_SETTINGS_EVENT, {}).catch(() => {});
      await reopen();
      openTab("preview");
      return { say: phone ? "Okay, I'll use your phone's camera. On the phone, open CRT Bot and tap “Use this phone as your PC's camera”." : "Okay, back to this PC's camera." };
    }
    case "power": {
      // Off by voice = force off (stays off, even tracking, until "turn on the camera"). On = clear that, make
      // movement, gestures and expressions watch whenever Omnex runs, and start now (powerPlan.ts).
      const [stream, plan] = await Promise.all([import("./stream"), import("./powerPlan")]);
      if (arg === "off") {
        stream.forceOff();
        return { say: plan.CAMERA_OFF_SAY };
      }
      stream.allowAgain();
      const [{ api }, { emit }, { CAMERA_SETTINGS_EVENT }] = await Promise.all([import("../api"), import("@tauri-apps/api/event"), import("./settings")]);
      for (const [k, v] of plan.cameraOnWrites(await loadCameraSettings())) await api.settingsSet(k, v).catch(() => {});
      await emit(CAMERA_SETTINGS_EVENT, {}).catch(() => {});
      return { say: plan.CAMERA_ON_SAY };
    }
    default:
      return { say: "The camera can't do that yet." };
  }
}
