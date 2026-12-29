// What the vision loop hands the modules that listen to it (reactions, moves): its current settings, the live view
// and its video. Passed in when they start, so they never import the loop back (no import cycle between chunks).
import type { CameraSettings } from "./settings";
import type { CameraPlus } from "./plus";
import type { GestureCfg } from "./gestureCfg";
import type { Live } from "./loop";

export interface LoopNow {
  s: CameraSettings;
  plus: CameraPlus;
  /** Part 6: the gesture manager's settings. */
  g: GestureCfg;
  f: { presence: boolean; gestures: boolean; expressions: boolean; held: boolean; mesh: boolean; hands: boolean; pose: boolean; game: boolean; call: boolean; page: boolean };
}

export interface LoopLink {
  settings: () => LoopNow | null;
  live: () => Live;
  video: () => HTMLVideoElement | null;
}
