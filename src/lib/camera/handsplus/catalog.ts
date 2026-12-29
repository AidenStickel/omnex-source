// Hands on: the gestures it adds to the gesture manager (Camera → Gestures: Active / Disabled, on / off, action,
// delete, Try-it). Only gestures that run an action are listed: the second hand's shortcuts, the desktop swipes,
// the media gestures and your own moves. Clicks, scrolling, zoom, Alt-Tab, the volume knob and dictation are turned
// on or off in the Hands on settings. Pure and tiny: gestureList.ts imports it.

export interface HandsDef {
  id: string;
  label: string;
  /** The action it runs by default (a gesture manager action: a built-in, "key:…" or "say:…"). */
  action: string;
  /** What that does, in words. */
  text: string;
}

export const HANDS_PREFIX = "hands:";
export const MOVE_PREFIX = "hands:move:";
export const isHands = (id: string) => id.startsWith(HANDS_PREFIX);
export const isMove = (id: string) => id.startsWith(MOVE_PREFIX);
export const moveKey = (moveId: string) => `${MOVE_PREFIX}${moveId}`;

export const HANDS_DEFS: HandsDef[] = [
  { id: "hands:sc:two", label: "Second hand: two fingers", action: "key:ctrl+c", text: "copy (Ctrl+C), while your other hand drives" },
  { id: "hands:sc:three", label: "Second hand: three fingers", action: "key:ctrl+v", text: "paste (Ctrl+V), while your other hand drives" },
  { id: "hands:sc:shaka", label: "Second hand: thumb and pinky", action: "key:ctrl+z", text: "undo (Ctrl+Z), while your other hand drives" },
  { id: "hands:sc:rock", label: "Second hand: index and pinky", action: "key:alt+tab", text: "switch to the last window (Alt+Tab), while your other hand drives" },
  { id: "hands:deskLeft", label: "Open palm swipe left", action: "key:win+ctrl+left", text: "the virtual desktop on the left" },
  { id: "hands:deskRight", label: "Open palm swipe right", action: "key:win+ctrl+right", text: "the virtual desktop on the right" },
  { id: "hands:play", label: "Thumbs up held", action: "pauseMedia", text: "play or pause" },
  { id: "hands:skipNext", label: "Two fingers swipe right", action: "nextSong", text: "next song" },
  { id: "hands:skipPrev", label: "Two fingers swipe left", action: "previousSong", text: "previous song" },
];

/** The shortcut-hand shapes. */
export const SHORTCUT_POSES = ["two", "three", "shaka", "rock"] as const;

export const handsDefault = (id: string): HandsDef | undefined => HANDS_DEFS.find((d) => d.id === id);
