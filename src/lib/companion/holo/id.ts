// The holographic companion's identity: one place for its id, name, wake names, voice and size limits (owner,
// 2026-12-27: name "Argus"; voice: the same deep British male clone as CRT Bot, "clone:omnex-justin", owner
// 2026-12-27 after Atlas, char:atlas at ~135 Hz, sounded female to them). No DOM, tiny: the main window's
// lazy companion files import it. Spec: docs/superpowers/specs/2026-12-27-hologram-companion.md.

/** The saved `companion.character` value for the hologram. */
export const HOLO_ID = "hologram";
export type HoloId = typeof HOLO_ID;
/** Its display name; also its wake word ("Hey Argus"). */
export const HOLO_NAME = "Argus";
export const HOLO_WAKE_NAMES: readonly string[] = [HOLO_NAME];
/** Its neon color (speech bubble, chat page): the idle cyan. */
export const HOLO_NEON = "#2fe6ff";
/** Its default speaking voice: the deep British male clone CRT Bot uses (Justin, ~90 Hz) on the gated server. */
export const HOLO_VOICE = "clone:omnex-justin";
export const HOLO_VOICE_URL = "http://127.0.0.1:8095";

/** Size on screen (the ring's diameter), px: 120–400, default 400 (owner's answer 10). */
export const HOLO_SIZE = { min: 120, max: 400, def: 400 } as const;
/** "Bigger" / "smaller" voice steps. */
export const HOLO_SIZE_STEPS = [120, 160, 200, 250, 300, 350, 400];
/** The canvas is this much bigger than the ring, so the drop ripple and the drag trail have room. */
export const HOLO_PAD = 1.3;

export const isHolo = (id: string | undefined | null): boolean => id === HOLO_ID;

export function clampHoloSize(n: number): number {
  if (!Number.isFinite(n)) return HOLO_SIZE.def;
  return Math.round(Math.min(HOLO_SIZE.max, Math.max(HOLO_SIZE.min, n)));
}

/** The square canvas side for a ring size, px. */
export const holoCanvasPx = (size: number) => Math.round(clampHoloSize(size) * HOLO_PAD);

/** The ring's outer radius for a ring size (the demo's R = size / 2 × 0.92). */
export const holoRadius = (size: number) => (clampHoloSize(size) / 2) * 0.92;

/** Is a point (px from the ring's center) on the hologram? Inside the outer circle; asleep (boot 0) only the
 *  small dot that shows where it is takes the mouse. */
export function holoHit(dx: number, dy: number, size: number, boot = 1): boolean {
  const r = Math.max(14, holoRadius(size) * Math.min(1, Math.max(0, boot)));
  return dx * dx + dy * dy <= r * r;
}

/** Companion-window orders that are sprite play (balls, toys, desk games, tricks, walking to a window): Argus
 *  ignores them. Everything else (show, hide, sleep, wake, come, corner, cards, signs, lyrics) still works. */
export const HOLO_SKIP_OPS: ReadonlySet<string> = new Set([
  "catch", "fetch", "trick", "dance", "spin", "highfive", "toy", "photo", "cursorgame", "peek", "climb", "getdown",
  "toscreen", "blocks", "seek", "nap", "tag", "cross", "toss", "snack", "makeup", "perch", "pet", "sweat", "cheer",
]);
