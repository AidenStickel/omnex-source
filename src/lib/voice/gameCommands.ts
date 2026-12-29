// Companion games Part 5 by voice (zero tokens): "let's play trivia", "quiz me on history", "play hangman", "tic tac
// toe", "guess the song", "twenty questions", "I'm thinking of something", "freeze dance"… and the same games
// voice-only ("trivia by voice", "quiz me while I work"). While a word game runs, everything said goes to it word
// for word ("is it alive?", "Paris"), except the phrases that stop or start a game. These games don't need the
// camera, so they work with camera games off. Installed with the camera phrases (cameraCommands.ts). Tests:
// tests/ui/games2Voice.test.mjs.
import type { Step } from "./commands.ts";
import type { CatalogEntry } from "./catalog.ts";
import { gameVoice } from "../camera/gameFlags.ts";

type Slots = Record<string, string>;
const N = "[hey] [vio|axo|axolotl|holo|crt bot|bot|companion|buddy|omnex] ";
const L = "[lets|let us|can we|i want to|i wanna] ";
const st = (op: string, arg = ""): Step => ({ action: "camera", args: { op, arg } });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Camera", describe, example, phrases, to });
const VOICE = "(by voice|voice only|with my voice|while i work|while im working|without the screen|no screen)";

/** "quiz me on history" → "history"; unknown words → "" (the setting's topic). */
export function topicOf(words: string): string {
  const w = words.toLowerCase();
  const map: [RegExp, string][] = [
    [/scien|space|planet|physics|chemistry|biology/, "science"], [/geograph|countr|capital|map|world/, "geography"], [/histor/, "history"],
    [/animal|nature|plant/, "nature"], [/book|art|movie|film|literature|paint/, "culture"], [/music|song|band/, "music"], [/sport|game/, "sports"],
    [/food|cook|drink/, "food"], [/tech|computer|program|coding/, "tech"], [/wiki|library|offline/, "wiki"], [/project|omnex/, "projects"],
  ];
  return map.find(([re]) => re.test(w))?.[1] ?? "";
}

/** One game's phrases, plain and voice-only. */
function game(id: string, describe: string, example: string, phrases: string[]): CatalogEntry[] {
  return [
    E(`${describe} (voice only)`, `${example} by voice`, phrases.map((p) => `${N}${p} ${VOICE}`), () => st("game", `${id}:voice`)),
    E(describe, example, phrases.map((p) => N + p), () => st("game", id)),
  ];
}

export const GAME_PHRASES: CatalogEntry[] = [
  E("trivia on a topic (voice only)", "quiz me on history while i work", [`${N}${L}(quiz me|play trivia|do a quiz|have a quiz) (on|about) {topic} ${VOICE}`], (s) => st("game", `trivia:${topicOf(s.topic ?? "")}:voice`.replace("::", ":"))),
  E("trivia on a topic", "quiz me on history", [`${N}${L}(quiz me|play trivia|do a quiz|have a quiz|ask me questions) (on|about) {topic}`, `${N}${L}play {topic} trivia`], (s) => (topicOf(s.topic ?? "") ? st("game", `trivia:${topicOf(s.topic ?? "")}`) : null)),
  ...game("trivia", "trivia quiz", "lets play trivia", [`${L}play (trivia|a trivia game|a quiz|quiz)`, "(trivia|quiz) (time|game)", "quiz me", "trivia", `${L}(do|have) a (quiz|trivia quiz)`]),
  ...game("song", "guess the song", "guess the song", [`${L}play guess the (song|tune)`, "guess the (song|tune)", "name that (tune|song)", `${L}play name that tune`]),
  ...game("hangman", "hangman", "lets play hangman", [`${L}play hangman`, "hangman", "hang man"]),
  ...game("chain", "word chain", "lets play word chain", [`${L}play (word chain|the word chain game|a word game)`, "word chain [game]"]),
  ...game("riddle", "riddles", "tell me a riddle", [`(tell|give|ask) me (a riddle|riddles|some riddles)`, `${L}(play|do) riddles`, "riddle (time|game|me this)", "riddles"]),
  ...game("twenty:you", "20 questions, you think of something", "im thinking of something", ["(im|i am) thinking of something", "guess what (im|i am) thinking [of]", "you guess what (im|i am) thinking [of]"]),
  ...game("twenty", "20 questions", "lets play twenty questions", [`${L}play (twenty|20) questions`, "(twenty|20) questions"]),
  ...game("memory", "memory sequence", "lets play memory", [`${L}play (memory|the memory game|memory sequence|a memory game)`, "memory (game|sequence)"]),
  ...game("ttt", "tic-tac-toe", "lets play tic tac toe", [`${L}play (tic tac toe|tictactoe|tic-tac-toe|noughts and crosses|naughts and crosses|x and o)`, "(tic tac toe|tictactoe|tic-tac-toe|noughts and crosses)"]),
  ...game("c4", "Connect 4", "lets play connect four", [`${L}play connect (4|four)`, "connect (4|four)"]),
  ...game("sprint", "math sprint", "lets do a math sprint", [`${L}(play|do) [a] (math|maths) sprint`, "(math|maths) sprint", "speed (math|maths)", `${L}(do|play) mental (math|maths)`]),
  ...game("slide", "sliding puzzle", "lets play the sliding puzzle", [`${L}play [the|a] (sliding|slide) puzzle`, "(sliding|slide) puzzle"]),
  E("freeze dance", "lets play freeze dance", [`${N}${L}play freeze dance`, `${N}freeze dance`], () => st("game", "dance:freeze")),
  E("dance battle", "lets have a dance battle", [`${N}${L}(have|do|play) a dance (battle|off)`, `${N}dance (battle|off)`, `${N}${L}play [the] dance game`], () => st("game", "dance")),
  E("boxing / dodge", "lets box", [`${N}${L}(box|play boxing|do some boxing|play the boxing game)`, `${N}boxing [game]`, `${N}${L}play dodge`], () => st("game", "box")),
  // Stopping works for these games even while camera games are off (the camera table's phrase steps aside then).
  E("stop the game", "stop the game", ["(stop|end|quit|exit) [the] [word|quiz|trivia] game", "game over", "i quit", "stop [the] quiz"], () => st("game", "stop")),
];

const NOT_ANSWER = /^(?:(?:hey )?(?:crt bot|bot|companion) )?(?:(?:stop|end|quit|exit) (?:the )?(?:\w+ )?game|game over|i quit|(?:lets|let us) play\b|play (?:a |the )?\w+ game\b|stop (?:the )?quiz)/;

/** While a Part 5 word game runs, what was said goes to it word for word. */
export const GAME_ANSWER: CatalogEntry = E("answer a word game", "paris", ["{said}"], (s) =>
  gameVoice.full && s.said && !NOT_ANSWER.test(s.said.toLowerCase()) ? st("game", `say:${s.said}`) : null,
);
