// Companion: the four characters (owner's picks, row B of docs/Omnex_Companion_Chunky_Pixel.png).
import { CRT } from "./chars/crt.ts";
import { VIO } from "./chars/vio.ts";
import { AXOLOTL } from "./chars/axolotl.ts";
import { CUBE } from "./chars/cube.ts";
import { ANIM_FALLBACK, ANIM_STATES, isAnim, SPECS } from "./state.ts";
import type { AnimId, CharacterDef, CharacterId } from "./types.ts";

/**
 * Extra animations a character doesn't draw itself show its fallback state (ANIM_FALLBACK) for the fallback's
 * length, so play("coffee") is always safe on every character.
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

export const CHARACTERS: Record<CharacterId, CharacterDef> = { vio: withAnimFallback(VIO), axolotl: withAnimFallback(AXOLOTL), cube: withAnimFallback(CUBE), crt: withAnimFallback(CRT) };

export const CHARACTER_IDS = Object.keys(CHARACTERS) as CharacterId[];

export function character(id: string | undefined): CharacterDef {
  return CHARACTERS[id as CharacterId] ?? CHARACTERS.vio;
}
