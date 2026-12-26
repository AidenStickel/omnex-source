// Advanced camera calibration: "Teach a new gesture" (owner's answer 14), the tool's steps and what it does on
// finish: name it and pick a command, show it about five times from a few distances and places (each held until it
// reads as itself and not as a built-in sign), then it is saved and mapped to the command through the sign commands
// ("sign:custom:<id>"). Pure: tests/ui/cameraCalib3.test.mjs.
import type { CalSection, CalStep, CalTool, Improvement, Json, StepSamples } from "../../calibrate/types.ts";
import { target } from "./outline.ts";
import { customId, type CustomGesture } from "../track/custom.ts";

export const GESTURE_TOOL_ID = "gesture";

const cap = (id: string, title: string, place: string, dist: string): CalStep => ({ id: `gesture.${id}`, section: "gesture", kind: "custom", title, level: 1, seconds: 12, data: { target: target(place, dist) as unknown as Json }, say: `${title}.`, hint: "Put your hand in the outline; it turns green and captures on its own.", anim: "copyme" });

export const GESTURE_STEPS: CalStep[] = [
  { id: "gesture.name", section: "gesture", kind: "name", title: "Name your gesture and pick what it does", level: 1, seconds: 20, data: {}, say: "Let's teach me a new gesture! Give it a name and tell me what it should do.", anim: "copyme" },
  cap("c1", "Show your gesture", "center", "normal"),
  cap("c2", "Again, closer to the camera", "center", "close"),
  cap("c3", "Again, farther away", "center", "far"),
  cap("c4", "Again, on the left", "left", "normal"),
  cap("c5", "Again, on the right", "right", "normal"),
];

export const gestureTool = (apply?: CalSection["apply"]): CalTool => ({
  id: GESTURE_TOOL_ID,
  title: "Teach a new gesture",
  sections: [{ id: "gesture", title: "Teach a new gesture", blurb: "A hand shape of your own, mapped to any command.", icon: "✨", apply }],
  steps: GESTURE_STEPS,
});

/** The gesture from what the steps collected, or why not. */
export function gestureFrom(all: StepSamples, now: number): { gesture: CustomGesture | null; why: string } {
  const vals = Object.values(all).flat().map((s) => s.value as Record<string, Json>).filter((v) => v && typeof v === "object");
  const named = [...vals].reverse().find((v) => v.k === "name");
  const name = typeof named?.name === "string" ? named.name.trim().slice(0, 40) : "";
  const cmd = typeof named?.cmd === "string" ? named.cmd.trim().slice(0, 200) : "";
  const id = customId(name);
  if (!id) return { gesture: null, why: "It needs a name." };
  const ex = vals.filter((v) => v.k === "hand" && Array.isArray(v.f)).flatMap((v) => (v.f as Json[]).filter((f): f is number[] => Array.isArray(f) && f.length === 12 && f.every((x) => typeof x === "number")));
  if (ex.length < 3) return { gesture: null, why: "I need to see it a few more times." };
  return { gesture: { id, name, cmd, ex: ex.slice(-60), t: now }, why: "" };
}

/** The summary line. */
export const gestureLine = (g: CustomGesture, commandsOn: boolean): Improvement => ({
  section: "gesture",
  label: `New gesture “${g.name}”`,
  before: null,
  after: g.ex.length,
  unit: "",
  kept: true,
  note: g.cmd ? (commandsOn ? `runs “${g.cmd}”` : `will run “${g.cmd}” once sign commands are on (Camera → Face & moves)`) : "no command yet (pick one in Camera → Face & moves)",
});
