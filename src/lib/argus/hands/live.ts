// Argus Hands: live flags the voice phrases read synchronously (argusHandsCommands.ts). Kept tiny so the phrase
// table can load without the loop. `working` = a task is running on screen; `pending` = a paused task waits for
// "go ahead" / "carry on"; `games` = the owner's game list (for "launch Valorant"); `inGame` = a game is in front.
import type { GameRow } from "./games.ts";

export const handsLive = {
  working: false,
  pending: false,
  inGame: false,
  gameVoice: true,
  games: [] as GameRow[],
};
