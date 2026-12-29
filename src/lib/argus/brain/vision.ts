// Argus brain part 2, Task 2: the local vision fallback (plan 2026-12-29-argus-brain-part2.md). "What's on my screen",
// "what does that error say", "where's the settings gear": a picture of the window in front (or its whole monitor)
// goes to the local vision model (qwen2.5vl:3b by default, Rust argus/vision.rs), which loads on demand and unloads
// half a minute later; never while a game is full screen. A point found in a picture always says "source: vision".
// The brain reads controls by name first (screen.ts); this answers only what names can't. Pure. Tests: brainVision.test.mjs.
import type { AbilityResult, Args } from "./abilities.ts";
import type { Point } from "./screen.ts";

/** The vision model setting (Rust argus/vision.rs reads it too). */
export const VISION_MODEL_KEY = "device.argus.brain.visionModel";

export interface LookAnswer {
  answer: string;
  ms: number;
  /** "card" or "processor". */
  place?: string;
}
export interface FoundPoint extends Point {
  /** The screen box the picture showed: x, y, w, h. */
  rect?: [number, number, number, number];
}

export interface VisionDeps {
  look: (question: string, whole: boolean) => Promise<LookAnswer>;
  find: (what: string) => Promise<FoundPoint>;
}

/** Where a point sits in a box, in words ("near the top right"). */
export function whereWords(x: number, y: number, r: [number, number, number, number]): string {
  const fx = (x - r[0]) / Math.max(1, r[2]), fy = (y - r[1]) / Math.max(1, r[3]);
  const v = fy < 0.33 ? "top" : fy > 0.66 ? "bottom" : "middle";
  const h = fx < 0.33 ? "left" : fx > 0.66 ? "right" : "";
  if (v === "middle" && !h) return "in the middle";
  return `near the ${[v === "middle" ? "" : v, h].filter(Boolean).join(" ")}`;
}

/** A vision answer cleaned for speech (no thinking, no markdown, at most ~3 sentences). */
export function cleanAnswer(t: string): string {
  const s = t.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "").replace(/[*#`_]+/g, "").replace(/\s+/g, " ").trim();
  const parts = s.match(/[^.!?]+[.!?]+/g) ?? [s];
  return parts.slice(0, 3).map((p) => p.trim()).join(" ") || "I couldn't make that out.";
}

const off = (): AbilityResult => ({ ok: false, say: "Looking at the screen is off (Companion → Argus → talk → See my screen)." });

/** The vision abilities' handlers; `on` = the owner's setting. */
export function visionOps(d: VisionDeps, on: boolean) {
  return {
    look_at_screen: async (a: Args): Promise<AbilityResult> => {
      if (!on) return off();
      const q = String(a.question ?? "").trim() || "What is on the screen?";
      const r = await d.look(q, a.area === "screen");
      const said = cleanAnswer(r.answer);
      return { ok: true, say: `${said} (source: vision, ${Math.round(r.ms / 100) / 10} s)`, spoken: said, panel: { id: "brain-vision", title: "What I see", lines: [said], source: "Local vision model, nothing saved" } };
    },
    find_on_screen: async (a: Args): Promise<AbilityResult> => {
      if (!on) return off();
      const what = String(a.description ?? "").trim();
      const p = await d.find(what);
      if (!p.found) return { ok: false, say: `I can't see "${what}" in the window in front (source: vision).` };
      const where = p.rect ? whereWords(p.x, p.y, p.rect) : "on screen";
      return { ok: true, say: `"${what}" is ${where} of the window, at ${p.x}, ${p.y} (source: vision).`, spoken: `It's ${where}.`, data: { x: p.x, y: p.y, source: "vision" } };
    },
  };
}
