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

  // ---------- rock paper scissors ----------
  t.num("game.rps.winTo", "Rock paper scissors: first to", "Rounds needed to win the match. Higher makes longer matches.", 3, 1, 15, 1),
  t.ms("game.rps.startMs", "RPS: wait before round one", "The pause after the rules before the first countdown.", 2500, 0, 10000, 100),
  t.ms("game.rps.beatMs", "RPS: countdown beat", "Time between Rock, Paper, Scissors and Shoot. Lower counts faster.", 700, 200, 2000, 25),
  t.ms("game.rps.readMs", "RPS: time to show your hand", "After “shoot”, how long your hand has to show a throw. Higher is more forgiving.", 1200, 300, 5000, 50),
  t.ms("game.rps.earlyReadMs", "RPS: start watching before shoot", "How early before “shoot” he starts reading your hand. Higher catches early throws.", 200, 0, 1000, 25),
  t.ms("game.rps.settleMs", "RPS: earliest call after shoot", "He calls the round this soon after “shoot” once he sees every hand. Higher waits for steadier throws.", 300, 0, 2000, 25),
  t.ms("game.rps.holdMs", "RPS: hand must hold", "How long a hand sign must stay the same to count as a throw. Higher avoids mix-ups; lower reads faster.", 300, 50, 1500, 25),
  t.ms("game.rps.reactMs", "RPS: his reaction after a throw", "The delay before he dances or sulks after showing his throw.", 900, 0, 5000, 50),
  t.ms("game.rps.nextMs", "RPS: pause between rounds", "The pause after a round before the next countdown. Lower plays faster.", 2600, 500, 10000, 100),
  t.ms("game.rps.missMs", "RPS: pause after a missed hand", "The pause after he couldn't see your hand.", 1800, 500, 10000, 100),
  t.num("game.rps.maxMisses", "RPS: misses before giving up", "Missed hands in a row before he stops the game. Higher keeps trying longer.", 3, 1, 20, 1),
  t.odds("game.rps.peekOdds", "RPS cheeky brain: peek chance", "How often the cheeky brain peeks at your hand (and admits it). Higher cheats more.", 0.25),
  t.odds("game.rps.smartOdds", "RPS smart brain: play your habit", "How often the smart brain plays against your usual throw. Higher is harder to beat.", 0.75),

  // ---------- Simon says ----------
  t.ms("game.simon.startMs", "Simon: wait before round one", "The pause after the rules before the first order.", 3500, 0, 15000, 100),
  t.ms("game.simon.passMs", "Simon: pause after a pass", "The pause after a good round before the next order. Lower plays faster.", 1600, 200, 10000, 100),
  t.ms("game.simon.graceMs", "Simon: ignore moves at first", "Moves in this first moment of an order don't count, so a leftover move isn't read. Higher is stricter.", 600, 0, 3000, 50),
  t.ms("game.simon.earlyMs", "Simon: earliest early finish", "A round can end early (all done, or the trap move made) only after this long.", 700, 0, 5000, 50),
  t.num("game.simon.speedUp", "Simon: speed-up per round", "Each round's time is multiplied by this. Lower speeds up faster; 1 never speeds up.", 0.97, 0.8, 1, 0.01, "×"),
  t.ms("game.simon.minMs", "Simon: shortest time per step", "Orders never get faster than this per step. Lower lets the game get very fast.", 1800, 500, 10000, 100),
  t.odds("game.simon.easyTrap", "Simon easy: trick order chance", "How often an easy order is a trap without “Simon says”. Higher is trickier.", 0.2),
  t.ms("game.simon.easyMs", "Simon easy: time per step", "Time for each step of an easy order at the start. Higher is more relaxed.", 6000, 1000, 20000, 100),
  t.num("game.simon.easySteps", "Simon easy: most steps per order", "The longest an easy order gets, in steps.", 1, 1, 5, 1),
  t.num("game.simon.easyGrow", "Simon easy: add a step every", "Rounds between each extra step in an easy order. 0 never adds steps.", 0, 0, 20, 1),
  t.odds("game.simon.normalTrap", "Simon normal: trick order chance", "How often a normal order is a trap without “Simon says”. Higher is trickier.", 0.3),
  t.ms("game.simon.normalMs", "Simon normal: time per step", "Time for each step of a normal order at the start. Higher is more relaxed.", 4500, 1000, 20000, 100),
  t.num("game.simon.normalSteps", "Simon normal: most steps per order", "The longest a normal order gets, in steps.", 2, 1, 5, 1),
  t.num("game.simon.normalGrow", "Simon normal: add a step every", "Rounds between each extra step in a normal order. 0 never adds steps.", 5, 0, 20, 1),
  t.odds("game.simon.hardTrap", "Simon hard: trick order chance", "How often a hard order is a trap without “Simon says”. Higher is trickier.", 0.35),
  t.ms("game.simon.hardMs", "Simon hard: time per step", "Time for each step of a hard order at the start. Higher is more relaxed.", 3200, 1000, 20000, 100),
  t.num("game.simon.hardSteps", "Simon hard: most steps per order", "The longest a hard order gets, in steps.", 3, 1, 5, 1),
  t.num("game.simon.hardGrow", "Simon hard: add a step every", "Rounds between each extra step in a hard order. 0 never adds steps.", 3, 0, 20, 1),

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

  // ---------- copy me / mirror dance ----------
  t.num("game.copy.moves", "Copy me: moves to copy", "How many moves he shows before the mirror dance.", 6, 1, 30, 1),
  t.ms("game.copy.moveMs", "Copy me: time per move", "Time you have to copy each move. Higher is more relaxed.", 6000, 1000, 30000, 250),
  t.secs("game.copy.mirrorS", "Mirror dance: length", "How long he copies you in the mirror dance.", 20, 5, 300),
  t.ms("game.copy.startMs", "Copy me: wait before the first move", "The pause after the rules before the first move.", 2200, 0, 10000, 100),
  t.ms("game.copy.pauseMs", "Copy me: pause between moves", "The pause after a move before the next one. Lower plays faster.", 1200, 200, 10000, 100),
  t.ms("game.copy.graceMs", "Copy me: ignore moves at first", "Moves right after he shows one don't count. Higher is stricter.", 400, 0, 3000, 50),
  t.ms("game.copy.showMs", "Copy me: he shows the move after", "The delay before he acts out the move on his screen.", 700, 0, 5000, 50),

  // ---------- guess my face ----------
  t.num("game.charades.turns", "Guess my face: turns each", "How many faces each of you acts. Higher makes longer games.", 3, 1, 20, 1),
  t.ms("game.charades.actMs", "Guess my face: your acting time", "How long he watches your face before he guesses.", 5000, 1000, 30000, 250),
  t.ms("game.charades.confirmMs", "Guess my face: wait for yes or no", "How long he waits for you to say if his guess was right (silence counts as no).", 8000, 1000, 60000, 500),
  t.ms("game.charades.guessMs", "Guess my face: your guessing time", "How long you have to guess his face. Higher is more relaxed.", 12000, 2000, 60000, 500),
  t.ms("game.charades.pauseMs", "Guess my face: pause between turns", "The pause after a turn before the next one.", 2000, 200, 10000, 100),
  t.ms("game.charades.startMs", "Guess my face: wait before turn one", "The pause after the rules before the first turn.", 2500, 0, 10000, 100),
  t.num("game.charades.minFrames", "Guess my face: pictures to be sure", "How many camera pictures must show the same face before he names it. Higher guesses less often but more surely.", 3, 1, 50, 1),
  t.ms("game.charades.graceMs", "Guess my face: ignore faces at first", "Faces you make right after his turn starts don't count as a guess.", 800, 0, 5000, 50),
  t.ms("game.charades.replayMs", "Guess my face: he repeats his face after", "When he acts his face a second time.", 2200, 500, 10000, 100),

  // ---------- reaction speed ----------
  t.num("game.reaction.rounds", "Reaction speed: rounds", "How many rounds a reaction game has.", 5, 1, 20, 1),
  t.ms("game.reaction.startMs", "Reaction: wait before round one", "The pause after the rules before the first round.", 2500, 0, 10000, 100),
  t.ms("game.reaction.goMinMs", "Reaction: shortest wait for GO", "The least time before “GO!” once hands are down. Mix with the longest wait so nobody can time it.", 1500, 0, 20000, 100),
  t.ms("game.reaction.goMaxMs", "Reaction: longest wait for GO", "The most time before “GO!” once hands are down.", 5000, 0, 30000, 100),
  t.ms("game.reaction.downMs", "Reaction: hands down for", "Hands must be down this long before the wait for GO starts.", 600, 0, 5000, 50),
  t.ms("game.reaction.slowMs", "Reaction: too slow after", "No hand this long after GO and the round is lost. Higher is more forgiving.", 3000, 500, 20000, 100),
  t.ms("game.reaction.falseMs", "Reaction: pause after a false start", "The pause after a false start before the round restarts.", 1800, 200, 10000, 100),
  t.ms("game.reaction.resultMs", "Reaction: pause after a round", "The pause after your time shows before the next round.", 2200, 200, 10000, 100),
  t.ms("game.reaction.slowPauseMs", "Reaction: pause after too slow", "The pause after a too-slow round.", 1500, 200, 10000, 100),
  t.ms("game.reaction.superMs", "Reaction: “Superhuman” under", "Times under this get his top praise.", 250, 50, 2000, 10),
  t.ms("game.reaction.lightningMs", "Reaction: “Lightning fast” under", "Times under this (and above the top) get his second praise.", 350, 50, 2000, 10),
  t.ms("game.reaction.quickMs", "Reaction: “Quick” under", "Times under this get his third praise.", 500, 50, 3000, 10),
  t.ms("game.reaction.okMs", "Reaction: “Not bad” under", "Times under this get “not bad”; slower ones get teased.", 800, 50, 5000, 10),

  // ---------- finger math ----------
  t.num("game.math.questions", "Finger math: questions", "How many sums a game has.", 10, 1, 50, 1),
  t.num("game.math.winAt", "Finger math: right answers to win", "Right answers that count as a win. Higher is harder.", 7, 1, 50, 1),
  t.ms("game.math.startMs", "Finger math: wait before question one", "The pause after the rules before the first sum.", 2500, 0, 10000, 100),
  t.ms("game.math.timeMs", "Finger math: time per question", "Time you have to show each answer. Higher is more relaxed.", 12000, 2000, 60000, 500),
  t.ms("game.math.acceptMs", "Finger math: earliest answer", "Fingers shown sooner than this after a question don't count.", 600, 0, 5000, 50),
  t.ms("game.math.wrongAfterMs", "Finger math: wrong answers count after", "A wrong count only counts as your answer after this long. Higher gives more time to fix it.", 3000, 0, 20000, 100),
  t.ms("game.math.holdWrongMs", "Finger math: hold a wrong answer", "How long a steady wrong count must hold to count as your answer.", 1500, 200, 10000, 100),
  t.ms("game.math.pauseMs", "Finger math: pause between questions", "The pause after an answer before the next sum.", 1800, 200, 10000, 100),
  t.num("game.math.plusOnly", "Finger math: additions only for the first", "How many first questions are always additions before minus sums can come.", 3, 0, 50, 1),
  t.num("game.math.hardFrom", "Finger math: bigger numbers after", "How many questions before he uses bigger numbers.", 6, 0, 50, 1),
  t.num("game.math.easyMax", "Finger math: biggest number at first", "The largest number in the early sums.", 5, 1, 9, 1),
  t.num("game.math.hardMax", "Finger math: biggest number later", "The largest number once sums get bigger.", 9, 1, 9, 1),

  // ---------- air drawing ----------
  t.ms("game.draw.penUpMs", "Air drawing: pen up to finish", "Stop pointing this long and the drawing counts as done. Higher gives more time between strokes.", 900, 200, 5000, 50),
  t.num("game.draw.smoothing", "Air drawing: pen smoothing", "How much the pen steadies a shaky finger. Higher is smoother but trails behind; 0 follows exactly.", 0.5, 0, 0.95, 0.05),
  t.num("game.draw.shapes", "Air drawing: shapes per game", "How many shapes and numbers he asks for.", 5, 1, 30, 1),
  t.num("game.draw.shapesWin", "Air drawing: shapes right to win", "Shapes drawn right that count as a win.", 3, 1, 30, 1),
  t.num("game.draw.wordRounds", "Air drawing: words per game", "How many words you spell in letters mode.", 2, 1, 20, 1),
  t.num("game.draw.shapeMatch", "Air drawing: shape match needed", "How close a drawn shape or number must be to count. Higher is stricter.", 0.35, 0.05, 0.95, 0.01),
  t.num("game.draw.letterMatch", "Air drawing: letter match needed", "How close a drawn letter must be to count. Higher is stricter.", 0.3, 0.05, 0.95, 0.01),
  t.num("game.draw.commandMatch", "Air drawing: command match needed", "How close an air command (check, X, circle, arrow) must be to run. Higher avoids mistakes.", 0.45, 0.05, 0.95, 0.01),
  t.ms("game.draw.nextShapeMs", "Air drawing: pause before the next shape", "The pause after a shape before he asks for the next one.", 1500, 200, 10000, 100),
  t.ms("game.draw.nextWordMs", "Air drawing: pause before the next word", "The pause after a spelled word before the next one.", 1800, 200, 10000, 100),
  t.ms("game.draw.cardMs", "Air drawing: card redraw every", "How often the card redraws your strokes. Lower is smoother; higher sends less.", 200, 50, 2000, 50),
];
