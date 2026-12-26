// Tune everything: what he says and shows in the camera games, part 1 (every game, rock paper scissors, Simon says,
// the staring contest, peekaboo / hide and seek). Lines may hold {placeholders} that the game fills in; {Name} with a
// capital gives the value with a capital first letter. Defaults are the lines the code used before.
import { tuneDefs } from "../tuneKit.ts";

const t = tuneDefs("Games");

export const DEFS = [
  // ---------- every game ----------
  t.lines("game.line.unknown", "Games: unknown game", "What he says when asked for a game he doesn't know.", ["I don't know that game."]),
  t.lines("game.line.off", "Games: games are off", "What he says when camera games are turned off in Camera settings.", ["Camera games are off. Turn them on in Camera, Settings."]),
  t.lines("game.line.cameraOff", "Games: camera turned off", "What he says when the camera goes off in the middle of a game.", ["The camera was turned off, so the game stopped."]),
  t.lines("game.line.stopped", "Games: game stopped", "What he says when you stop a game.", ["Okay, game over. That was fun!"]),
  t.lines("game.line.daily", "Games: daily challenge done", "Added to the result when you finish the daily challenge.", ["Daily challenge done!"]),
  t.lines("game.line.best", "Games: new best", "Added to the result when you beat your best score.", ["New best!"]),
  t.lines("game.line.trophy", "Games: new trophy", "What he says when you earn a trophy. {names} is the trophy names.", ["New trophy: {names}!"]),
  t.lines("game.line.drawFirst", "Games: air drawing not running", "What he says when you ask to save or guess a drawing outside air drawing.", ["Start air drawing first: say “let's draw in the air”."]),
  t.lines("game.line.rememberWin", "Games: you won last time", "Said at the start when you won last time. {me} is your rounds, {him} his, {when} is “yesterday” or “last time”.", ["Rematch? You won {me} to {him} {when}."]),
  t.lines("game.line.rememberLose", "Games: he won last time", "Said at the start when he won last time. {me} is your rounds, {him} his, {when} is “yesterday” or “last time”.", ["I won {him} to {me} {when}. Ready for revenge?"]),
  t.lines("game.line.rememberTie", "Games: a tie last time", "Said at the start when you tied last time. {me} is the rounds each, {when} is “yesterday” or “last time”.", ["We tied {me} all {when}. Let's settle it!"]),
  t.text("game.line.yesterday", "Games: word for yesterday", "Fills {when} when you last played yesterday.", "yesterday", 40),
  t.text("game.line.lastTime", "Games: word for an earlier day", "Fills {when} when you last played before yesterday.", "last time", 40),

  // ---------- staring contest ----------
  t.lines("game.stare.intro", "Staring: rules", "What he says when the stare starts.", ["Staring contest! Don't blink. Three, two, one, go!"]),
  t.lines("game.stare.intro2", "Staring: rules, two players", "What he says when a two-player stare starts.", ["Staring contest, two players! First to blink loses. Three, two, one, go!"]),
  t.lines("game.stare.introCard", "Staring: rules on the card", "The card line at the start.", ["Look into my screen. Don't blink, don't look away!"]),
  t.lines("game.stare.introCard2", "Staring: rules on the card, two players", "The card line at the start of a two-player stare.", ["Both of you look at my screen. First to blink loses!"]),
  t.text("game.stare.staring", "Staring: card during the stare", "The card line while you stare.", "Staring…", 80),
  t.lines("game.stare.botLost", "Staring: his eyes gave in", "You win. {secs} is how long the stare lasted.", ["My eyes are watering! You win after {secs} seconds."]),
  t.lines("game.stare.botLostCard", "Staring: his eyes gave in, on the card", "{secs} is how long the stare lasted.", ["My eyes! {secs} seconds."]),
  t.lines("game.stare.youLost", "Staring: you blinked", "He wins. {secs} is how long the stare lasted.", ["You blinked! I win after {secs} seconds."]),
  t.lines("game.stare.youLostCard", "Staring: you blinked, on the card", "{secs} is how long the stare lasted.", ["You blinked after {secs} s."]),
  t.lines("game.stare.p2", "Staring 2 players: someone blinked", "{loser} blinked, {winner} wins, {secs} is how long it lasted.", ["Player {loser} blinked! Player {winner} wins after {secs} seconds."]),
  t.lines("game.stare.p2Card", "Staring 2 players: on the card", "{loser} blinked, {secs} is how long it lasted.", ["Player {loser} blinked after {secs} s."]),

  // ---------- peekaboo / hide and seek ----------
  t.lines("game.peek.intro", "Peekaboo: rules", "What he says when peekaboo starts.", ["Peekaboo! Hide your face behind your hands, then show me."]),
  t.lines("game.peek.introCard", "Peekaboo: rules on the card", "The card line at the start.", ["Hide your face behind your hands, then show me."]),
  t.lines("game.peek.peek", "Peekaboo: you peeked", "Said each time your face comes back; they take turns.", ["Peekaboo!", "There you are!", "Boo!", "Found you!", "Peekaboo!"]),
  t.lines("game.peek.seek", "Hide and seek: rules", "Said when hide and seek starts. {nWord} is how high he counts.", ["Now hide and seek! Leave the picture, I'll count to {nWord}."]),
  t.lines("game.peek.seekCard", "Hide and seek: rules on the card", "The card line when hide and seek starts. {nWord} is how high he counts.", ["Now hide! Leave the picture. I'll count to {nWord}."]),
  t.text("game.peek.counting", "Hide and seek: card while counting", "The card line while he counts.", "Counting… hide!", 80),
  t.lines("game.peek.coming", "Hide and seek: here I come", "Said when he starts looking.", ["Ready or not, here I come!"]),
  t.text("game.peek.where", "Hide and seek: card while searching", "The card line while he looks for you.", "Where are you?", 80),
  t.lines("game.peek.found", "Hide and seek: found you", "{secs} is how long you stayed hidden.", ["Found you! You stayed hidden {secs} seconds."]),
  t.lines("game.peek.noHide", "Hide and seek: you didn't hide", "Said when he finds you at once without you leaving the picture.", ["Found you! You didn't really hide."]),
  t.lines("game.peek.giveUp", "Hide and seek: he gives up", "Said when he searched the longest time and couldn't find you.", ["I give up! You win hide and seek."]),
];
