// Camera Part 3: hand signs and body moves as commands outside games (owner: a setting with a few built in plus a
// custom mapping of any sign or move to any command). Built in: a finger count picks option 1–5 while a list or
// question waits, OK = confirm, peace = screenshot. Pure: tests/ui/cameraReact.test.mjs.
import type { Shortcuts } from "./plus.ts";
import { tuneDefault } from "../companion/tune.ts";

/** Every sign or move that can carry a custom command (ids as the trackers name them). */
export const MAPPABLE: { id: string; label: string }[] = [
  { id: "sign:ok", label: "OK sign" },
  { id: "sign:peace", label: "Peace / V" },
  { id: "sign:rockOn", label: "Rock on" },
  { id: "sign:pinch", label: "Pinch" },
  { id: "sign:three", label: "Three fingers" },
  { id: "sign:heart", label: "Heart hands" },
  { id: "head:lookLeft", label: "Look left" },
  { id: "head:lookRight", label: "Look right" },
  { id: "head:lookUp", label: "Look up" },
  { id: "pose:armsUp", label: "Arms up" },
  { id: "pose:clap", label: "Clap" },
  { id: "pose:leanIn", label: "Lean in" },
  { id: "pose:leanBack", label: "Lean back" },
  { id: "pose:standUp", label: "Stand up" },
  { id: "draw:check", label: "Air-drawn check" },
  { id: "draw:x", label: "Air-drawn X" },
  { id: "draw:circle", label: "Air-drawn circle" },
  { id: "draw:arrow", label: "Air-drawn arrow" },
];

/** Expressions that can carry a custom face shortcut ("many"). */
export const FACE_MAPPABLE = ["smile", "laugh", "surprise", "sad", "angry", "wink", "kiss", "tongue", "browRaise", "mouthOpen", "nod", "shake", "eyesClosed", "cover"];

/** What a sign or move runs now (text for the voice controller, as if typed), or null. */
export function moveCommand(mode: Shortcuts, map: Record<string, string>, id: string, ctx: { asking: boolean; count?: number }): string | null {
  if (mode === "off") return null;
  const custom: Record<string, string> = mode === "many" ? map : {};
  if (ctx.asking && id === "count" && ctx.count && ctx.count >= 1 && ctx.count <= 5) return String(ctx.count);
  if (ctx.asking && id === "sign:ok") return "yes";
  // Air commands: check = yes, X = cancel, circle = repeat, arrow = next.
  if (id === "draw:check") return ctx.asking ? "yes" : custom[id] ?? null;
  if (id === "draw:x") return ctx.asking ? "no" : custom[id] ?? "cancel";
  if (id === "draw:circle" && !custom[id]) return "say that again";
  if (id === "draw:arrow" && !custom[id]) return "next";
  if (custom[id]) return custom[id];
  if (id === "sign:peace") return "take a screenshot";
  return null;
}

/** Signs and moves wait this long between two commands (no repeats from one long hold). The built-in value; the
 *  live one is tune("cam.moveCooldownMs") (moves.ts reads it). */
export const MOVE_COOLDOWN_MS = tuneDefault("cam.moveCooldownMs");
