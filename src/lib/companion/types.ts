// Companion sprite engine: shared types. Characters are palette-indexed pixel grids (one character per pixel,
// "." = clear) drawn by hand in src/lib/companion/chars/. A rig turns a state and the time into a pose:
// layers in sprite space (origin at the character's foot, y up is negative) plus pixel effects.
import type { EmoReactId, EmotionId } from "./emotions.ts";
import type { GenAnimId } from "./moreAnims.ts";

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
  | "rare1" | "rare2" | "rare3"
  | AnimId;

/**
 * Extra animations (CRT Bot draws all 112: 30 everyday ones, 33 camera ones for expression reactions and camera
 * games, 29 emotion reactions and 20 more everyday ones; a character that lacks one shows a close existing state instead, see
 * ANIM_FALLBACK in state.ts). Play them like any state: engine.play("coffee", now).
 */
export type AnimId =
  | "typing" | "reading" | "coffee" | "glitch" | "boot" | "shutdown" | "loadbar" | "radar" | "robodance" | "jump"
  | "juggle" | "sneeze" | "rocket" | "laser" | "thumbsup" | "facepalm" | "shrug" | "salute" | "clap" | "sit"
  | "tinker" | "charging" | "headphones" | "binoculars" | "hearteyes" | "pong" | "weather" | "clockface" | "victory" | "raincloud"
  | "smileback" | "laughback" | "gasp" | "comfort" | "calmdown" | "yawnback" | "peekaround" | "winkback" | "kissback"
  | "tongueback" | "nodyes" | "shakeno" | "browraise" | "countdown" | "rps_rock" | "rps_paper" | "rps_scissors" | "windance"
  | "soreloser" | "tiegame" | "simonpoint" | "staredown" | "wateryeyes" | "peeksearch" | "peekfound" | "trophy" | "copyme"
  | "flashready" | "guessing" | "drawguess" | "stretchlead" | "posturetip" | "dancealong"
  // Desk life (2026-12-26): climbing a window's side (perch.ts plays it again and again while he climbs).
  | "climb"
  // Emotions (2026-12-26): one reaction per emotion ("emo_sad"), then 20 more everyday ones (moreAnims.ts).
  | EmoReactId | GenAnimId;

/** Contexts the behaviour brain can map to a character's extra animations. */
export type AnimPool = "working" | "rareIdle" | "cheer" | "sorry" | "unsure" | "ack" | "love" | "startup" | "shutdown" | "error" | "scan" | "music" | "time" | "weather" | "progress" | "charging" | "expression" | "game" | "coach" | "emotion" | "daily" | "desk";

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
  /** Singing along to lyrics: how open the mouth is, 0..1 (0 or missing = not singing). */
  sing?: number;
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
  /** The mood he is in (moods build and fade, mood.ts): idle, walk and talk take its look. Null or missing = none. */
  emo?: EmotionId | null;
  /** How strong that mood is now, 0..1 (weak: only the face; medium: + tint, posture, lights; strong: + effects). */
  emoK?: number;
}

export type Mood = "neutral" | "happy" | "sorry" | "curious" | "excited";
export type Gesture = "none" | "point" | "wave" | "nod" | "bounce";

export interface CharacterDef {
  id: CharacterId;
  name: string;
  /** Spoken names that wake it ("Hey Bot"). */
  wakeNames: string[];
  /** Floats or walks (CRT Bot walks). */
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
  /** Extra animations it draws itself; the rest fall back (characters.ts). */
  anims?: readonly AnimId[];
  /** Which extra animations suit which context (for the behaviour brain). */
  pools?: Partial<Record<AnimPool, readonly AnimId[]>>;
}

/** Only CRT Bot now (owner, 2026-12-26); old saved ids load as CRT Bot. */
export type CharacterId = "crt";
