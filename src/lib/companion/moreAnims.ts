// CRT Bot's 20 everyday animations added with the emotions (owner, 2026-12-26: "more animations"; my picks: fun,
// varied, useful in daily life, none a copy of the earlier 63). Drawn in chars/crtAnimsF.ts and crtAnimsG.ts.
// Pure, no imports: state.ts, the tune registry and the pools read it.

export const GEN_ANIMS = [
  "water", "squats", "mail", "calendar", "save", "search", "download", "bug", "lightbulb", "pizza",
  "sweep", "notes", "alarm", "wifi", "trash", "meditate", "stargaze", "paint", "gift", "bubblegum",
] as const;
export type GenAnimId = (typeof GEN_ANIMS)[number];

/** Length (ms), name on the panels, what a character without it shows instead, and the one-line idea. */
export const GEN_INFO: Record<GenAnimId, { ms: number; name: string; fallback: "happy" | "excited" | "thinking" | "watch" | "rare1" | "rare2" | "rare3" | "pointing" | "surprised" | "waving" | "sorry" | "yawn"; idea: string }> = {
  water: { ms: 3200, name: "Drink water", fallback: "rare1", idea: "sips a glass of water; a drop on the screen (a hydration nudge)" },
  squats: { ms: 3600, name: "Squats", fallback: "rare2", idea: "three little squats, arms out (a move-break nudge)" },
  mail: { ms: 2800, name: "Mail arrives", fallback: "surprised", idea: "an envelope flies onto the screen and opens" },
  calendar: { ms: 3000, name: "Calendar", fallback: "thinking", idea: "calendar pages flip, today's date circles" },
  save: { ms: 2600, name: "Saving", fallback: "thinking", idea: "a floppy disk fills, then a tick" },
  search: { ms: 3200, name: "Search", fallback: "pointing", idea: "a magnifying glass sweeps across, then finds it" },
  download: { ms: 3000, name: "Download", fallback: "thinking", idea: "an arrow drops into a tray that fills up" },
  bug: { ms: 3200, name: "Squash a bug", fallback: "surprised", idea: "a pixel bug crawls over the screen; he squashes it" },
  lightbulb: { ms: 2400, name: "Idea!", fallback: "excited", idea: "a bulb lights up over his head, he points up" },
  pizza: { ms: 3400, name: "Pizza", fallback: "rare1", idea: "eats a pizza slice, bites disappear (lunch time)" },
  sweep: { ms: 3400, name: "Sweep up", fallback: "rare3", idea: "sweeps dust away with a broom (clean-up done)" },
  notes: { ms: 3200, name: "Take notes", fallback: "thinking", idea: "writes on a notepad, lines appear" },
  alarm: { ms: 2600, name: "Alarm clock", fallback: "surprised", idea: "a ringing alarm clock jumps; he jumps too, then taps it off" },
  wifi: { ms: 3000, name: "Wi-Fi", fallback: "thinking", idea: "the Wi-Fi bars drop, he wiggles his antennas, they come back" },
  trash: { ms: 2800, name: "Throw away", fallback: "rare3", idea: "crumples a paper and tosses it in a bin" },
  meditate: { ms: 4000, name: "Meditate", fallback: "watch", idea: "floats cross-legged, slow breaths (a calm break)" },
  stargaze: { ms: 3800, name: "Stargaze", fallback: "watch", idea: "looks up through a telescope; stars twinkle (late night)" },
  paint: { ms: 3600, name: "Paint", fallback: "rare3", idea: "paints a little canvas, colour by colour" },
  gift: { ms: 2800, name: "Gift", fallback: "excited", idea: "holds out a present that pops open with confetti" },
  bubblegum: { ms: 3000, name: "Bubble gum", fallback: "rare2", idea: "blows a pink bubble that grows and pops on his screen" },
};
