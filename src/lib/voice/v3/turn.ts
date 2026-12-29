// Smart end of turn (Live conversation, step 1.3): how long a silence ends what the owner is saying, from the words so
// far and not only the silence. An unfinished sentence ("set a timer for", "open Spotify and", "um") waits longer; a
// finished command ends sooner. Worked out again at every partial text, so going on after a finished-looking start
// ("open Notepad … and Spotify") gets its time back. Pure; in the start-up bundle (the controller calls it), so it
// stays small. Tests: tests/ui/smartTurn.test.mjs.
import { normalize } from "../text.ts";

/** A complete command ends after this much silence. */
export const FAST_END_MS = 250;
/** Extra time for an unfinished sentence, and the longest wait. */
const MORE_MS = 900;
const MAX_MS = 1800;

/** Words a sentence doesn't end on. */
const HANGING = /(?:^|\s)(?:and|or|but|so|then|because|if|when|while|until|the|a|an|my|your|this|to|for|at|in|on|with|of|from|about|into|by|um+|uh+|er+|hmm+|like|is|are|was|set|open|play|remind me|tell me|call|named|called|plus|minus|times|divided by|between|percent of|actually|wait|also|maybe|that)$/;
/** Never the end, even when the words so far already run something ("switch to the" would look for an app "the"). */
const NEVER_LAST = /(?:^|\s)(?:and|or|then|the|a|an|my|your|for|to|of|from|with|by|called|named|saying|about|into|um+|uh+|er+)$|^(?:remember|note)\b.*\bis$/;
/** Commands that end in the owner's own words: more may follow ("remind me to call Mom … at five"). */
const OPEN_ENDED = new Set(["reminder", "new_note", "send_message", "type_text", "search", "web_search", "play_media", "timer", "code_send", "new_chat"]);

export const hanging = (text: string) => HANGING.test(normalize(text));

/** turnPause from what voice control decided about the words so far. */
export const decidedPause = (text: string, d: { kind: string; steps?: { action: string }[] }, pause: number) => turnPause(text, d.kind === "run" ? (d.steps ?? []).map((s) => s.action) : [], pause);

/** The silence that ends the turn, ms. `runs`: the actions the words so far would run (empty = not a command yet). */
export function turnPause(text: string, runs: string[], pause: number): number {
  const open = !runs.length || runs.some((a) => OPEN_ENDED.has(a));
  if (NEVER_LAST.test(normalize(text)) || (open && hanging(text))) return Math.max(pause, Math.min(MAX_MS, pause + MORE_MS));
  return open ? pause : Math.min(FAST_END_MS, pause);
}
