// Calibration framework: the tools, each loaded only when its window opens. Add a tool with one line here
// (see types.ts). A loader returns the tool's definition plus its step body and live checks
// (components/calibrate/types.ts CalToolUi).
import type { CalToolUi } from "../../components/calibrate/types";

export const TOOL_LOADERS: Record<string, () => Promise<CalToolUi>> = {
  voice: () => import("../../components/calibrate/voice/voiceToolUi").then((m) => m.loadVoiceTool()),
  camera: () => import("../../components/calibrate/camera/cameraToolUi").then((m) => m.loadCameraTool()),
  gesture: () => import("../../components/calibrate/camera/gestureToolUi").then((m) => m.loadGestureTool()),
};

export const TOOL_TITLES: Record<string, string> = { voice: "Calibrate voice & commands", camera: "Calibrate camera", gesture: "Teach a new gesture" };
