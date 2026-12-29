// "Turn on the camera" by voice (owner, 2026-12-27: "whenever I tell Argus to turn on camera it turns on my camera
// and tracks movement and everything"): clears a force-off and makes presence (movement), gestures and expressions
// watch whenever Omnex runs. Pure; tests in tests/ui/cameraPower.test.mjs. voiceOps.ts applies it.
import type { CameraSettings } from "./settings.ts";

/** What "turn on the camera" tracks in the background. */
export const TRACK_ON = ["presence", "gestures", "expressions"] as const;

/** The settings keys to write ("camera.when.presence" = "always"…), only those not already always on. */
export function cameraOnWrites(s: Pick<CameraSettings, "when">): [string, string][] {
  return TRACK_ON.filter((f) => s.when[f] !== "always").map((f) => [`camera.when.${f}`, "always"]);
}

export const CAMERA_ON_SAY = "Camera on. I'm tracking your movement, gestures and expressions.";
export const CAMERA_OFF_SAY = "Camera off. It stays off until you tell me to turn it on.";
