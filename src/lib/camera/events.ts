// Camera event names (pure, tiny: the companion window imports these too).

/** Main → companion window: the camera is on or off ({ on, users }), for the camera-on light. */
export const CAMERA_STATE_EVENT = "omnex://camera-state";
/** Main → companion window: where you are ({ look: {x, y} }), head tilt ({ tilt: -1 | 0 | 1 }), or gone ({ look: null }). */
export const CAMERA_SEE_EVENT = "omnex://camera-see";
/** Window event in the main window: open a Camera page tab (detail: "preview" | "ask" | "scan" | "record" | "call" | "settings"). */
export const CAMERA_TAB = "omnex:camera-tab";
/** Window event: start or stop a recording from a voice command (detail: "start" | "stop"). */
export const CAMERA_RECORD = "omnex:camera-record";
/** Window event: show the Companion page's Games panel (scores, trophies, the daily challenge). */
export const GAMES_PANEL = "omnex:games-panel";

export interface CameraState {
  on: boolean;
  users: string[];
}

export interface CameraSee {
  look?: { x: number; y: number } | null;
  tilt?: number;
  /** Where the head points left/right (about -0.5..0.5, > 0 = turned right; Argus's "follow my attention"). */
  yaw?: number | null;
}
