// "Teach a new gesture" for the shared calibration window: name it and pick a command, show it about five times from
// a few distances and places (each held until it reads as itself and not as a built-in sign), then it is saved for
// the active person and mapped to the command ("sign:custom:<id>" in the sign commands). Nothing is synced.
import type { CalToolUi } from "../types";
import type { ApplyInput, ApplyResult } from "../../../lib/calibrate/types";
import { gestureFrom, gestureLine, gestureTool } from "../../../lib/camera/calib/gesture";
import { CameraStep } from "./CameraStep";

async function apply(input: ApplyInput): Promise<ApplyResult> {
  const { gesture, why } = gestureFrom(input.all, Date.now());
  if (!gesture) return { improvements: [{ section: "gesture", label: "New gesture", before: null, after: null, unit: "", kept: false, note: why }] };
  const [smart, seeing, api, cam, plus] = await Promise.all([import("../../../lib/camera/track/smart"), import("../../../lib/camera/track/seeing"), import("../../../lib/api"), import("../../camera/useCamera"), import("../../../lib/camera/plus")]);
  smart.saveCustom(gesture);
  seeing.resetCustomReader();
  const p = plus.decodePlus(await api.api.settingsAll().catch(() => ({})));
  if (gesture.cmd) {
    let map: Record<string, string> = {};
    try {
      map = JSON.parse(p.signMap || "{}") as Record<string, string>;
    } catch {
      map = {};
    }
    await cam.setCamera("signMap", JSON.stringify({ ...map, [`sign:custom:${gesture.id}`]: gesture.cmd }));
    // A command you just picked should run: "a few" becomes "many + custom" (off stays off).
    if (p.signCmds === "few") await cam.setCamera("signCmds", "many");
  }
  return { improvements: [gestureLine(gesture, p.signCmds !== "off")], metric: null };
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
