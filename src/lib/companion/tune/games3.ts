// Tune everything: what he says and shows in the camera games, part 2 (copy me / mirror dance, guess my face,
// reaction speed, finger math, air drawing) and the words for Simon's orders, the copy-me moves and the faces.
// Lines may hold {placeholders} that the game fills in. Defaults are the lines the code used before.
import { tuneDefs } from "../tuneKit.ts";

const t = tuneDefs("Games");
const act = <I extends string>(id: I, say: string) => t.text(`game.simon.act.${id}` as `game.simon.act.${I}`, `Simon order: ${say}`, "The words for this order in Simon says.", say, 80);
const move = <I extends string>(id: I, say: string) => t.text(`game.copy.move.${id}` as `game.copy.move.${I}`, `Copy me move: ${say}`, "What he calls this move in copy me.", say, 80);
const face = <I extends string>(id: I, word: string) => t.text(`game.charades.face.${id}` as `game.charades.face.${I}`, `Face word: ${word}`, "His word for this face in guess my face (“Are you …?”).", word, 40);

export const DEFS = [
  // ---------- copy me / mirror dance ----------
  t.lines("game.copy.intro", "Copy me: rules", "What he says when copy me starts.", ["Copy me! Do what I do."]),
  t.lines("game.copy.introCard", "Copy me: rules on the card", "The card line at the start.", ["Do what I do!"]),
  t.lines("game.copy.prompt", "Copy me: a move", "Said with each move. {move} is the move.", ["Copy me: {move}"]),
  t.lines("game.copy.step", "Copy me: move count on the card", "{n} is the move number, {total} how many there are.", ["Copy me! ({n} of {total})"]),
  t.lines("game.copy.got", "Copy me: you copied it", "Said when you copy a move; they take turns.", ["Yes!", "Nailed it!", "Perfect copy!"]),
  t.lines("game.copy.gotCard", "Copy me: you copied it, on the card", "The card line when you copy a move.", ["You got it!"]),
  t.lines("game.copy.slow", "Copy me: too slow", "The card line when time runs out on a move.", ["Too slow! Next one."]),
  t.lines("game.copy.mirror", "Mirror dance: rules", "Said when you start leading.", ["Now you lead! Dance, clap, nod, and I'll copy you."]),
  t.lines("game.copy.mirrorCard", "Mirror dance: rules on the card", "{secs} is how long the mirror dance lasts.", ["Now you lead! I'll copy you for {secs} seconds."]),
  t.lines("game.copy.final", "Copy me: game over", "{got} is the moves you copied, {total} how many he showed.", ["Great dancing! You copied {got} of my {total} moves."]),

  // ---------- guess my face ----------
  t.lines("game.charades.intro", "Guess my face: rules", "What he says when the game starts.", ["Guess my face! We take turns."]),
  t.lines("game.charades.introCard", "Guess my face: rules on the card", "The card line at the start.", ["We take turns: you act, I guess, then I act."]),
  t.lines("game.charades.yourTurn", "Guess my face: your turn", "Said when it's your turn to act.", ["Your turn! Make a face and hold it."]),
  t.lines("game.charades.yourTurnCard", "Guess my face: your turn, on the card", "The card line when it's your turn.", ["Make a face. I'll guess!"]),
  t.lines("game.charades.myTurn", "Guess my face: his turn", "Said when he acts a face.", ["My turn! What face am I making?"]),
  t.lines("game.charades.myTurnCard", "Guess my face: his turn, on the card", "The card line when he acts.", ["Guess my face! Say it, or make the same face."]),
  t.lines("game.charades.ask", "Guess my face: his guess", "{face} is the face he thinks you made.", ["Are you {face}?"]),
  t.lines("game.charades.unsure", "Guess my face: he couldn't tell", "Said when he couldn't read your face.", ["Hmm, I couldn't tell. Was it a surprised face?"]),
  t.lines("game.charades.askCard", "Guess my face: how to answer", "The card line while he waits for yes or no.", ["Nod or thumbs up for yes, shake for no."]),
  t.lines("game.charades.right", "Guess my face: he guessed right", "Said when you say his guess was right.", ["Yes! I'm good at this."]),
  t.lines("game.charades.rightCard", "Guess my face: he guessed right, on the card", "The card line when his guess was right.", ["I got it!"]),
  t.lines("game.charades.wrong", "Guess my face: he guessed wrong", "Said when his guess was wrong.", ["Hmm, I'll get the next one."]),
  t.lines("game.charades.wrongCard", "Guess my face: he guessed wrong, on the card", "The card line when his guess was wrong.", ["Aw, I'll get the next one."]),
  t.lines("game.charades.youRight", "Guess my face: you guessed right", "{face} is the face he made.", ["Yes! I was {face}."]),
  t.lines("game.charades.youRightCard", "Guess my face: you guessed right, on the card", "{face} is the face he made.", ["Yes, {face}!"]),
  t.lines("game.charades.youWrong", "Guess my face: you guessed wrong", "{face} is the face he made.", ["I was {face}!"]),
  t.lines("game.charades.youWrongCard", "Guess my face: you guessed wrong, on the card", "{face} is the face he made.", ["It was {face}!"]),
  t.lines("game.charades.win", "Guess my face: you win", "{me} is your points, {him} his.", ["You win, {me} to {him}! Great face reading."]),
  t.lines("game.charades.lose", "Guess my face: he wins", "{me} is your points, {him} his.", ["I win, {him} to {me}!"]),
  t.lines("game.charades.tie", "Guess my face: a tie", "{me} is the points each.", ["A tie, {me} all!"]),

  // ---------- reaction speed ----------
  t.lines("game.reaction.intro", "Reaction: rules", "What he says when the game starts.", ["Reaction speed! Show your open hand the moment I say go."]),
  t.lines("game.reaction.intro2", "Reaction: rules, two players", "What he says when a two-player game starts.", ["Reaction speed, two players! First open hand after go wins."]),
  t.lines("game.reaction.introCard", "Reaction: rules on the card", "The card line at the start.", ["Show your open hand the moment I say GO."]),
  t.lines("game.reaction.introCard2", "Reaction: rules on the card, two players", "The card line at the start of a two-player game.", ["First open hand after GO wins the round."]),
  t.lines("game.reaction.ready", "Reaction: round on the card", "{n} is the round, {total} how many there are.", ["Round {n} of {total}. Show your open hand on GO!"]),
  t.text("game.reaction.handDown", "Reaction: hands down word", "The big card word while you put your hands down.", "Hand down…", 40),
  t.text("game.reaction.waitWord", "Reaction: wait word", "The big card word while you wait for GO.", "Wait for it…", 40),
  t.text("game.reaction.goWord", "Reaction: GO word", "The big card word when it's time.", "GO!", 40),
  t.text("game.reaction.slowWord", "Reaction: too slow word", "The big card word when nobody reacted in time.", "Too slow!", 40),
  t.lines("game.reaction.slowCard", "Reaction: too slow, on the card", "{secsWord} is the time limit in seconds as a word ({SecsWord} with a capital), {secs} as a number.", ["{SecsWord} seconds passed."]),
  t.lines("game.reaction.falseStart", "Reaction: false start", "Said when a hand shows before GO.", ["False start!"]),
  t.lines("game.reaction.falseCard", "Reaction: false start, on the card", "The card line after a false start.", ["Wait for GO."]),
  t.lines("game.reaction.result", "Reaction: your time", "{ms} is your time, {word} his comment on it.", ["{ms} milliseconds. {word}"]),
  t.lines("game.reaction.result2", "Reaction 2 players: round winner", "{p} is who won the round, {ms} the time.", ["Player {p}, {ms} milliseconds!"]),
  t.lines("game.reaction.final", "Reaction: game over", "{ms} is your best time, {word} his comment on it.", ["Your best was {ms} milliseconds. {word}"]),
  t.lines("game.reaction.none", "Reaction: no clean rounds", "Said when every round was a false start or too slow.", ["No clean rounds this time. Try again!"]),
  t.lines("game.reaction.final2", "Reaction 2 players: game over", "{p1} and {p2} are the scores, {verdict} who won.", ["Final score: player 1 {p1}, player 2 {p2}. {verdict}"]),
  t.lines("game.reaction.tie2", "Reaction 2 players: a tie", "Fills {verdict} when the scores are even.", ["A tie!"]),
  t.lines("game.reaction.winner2", "Reaction 2 players: a winner", "Fills {verdict}. {p} is the winner.", ["Player {p} wins!"]),
  t.lines("game.reaction.wordSuper", "Reaction: superhuman praise", "His comment on the fastest times.", ["Superhuman!"]),
  t.lines("game.reaction.wordLightning", "Reaction: lightning praise", "His comment on very fast times.", ["Lightning fast!"]),
  t.lines("game.reaction.wordQuick", "Reaction: quick praise", "His comment on fast times.", ["Quick!"]),
  t.lines("game.reaction.wordOk", "Reaction: not bad", "His comment on middling times.", ["Not bad."]),
  t.lines("game.reaction.wordSlow", "Reaction: slow tease", "His comment on slow times.", ["A bit sleepy?"]),

  // ---------- finger math ----------
  t.lines("game.math.intro", "Finger math: rules", "What he says when the game starts.", ["Finger math! Show me the answer with your fingers."]),
  t.lines("game.math.introCard", "Finger math: rules on the card", "The card line at the start.", ["Answer with your fingers. Two hands go up to 10."]),
  t.lines("game.math.ask", "Finger math: a question", "{sum} is the sum in words (“2 plus 3”).", ["What's {sum}?"]),
  t.lines("game.math.askCard", "Finger math: question on the card", "{n} is the question number, {total} how many there are.", ["Question {n} of {total}. Show the answer on your fingers."]),
  t.lines("game.math.right", "Finger math: right answer", "Said after a right answer; they take turns.", ["Yes!", "Correct!", "You got it!"]),
  t.lines("game.math.rightCard", "Finger math: right, on the card", "{answer} is the answer.", ["Yes, {answer}!"]),
  t.lines("game.math.wrong", "Finger math: wrong answer", "{answer} is the right answer.", ["Not quite, it's {answer}."]),
  t.lines("game.math.wrongCard", "Finger math: wrong, on the card", "{answer} is the right answer.", ["It's {answer}."]),
  t.lines("game.math.final", "Finger math: game over", "{right} is the right answers, {total} the questions.", ["You got {right} out of {total}!"]),
  t.lines("game.math.perfect", "Finger math: all right", "Added to the result when every answer was right.", ["Perfect!"]),

  // ---------- air drawing ----------
  t.lines("game.draw.intro", "Air drawing: pick a mode", "What he says when air drawing starts without a mode.", ["Air drawing! Hold up one finger for shapes, two for letters, three for a doodle, or four for air commands."]),
  t.lines("game.draw.introCard", "Air drawing: modes on the card", "The card line listing the modes.", ["1 = shapes & numbers · 2 = letters · 3 = doodle · 4 = commands"]),
  t.lines("game.draw.introHint", "Air drawing: hint on the card", "The hint under the card.", ["Hold up fingers to pick. Point to draw."]),
  t.lines("game.draw.drawIt", "Air drawing: draw this", "{what} is what to draw (“a circle”, “the number 3”).", ["Draw {what}!"]),
  t.lines("game.draw.nice", "Air drawing: good drawing", "Said when he recognizes your shape.", ["Yes! Nice drawing."]),
  t.lines("game.draw.looked", "Air drawing: wrong shape", "{guess} is what it looked like (“a star”, “a scribble”).", ["Hmm, that looked like {guess}."]),
  t.text("game.draw.scribble", "Air drawing: unknown shape word", "Fills {guess} when the drawing matched nothing.", "a scribble", 40),
  t.lines("game.draw.shapesFinal", "Air drawing: shapes game over", "{right} is the shapes drawn right, {total} how many he asked for.", ["You drew {right} of {total} right!"]),
  t.lines("game.draw.spell", "Air drawing: spell a word", "{letters} is the word letter by letter, {word} the word.", ["Spell {letters}. One letter at a time."]),
  t.lines("game.draw.spellCard", "Air drawing: spell, on the card", "{word} is the word.", ["Spell {word}, one letter at a time."]),
  t.lines("game.draw.spelled", "Air drawing: word done", "{word} is the word you spelled.", ["{word}! You spelled it."]),
  t.lines("game.draw.lettersFinal", "Air drawing: letters game over", "{right} is the letters drawn right.", ["Great writing! {right} letters."]),
  t.lines("game.draw.retry", "Air drawing: wrong letter", "{guess} is what it looked like, {want} the letter to draw.", ["That looked like {guess}. Try {want} again."]),
  t.lines("game.draw.retryUnsure", "Air drawing: unreadable letter", "{want} is the letter to draw.", ["Try {want} again."]),
  t.lines("game.draw.doodle", "Air drawing: doodle mode", "Said when a free doodle starts.", ["Doodle anything! Say save the drawing, or what did I draw."]),
  t.lines("game.draw.doodleCard", "Air drawing: doodle, on the card", "The card line for a free doodle.", ["Draw anything. Say “save the drawing” or “what did I draw?”."]),
  t.lines("game.draw.commands", "Air drawing: commands mode", "Said when air commands start.", ["Air commands! Draw a check for yes, an X to cancel, a circle to repeat, an arrow for next."]),
  t.lines("game.draw.commandsCard", "Air drawing: commands, on the card", "The card line for air commands.", ["Check = yes · X = cancel · circle = repeat · arrow = next"]),
  t.lines("game.draw.unknownCmd", "Air drawing: unknown command", "The card line when an air command isn't recognized.", ["I didn't recognize that one."]),
  t.text("game.draw.cmdCheck", "Air command: check runs", "The voice command a drawn check runs.", "yes", 80),
  t.text("game.draw.cmdX", "Air command: X runs", "The voice command a drawn X runs.", "cancel", 80),
  t.text("game.draw.cmdCircle", "Air command: circle runs", "The voice command a drawn circle runs.", "say that again", 80),
  t.text("game.draw.cmdArrow", "Air command: arrow runs", "The voice command a drawn arrow runs.", "next", 80),
  t.lines("game.draw.words", "Air drawing: words to spell", "The words he asks you to spell in letters mode (letters A to Z only).", ["CAT", "SUN", "HI", "BOT", "FUN", "YES", "OK", "DOG"]),
  t.lines("game.draw.needDoodle", "Air drawing: not a doodle", "Said when you ask to save or guess outside a free doodle.", ["Switch to a free doodle first: start air drawing and hold up three fingers."]),
  t.lines("game.draw.saved", "Air drawing: doodle saved", "{file} is the picture's file name.", ["Saved your doodle: {file}"]),
  t.lines("game.draw.noIdea", "Air drawing: can't tell", "Said when the AI gives no answer about your doodle.", ["I can't tell what that is!"]),
  t.text("game.draw.aiPrompt", "Air drawing: question for the AI", "What he asks the AI about your doodle for “what did I draw?”.", "This is a simple drawing made in the air with a finger. What does it look like? Answer in one short sentence.", 500),

  // ---------- the words for Simon's orders ----------
  act("thumbsUp", "give a thumbs up"), act("peace", "make a peace sign"), act("palm", "show an open hand"), act("fist", "make a fist"),
  act("point", "point a finger"), act("ok", "make an OK sign"), act("rockOn", "make the rock-on sign"), act("nod", "nod your head"),
  act("shake", "shake your head"), act("lookLeft", "look to your left"), act("lookRight", "look to your right"), act("lookUp", "look up"),
  act("smile", "smile"), act("browRaise", "raise your eyebrows"), act("mouthOpen", "open your mouth wide"), act("wink", "wink"),
  act("armsUp", "put both arms up"), act("clap", "clap twice"),

  // ---------- the copy-me moves ----------
  move("thumbsUp", "Thumbs up!"), move("peace", "Peace sign!"), move("palm", "High five hand!"), move("nod", "Nod!"),
  move("shake", "Shake your head!"), move("smile", "Big smile!"), move("surprise", "Surprised face!"), move("browRaise", "Eyebrows up!"),
  move("armsUp", "Arms up!"), move("clap", "Clap!"),

  // ---------- the faces ----------
  face("smile", "happy"), face("surprise", "surprised"), face("sad", "sad"), face("angry", "angry"), face("kiss", "kissy"),
  face("tongue", "silly"), face("tired", "sleepy"),
];
