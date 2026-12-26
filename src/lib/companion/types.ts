// Companion sprite engine: shared types. Characters are palette-indexed pixel grids (one character per pixel,
// "." = clear) drawn by hand in src/lib/companion/chars/. A rig turns a state and the time into a pose:
// layers in sprite space (origin at the character's foot, y up is negative) plus pixel effects.

/** Rows of pixels; every row has the same length. One character = one palette entry, "." = clear. */
export type Grid = readonly string[];

/** Character → colour ("#rrggbb" or "#rrggbbaa"). */
export type Palette = Readonly<Record<string, string>>;

/** A palette ready for drawing: char code → packed RGBA (little-endian ABGR), 0 = clear. */
export interface Ink {
  readonly table: Uint32Array;
}

export type StateId =
  | "idle" | "listening" | "thinking" | "talking" | "waving" | "pointing"
  | "yawn" | "sleeping" | "wake"
  | "happy" | "worried" | "surprised" | "sorry" | "excited" | "dizzy" | "annoyed"
  | "moving" | "drag" | "drop" | "thrown" | "poke" | "pet" | "watch"
  | "rare1" | "rare2" | "rare3";

/** One part placed in sprite space (x, y = its top-left; the foot is 0,0). */
export interface Layer {
  g: Grid;
  x: number;
  y: number;
  ink: Ink;
  flip?: boolean;
}

/** Moves the whole body: offset, squash/stretch (around the foot) and rotation (around `pivot`). */
export interface BodyMove {
  dx: number;
  dy: number;
  sx: number;
  sy: number;
  rot: number;
  pivot?: { x: number; y: number };
}

export interface Pose {
  layers: Layer[];
  body: BodyMove;
  /** Effects in the same space as the foot (not squashed or turned): beam, Zzz, hearts, dots… */
  fx: Layer[];
}

/** What the rig knows each frame. Times are already snapped to the frame clock. */
export interface RigIn {
  state: StateId;
  /** ms since this state started. */
  t: number;
  /** ms since the companion started (for blinks, breathing). */
  clock: number;
  /** Voice level 0..1 (listening: the mic; talking: the speech). */
  level: number;
  /** Where to look, -1..1 each way (the mouse or what it points at). */
  look: { x: number; y: number };
  /** Direction to point at (unit vector, screen coordinates: y down). */
  aim: { x: number; y: number };
  /** Horizontal speed in px/s (moving, dragging). */
  vx: number;
  vy: number;
  /** 1 = facing right, -1 = left. */
  facing: 1 | -1;
  /** Face while talking, from what it says. */
  mood: Mood;
  /** ms since the last gesture word while talking (-1 = none) and which gesture. */
  gestureT: number;
  gesture: Gesture;
  /** On a surface (floor, window edge) rather than in the air. */
  grounded: boolean;
}

export type Mood = "neutral" | "happy" | "sorry" | "curious" | "excited";
export type Gesture = "none" | "point" | "wave" | "nod" | "bounce";

export interface CharacterDef {
  id: CharacterId;
  name: string;
  /** Spoken names that wake it ("Hey Vio"). */
  wakeNames: string[];
  /** Floats (Vio, Holo Cube, Axolotl swims) or walks (CRT Bot). */
  floats: boolean;
  /** Travel speed in px/s at size 96. */
  speed: number;
  /** Rough sprite box for layout (base pixels). */
  box: { w: number; h: number };
  /** One-shot lengths that differ from the defaults (ms). */
  durations?: Partial<Record<StateId, number>>;
  rig: (i: RigIn) => Pose;
  /** Every grid it uses, for the data checks. */
  grids: () => Record<string, Grid>;
  palette: Palette;
}

export type CharacterId = "vio" | "axolotl" | "cube" | "crt";
