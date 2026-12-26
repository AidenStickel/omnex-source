// Tune everything: Part 5's companion games (src/lib/camera/games/g*.ts for trivia, guess the song, hangman, word
// chain, riddles, 20 questions, memory sequence, tic-tac-toe, Connect 4, math sprint, sliding puzzle, dance battle,
// boxing): opponent strength, voice play, rounds, timings and difficulty numbers. Lines are in games5.ts.
import { tuneDefs } from "../tuneKit.ts";

const t = tuneDefs("Games");

export const DEFS = [
  // ---------- every Part 5 game ----------
  t.pick("game.strength", "Opponent strength", "How hard he plays. Adaptive learns from your results and keeps games close.", "adaptive", ["easy", "normal", "hard", "adaptive"], ["Easy", "Normal", "Hard", "Adaptive"]),
  t.num("game.adaptRate", "Adaptive: how fast he adjusts", "How much one result moves his strength. Higher reacts faster.", 0.12, 0.02, 0.5, 0.01),
  t.pick("game.input.camera", "Fingers and signs in puzzle games", "Auto lets tic-tac-toe, Connect 4, math sprint and memory read your fingers when camera games are on. Off keeps them mouse and voice only.", "auto", ["auto", "off"], ["Auto", "Off"]),
  t.pick("game.voice.listen", "Listen for answers", "When the microphone opens by itself after his question: voice-only games, every game, or never.", "voice", ["voice", "always", "never"], ["Voice-only games", "Every game", "Never"]),
  t.ms("game.voice.msPerChar", "Wait per letter he says", "How long he waits per letter of his line before listening. Higher waits longer.", 55, 20, 150, 5),
  t.on("game.ai", "Home AI adds questions", "Trivia, riddles and 20 questions may ask the home AI for fresh questions and answer checks. The built-in questions always work.", true),
  t.ms("game.ai.timeoutMs", "Home AI: wait at most", "How long a game waits for the home AI before using the built-in questions.", 4000, 500, 20000, 250),
  t.ms("game.board.botDelayMs", "His thinking pause", "How long he 'thinks' before his move in board games.", 700, 0, 5000, 50),
  t.ms("game.point.holdMs", "Point and hold to choose", "How long you point at a square or column for it to count.", 1000, 300, 4000, 50),

  // ---------- word and trivia ----------
  t.pick("game.trivia.topic", "Trivia: topic", "The quiz topic. My offline wikis uses the Library; my projects uses your projects and Omnex's releases.", "all", ["all", "science", "geography", "history", "nature", "culture", "music", "sports", "food", "tech", "wiki", "projects"]),
  t.num("game.trivia.count", "Trivia: questions", "Questions in one quiz.", 10, 3, 30, 1),
  t.secs("game.trivia.secs", "Trivia: time per question", "Seconds to answer. Less is harder.", 20, 5, 120),
  t.on("game.trivia.choices", "Trivia: show choices", "Four answers to pick from. Off asks for the answer itself (voice-only games never show choices).", true),
  t.odds("game.trivia.aiShare", "Trivia: home AI questions", "The share of questions the home AI writes when it's running.", 0.2),
  t.num("game.song.rounds", "Guess the song: rounds", "Songs in one game.", 5, 1, 20, 1),
  t.secs("game.song.secs", "Guess the song: time per song", "Seconds to guess.", 30, 5, 120),
  t.on("game.song.artist", "Guess the song: artist counts", "Naming the artist counts as a right answer too.", false),
  t.num("game.hangman.lives", "Hangman: wrong guesses allowed", "Misses before you lose.", 6, 3, 12, 1),
  t.on("game.chain.strict", "Word chain: known words only", "Only words he knows count. Off accepts any real-looking word.", false),
  t.secs("game.chain.secs", "Word chain: time per word", "Seconds to find a word.", 20, 5, 120),
  t.num("game.riddle.count", "Riddles: riddles per game", "Riddles in one game.", 5, 1, 20, 1),
  t.num("game.riddle.tries", "Riddles: tries per riddle", "Guesses before he tells you.", 3, 1, 10, 1),
  t.num("game.twenty.max", "20 questions: questions", "Questions allowed (guesses count).", 20, 5, 40, 1),
  t.pick("game.twenty.who", "20 questions: who thinks", "Who thinks of something by default.", "him", ["him", "you"], ["He thinks, you ask", "You think, he asks"]),

  // ---------- brain and puzzle ----------
  t.pick("game.memory.kind", "Memory: what he shows", "Colors and sounds, or hand signs (signs need camera games on).", "colors", ["colors", "signs"], ["Colors and sounds", "Hand signs"]),
  t.ms("game.memory.showMs", "Memory: each step shows for", "How long each step lights up at first.", 700, 150, 3000, 50),
  t.ms("game.memory.floorMs", "Memory: fastest step", "Steps never show shorter than this.", 250, 100, 2000, 25),
  t.ms("game.memory.stepMs", "Memory: faster each round by", "How much quicker each round gets.", 40, 0, 300, 5),
  t.pick("game.board.first", "Board games: who starts", "Who moves first in tic-tac-toe and Connect 4.", "alternate", ["you", "him", "alternate"], ["You", "Him", "Take turns"]),
  t.secs("game.sprint.secs", "Math sprint: length", "Seconds in one sprint.", 60, 15, 300),
  t.num("game.slide.size", "Sliding puzzle: size", "Tiles per side (3 is 8 tiles, 4 is 15).", 3, 3, 5, 1),
  t.num("game.slide.moves", "Sliding puzzle: shuffle moves", "Random slides to shuffle. More is harder.", 60, 10, 400, 5),

  // ---------- camera and body ----------
  t.num("game.dance.bpm", "Dance: beat", "Beats per minute when no music is playing. Higher is faster.", 100, 60, 180, 2, "bpm"),
  t.num("game.dance.rounds", "Dance: moves per battle", "Moves to copy in one dance battle.", 12, 4, 40, 1),
  t.num("game.dance.beatsPerMove", "Dance: beats per move", "Beats between his moves. Fewer is faster.", 4, 2, 8, 1),
  t.ms("game.dance.earlyMs", "Dance: early allowed", "How early before the beat a move still counts.", 300, 0, 1500, 25),
  t.ms("game.dance.lateMs", "Dance: late allowed", "How late after the beat a move still counts.", 900, 100, 3000, 25),
  t.ms("game.dance.perfectMs", "Dance: perfect within", "A move this close to the beat is perfect.", 250, 50, 1000, 25),
  t.num("game.dance.freezeMax", "Freeze: stillness", "How much you may move while frozen (shoulder widths a second). Lower is stricter.", 0.6, 0.1, 3, 0.05),
  t.ms("game.dance.freezeMs", "Freeze: freeze lasts", "How long each freeze lasts.", 2500, 1000, 8000, 100),
  t.on("game.dance.music", "Freeze: pause my music", "Freeze dance pauses and resumes the music you're playing. Off uses his own beat.", true),
  t.num("game.box.rounds", "Boxing: rounds", "Targets and throws in one boxing game.", 20, 5, 60, 1),
  t.num("game.box.speed", "Boxing: punch speed", "How fast a punch must be (shoulder widths a second). Higher needs harder punches.", 1.5, 0.5, 6, 0.1),
  t.odds("game.box.throwOdds", "Boxing: his throws", "The share of rounds where he throws and you dodge.", 0.35),
  t.ms("game.box.windowMs", "Boxing: time to punch", "How long a target stays.", 1600, 500, 5000, 50),
  t.num("game.box.dodgeShift", "Boxing: dodge distance", "How far your head must move to dodge (shoulder widths).", 0.35, 0.1, 1.5, 0.05),
];
