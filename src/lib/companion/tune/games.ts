// Tune everything: the camera games' numbers (src/lib/camera/games/*, src/companion/camGame.ts): round timings,
// countdowns, reaction windows, difficulty, round counts and score rules. Defaults are the values the code used
// before, so nothing changes until the owner tunes it. Lines are in games2.ts and games3.ts.
import { tuneDefs } from "../tuneKit.ts";

const t = tuneDefs("Games");

export const DEFS = [
  // ---------- every game ----------
  t.ms("game.tickMs", "Game check every", "How often a running game checks the camera. Lower reacts faster; higher saves effort. Applies from the next game.", 100, 50, 500, 10),
  t.ms("game.endDelayMs", "Card stays after a game", "How long the game card stays after a game ends. Higher leaves the result up longer.", 2500, 0, 15000, 250),
  t.ms("game.endTrophyDelayMs", "Card stays after a trophy", "How long the card stays when a game ends with a new trophy. Higher shows it longer.", 3500, 0, 20000, 250),
  t.ms("game.cardIdleMs", "Hide a stuck card after", "A game card nobody updates goes away after this long. Higher keeps it longer.", 60000, 5000, 600000, 5000),

  // ---------- staring contest ----------
  t.ms("game.stare.countMs", "Staring: countdown", "The countdown before the stare starts.", 3000, 0, 10000, 500),
  t.secs("game.stare.botMinS", "Staring: his eyes last at least", "The shortest time before his eyes water and you win. Higher makes him harder to beat.", 12, 1, 300),
  t.secs("game.stare.botMaxS", "Staring: his eyes last at most", "The longest time before his eyes water and you win. Higher makes him harder to beat.", 40, 1, 600),
  t.ms("game.stare.awayMs", "Staring: looking away after", "No face for this long counts as looking away (you lose). Higher forgives brief glances.", 2000, 300, 10000, 100),
  t.ms("game.stare.graceMs", "Staring: ignore blinks at the start", "Blinks right after “Go!” don't count. Higher is more forgiving.", 400, 0, 3000, 50),

  // ---------- peekaboo / hide and seek ----------
  t.num("game.peek.peeks", "Peekaboo: peeks before hide and seek", "How many peekaboos before hide and seek starts.", 5, 1, 20, 1),
  t.ms("game.peek.hideMinMs", "Peekaboo: hide at least", "How long your face must stay hidden for a peekaboo to count. Lower counts quicker peeks.", 400, 0, 3000, 50),
  t.num("game.peek.count", "Hide and seek: count to", "How high he counts while you hide. Higher gives more time to hide.", 10, 1, 60, 1),
  t.ms("game.peek.foundMs", "Hide and seek: seen for", "He has found you once he sees you this long. Higher ignores brief glimpses.", 600, 0, 5000, 50),
  t.secs("game.peek.giveUpS", "Hide and seek: give up after", "How long he searches before he gives up (and the top score). Higher searches longer.", 60, 5, 600),
  t.secs("game.peek.winS", "Hide and seek: win if hidden", "Staying hidden this long counts as a win.", 10, 1, 600),
  t.secs("game.peek.notHiddenS", "Hide and seek: “didn't hide” under", "Found this fast without ever leaving the picture, he says you didn't really hide.", 2, 0, 30),

  // ---------- reaction speed ----------
  t.ms("game.reaction.goMinMs", "Reaction: shortest wait for GO", "The least time before “GO!” once hands are down. Mix with the longest wait so nobody can time it.", 1500, 0, 20000, 100),
  t.ms("game.reaction.goMaxMs", "Reaction: longest wait for GO", "The most time before “GO!” once hands are down.", 5000, 0, 30000, 100),
  t.ms("game.reaction.superMs", "Reaction: “Superhuman” under", "Times under this get his top praise.", 250, 50, 2000, 10),
  t.ms("game.reaction.lightningMs", "Reaction: “Lightning fast” under", "Times under this (and above the top) get his second praise.", 350, 50, 2000, 10),
  t.ms("game.reaction.quickMs", "Reaction: “Quick” under", "Times under this get his third praise.", 500, 50, 3000, 10),
  t.ms("game.reaction.okMs", "Reaction: “Not bad” under", "Times under this get “not bad”; slower ones get teased.", 800, 50, 5000, 10),
];
