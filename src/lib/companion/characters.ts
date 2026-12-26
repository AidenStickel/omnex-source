// Companion: the four characters (owner's picks, row B of docs/Omnex_Companion_Chunky_Pixel.png).
import { CRT } from "./chars/crt.ts";
import { VIO } from "./chars/vio.ts";
import { AXOLOTL } from "./chars/axolotl.ts";
import { CUBE } from "./chars/cube.ts";
import type { CharacterDef, CharacterId } from "./types.ts";

export const CHARACTERS: Record<CharacterId, CharacterDef> = { vio: VIO, axolotl: AXOLOTL, cube: CUBE, crt: CRT };

export const CHARACTER_IDS = Object.keys(CHARACTERS) as CharacterId[];

export function character(id: string | undefined): CharacterDef {
  return CHARACTERS[id as CharacterId] ?? CHARACTERS.vio;
}
