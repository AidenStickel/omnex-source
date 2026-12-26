// "Calibrate camera" for the shared calibration window (src/lib/calibrate, components/calibrate): the camera tool's
// sections and steps (lib/camera/calib/steps.ts) with their apply hooks (cameraApply.ts), the step body
// (CameraStep.tsx), and the live signals for "needs a refresh" (the camera or the light changed since, or live
// accuracy dropped). Opening it stops a running camera game; closing it gives the camera and the vision loop back.
import type { CalToolUi, ToolSignals } from "../types";
import { cameraTool } from "../../../lib/camera/calib/steps";
import { cameraApply } from "./cameraApply";
import { CameraStep } from "./CameraStep";

async function signals(): Promise<ToolSignals> {
  const [loop, seeing, smart, trend] = await Promise.all([import("../../../lib/camera/loop"), import("../../../lib/camera/track/seeing"), import("../../../lib/camera/track/smart"), import("../../../lib/camera/track/trend")]);
  const s = loop.loopSettings()?.s;
  const light = seeing.sceneNow()?.light;
  const tr = smart.smartTrend();
  // Live accuracy over the last week from confirmed answers (null until there are a few).
  const week = (prefix: string) => {
    const from = trend.dayKey(Date.now() - 6 * 86400_000);
    let n = 0;
    let ok = 0;
    for (const [k, days] of Object.entries(tr.by)) if (k.startsWith(prefix)) for (const d of days) if (d.d >= from) (n += d.n), (ok += d.ok);
    return n >= 10 ? Math.round((ok / n) * 100) : null;
  };
  const fp = `${s?.deviceId || "default"}|${light ?? "?"}`;
  return {
    sections: {
      setup: light ? { fingerprint: fp } : {},
      hands: { metric: week("sign:") },
      reach: { fingerprint: fp },
      counts: { metric: week("count:") },
      verify: { metric: week("game:") },
    },
  };
}

export async function loadCameraTool(): Promise<CalToolUi> {
  return {
    tool: cameraTool(cameraApply()),
    Body: CameraStep,
    signals,
    open: async () => {
      (await import("./session")).clearSession();
      const host = await import("../../../lib/camera/games/host");
      if (host.currentGame()) host.stopGame(true);
    },
    close: () => {
      void import("../../../lib/camera/loop").then((l) => l.want("calibrate", false));
      void import("../../../lib/camera/stream").then((s) => s.release("calibrate"));
    },
  };
}
