// Companion: the characters. Only CRT Bot now (owner, 2026-12-26: "get rid of the other companions, just keep
// CRT Bot"); the table keeps room for future characters. A saved old choice (vio, axolotl, cube) loads as CRT Bot
// (settings.ts falls back to the default, and character() falls back to CRT Bot).
import { CRT } from "./chars/crt.ts";
import { ANIM_FALLBACK, ANIM_STATES, isAnim, SPECS } from "./state.ts";
import type { AnimId, CharacterDef, CharacterId } from "./types.ts";
import { HOLO_NAME, HOLO_WAKE_NAMES, isHolo } from "./holo/id.ts";

/**
 * Extra animations a character doesn't draw itself show its fallback state (ANIM_FALLBACK) for the fallback's
 * length, so play("coffee") is always safe on every character (CRT Bot draws all 63; kept for future characters).
 */
export function withAnimFallback(def: CharacterDef): CharacterDef {
  const own = new Set<AnimId>(def.anims ?? []);
  const durations = { ...def.durations };
  for (const a of ANIM_STATES) {
    if (own.has(a)) continue;
    const fb = ANIM_FALLBACK[a];
    if (SPECS[a].kind === "oneshot" && SPECS[fb].kind === "oneshot") durations[a] = def.durations?.[fb] ?? SPECS[fb].dur;
  }
  return { ...def, durations, rig: (i) => def.rig(isAnim(i.state) && !own.has(i.state) ? { ...i, state: ANIM_FALLBACK[i.state] } : i) };
}

export const CHARACTERS: Record<CharacterId, CharacterDef> = { crt: withAnimFallback(CRT) };

export const CHARACTER_IDS = Object.keys(CHARACTERS) as CharacterId[];

/** The character for a saved id; anything unknown (an old Vio, Axolotl or Holo Cube choice) is CRT Bot. */
export function character(id: string | undefined): CharacterDef {
  return CHARACTERS[id as CharacterId] ?? CHARACTERS.crt;
}

/** The name shown and spoken for a saved character choice (Argus for the hologram, else the sprite's name). */
export function charName(id: string | undefined): string {
  return isHolo(id) ? HOLO_NAME : character(id).name;
}

/** Spoken names that wake it ("Hey Argus", "Hey Bot"). */
export function charWakeNames(id: string | undefined): readonly string[] {
  return isHolo(id) ? HOLO_WAKE_NAMES : character(id).wakeNames;
}
