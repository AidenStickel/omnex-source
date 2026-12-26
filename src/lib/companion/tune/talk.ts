// Tune everything: talking, rough handling, lyrics and captions, sounds (rough.ts, talk.ts, comments.ts, lrc.ts…).
// Defaults are the values the code used before, so nothing changes until the owner tunes it.
import { tuneDefs } from "../tuneKit.ts";

const lyrics = tuneDefs("Lyrics and captions");
const rough = tuneDefs("Rough handling");

export const DEFS = [
  lyrics.ms("lyrics.offsetMs", "Lyrics timing offset", "Fixes lyrics that run early or late. Plus shows each line sooner; minus shows it later.", 0, -3000, 3000, 50),
  rough.ms("rough.dragLineMs", "“Where are we going?” at most every", "The least time between his lines while you drag him around.", 180000, 0, 1800000, 5000),
];
