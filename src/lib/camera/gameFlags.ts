// Camera games: a flag the voice phrases read (tiny and standalone, so the games and the voice table share it
// without one loading the other): a game waits for a spoken answer ("is it happy?", "yes").
export const gameVoice = { guessing: false, full: false };
// `full` (Part 5 word games): everything said goes to the game word for word ("is it alive?"), except the phrases
// that stop or start a game.
