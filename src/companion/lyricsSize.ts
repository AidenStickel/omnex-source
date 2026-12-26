// The lyrics and captions box size (owner, 2026-12-26: "make the text box larger with a slider in the settings for
// how large text and box should be"). `size` is a percent of the original box (100–250, default 160).
// The base sizes are tunable (bubble.lyricsFontPx, bubble.lyricsBoxPx, bubble.lyricsPadPx).
import { tune } from "../lib/companion/tune.ts";

/** Font size (px) of the current line. */
export const lyricsFont = (size: number): number => Math.round(tune("bubble.lyricsFontPx") * (size / 100) * 10) / 10;

/** Room the box takes above the character (px), so the voice bubble can sit on top of it. */
export const lyricsBoxH = (size: number): number => Math.round(tune("bubble.lyricsBoxPx") * (size / 100) + tune("bubble.lyricsPadPx"));
