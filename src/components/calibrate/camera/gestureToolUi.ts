// "Teach a new gesture" for the shared calibration window: name it and pick a command, show it about five times from
// a few distances and places (each held until it reads as itself and not as a built-in sign), then it is saved for
// the active person and turned on in Camera → Gestures, where it runs its command. Nothing is synced.
import type { CalToolUi } from "../types";
import type { ApplyInput, ApplyResult } from "../../../lib/calibrate/types";
import { gestureFrom, gestureLine, gestureTool } from "../../../lib/camera/calib/gesture";
import { CameraStep } from "./CameraStep";

async function apply(input: ApplyInput): Promise<ApplyResult> {
  const { gesture, why } = gestureFrom(input.all, Date.now());
  if (!gesture) return { improvements: [{ section: "gesture", label: "New gesture", before: null, after: null, unit: "", kept: false, note: why }] };
  const [smart, seeing, api, cam, cfgMod, list] = await Promise.all([
    import("../../../lib/camera/track/smart"),
    import("../../../lib/camera/track/seeing"),
    import("../../../lib/api"),
    import("../../camera/useCamera"),
    import("../../../lib/camera/gestureCfg"),
    import("../../../lib/camera/gestureList"),
  ]);
  smart.saveCustom(gesture);
  seeing.resetCustomReader();
  // Part 6: a gesture you just taught is on in the gesture manager and runs its own command (change it in Camera →
  // Gestures). The old sign-command settings migrate into the manager on the way.
  const cfg = cfgMod.decodeGestures(await api.api.settingsAll().catch(() => ({})), list.SIGN_IDS);
  await cam.setCamera(cfgMod.GESTURES_SETTING, cfgMod.encodeGestures(cfgMod.taught(cfg, gesture.id)));
  return { improvements: [gestureLine(gesture, true)], metric: null };
}

export async function loadGestureTool(): Promise<CalToolUi> {
  return {
    tool: gestureTool(apply),
    Body: CameraStep,
    open: async () => (await import("./session")).clearSession(),
    close: () => {
      void import("../../../lib/camera/loop").then((l) => l.want("calibrate", false));
      void import("../../../lib/camera/stream").then((s) => s.release("calibrate"));
    },
  };
}
