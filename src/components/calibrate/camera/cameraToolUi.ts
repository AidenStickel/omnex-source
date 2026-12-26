// "Calibrate camera" for the shared calibration window (src/lib/calibrate, components/calibrate): the camera tool's
// sections and steps (lib/camera/calib/steps.ts) with their apply hooks (cameraApply.ts), the step body
// (CameraStep.tsx), and the live signals for "needs a refresh" (the camera or the light changed since, or live
// accuracy dropped, or a big Omnex update). Calibration limits fix 7: every chapter is watched (driftSignals).
// Opening it stops a running camera game; closing it gives the camera and the vision loop back.
import type { CalToolUi, ToolSignals } from "../types";
import { cameraTool, driftSignals } from "../../../lib/camera/calib/steps";
import { cameraApply } from "./cameraApply";
import { CameraStep } from "./CameraStep";

async function signals(): Promise<ToolSignals> {
  const [loop, seeing, smart, trend, app] = await Promise.all([import("../../../lib/camera/loop"), import("../../../lib/camera/track/seeing"), import("../../../lib/camera/track/smart"), import("../../../lib/camera/track/trend"), import("@tauri-apps/api/app")]);
  const s = loop.loopSettings()?.s;
  const light = seeing.sceneNow()?.light;
  const tr = smart.smartTrend();
  const from = trend.dayKey(Date.now() - 6 * 86400_000);
  // Live accuracy over the last week from confirmed answers, per trend key.
  const days: Record<string, { n: number; ok: number }> = {};
  for (const [k, list] of Object.entries(tr.by)) for (const d of list) if (d.d >= from) days[k] = { n: (days[k]?.n ?? 0) + d.n, ok: (days[k]?.ok ?? 0) + d.ok };
  return { version: await app.getVersion().catch(() => undefined), sections: driftSignals(days, light ? `${s?.deviceId || "default"}|${light}` : null) };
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
