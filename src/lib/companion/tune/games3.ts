// Tune everything: what he says in the camera games, part 2 (reaction speed). The hand-tracking games (drawing,
// finger math, rock paper scissors, Simon, copy me, guess my face) belong to the camera tracking rebuild.
// Lines may hold {placeholders} that the game fills in. Defaults are the lines the code used before.
import { tuneDefs } from "../tuneKit.ts";

const t = tuneDefs("Games");

export const DEFS = [
  // ---------- reaction speed ----------
  t.lines("game.reaction.wordSuper", "Reaction: superhuman praise", "His comment on the fastest times.", ["Superhuman!"]),
  t.lines("game.reaction.wordLightning", "Reaction: lightning praise", "His comment on very fast times.", ["Lightning fast!"]),
  t.lines("game.reaction.wordQuick", "Reaction: quick praise", "His comment on fast times.", ["Quick!"]),
  t.lines("game.reaction.wordOk", "Reaction: not bad", "His comment on middling times.", ["Not bad."]),
  t.lines("game.reaction.wordSlow", "Reaction: slow tease", "His comment on slow times.", ["A bit sleepy?"]),
];
