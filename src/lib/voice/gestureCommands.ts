// Gestures hub by voice (zero tokens; spec docs/superpowers/specs/2026-12-27-gestures-hub.md): change what a
// gesture does, turn gestures on or off, switch or save gesture profiles, open the quick menu, practice, and the
// gesture doctor ("open the gesture doctor", "that was a swipe left", "missed: point right"). Phrases
// only: camera/hub/voiceParse.ts reads the words (strict: anything that doesn't name a gesture falls through to
// the other phrases), camera/hub/voiceRun.ts does the work through the "camera" action (op "ghub").
// Installed with the camera phrases (cameraCommands.ts, one line). Tests: tests/ui/gestureHubVoice.test.mjs.
import type { Step } from "./commands.ts";
import { addCatalog, CATALOG, type CatalogEntry } from "./catalog.ts";
import { parseHub } from "../camera/hub/voiceParse.ts";

type Slots = Record<string, string>;
/** Taught gestures' names, so "make spock open music" works (kept in step by the hub when it loads them). */
export const hubVoice: { customs: { id: string; name: string }[] } = { customs: [] };
const N = "[hey] [argus|vio|axo|axolotl|holo|crt bot|bot|companion|buddy|omnex] ";
const run = (text: string): Step | null => {
  const cmd = parseHub(text, hubVoice.customs);
  return cmd ? { action: "camera", args: { op: "ghub", arg: JSON.stringify(cmd) } } : null;
};
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Camera", describe, example, phrases, to });

export const GESTURE_HUB_CATALOG: CatalogEntry[] = [
  E("gesture quick menu", "open the gesture menu", [N + "[open|show|bring up|pull up] [me] [the|my] [quick] (gesture|gestures) [quick] menu", N + "[open|show] [the|my] quick (gesture|gestures)"], () => run("open the gesture menu")),
  E("switch gesture profile", "switch gestures to gaming", [N + "(switch|change|set|put) [my|the] (gesture|gestures) [profile] (to|for) {name}", N + "(use|load|switch to) [the|my] {name} (gesture|gestures) [profile]", N + "(gesture|gestures) (profile|set|mode) {name}"], (s) => run(`switch gestures to ${s.name}`)),
  E("save gestures as a profile", "save my gestures as movie night", [N + "save [my|these|the|this] (gesture|gestures|gesture profile|gesture set) as {name}"], (s) => run(`save my gestures as ${s.name}`)),
  E("change what a gesture does", "make thumbs up pause the music", [N + "(make|set|change|have) {rest}"], (s) => run(`make ${s.rest}`)),
  E("add an action to a gesture", "also make thumbs up confirm", [N + "also (make|set|have) {rest}", N + "add {rest}"], (s) => (s.rest.includes(" to ") && !/^(make|set|have) /.test(s.rest) ? run(`add ${s.rest}`) : run(`also make ${s.rest}`))),
  E("a gesture should do something", "thumbs up should pause the music", [N + "{g} should {rest}"], (s) => run(`${s.g} should ${s.rest}`)),
  E("turn a gesture off", "turn off swipe for windows", [N + "(turn|switch) off {rest}", N + "disable {rest}", N + "(turn|switch) {rest} off"], (s) => run(`turn off ${s.rest}`)),
  E("turn a gesture on", "turn on the peace sign", [N + "(turn|switch) on {rest}", N + "enable {rest}", N + "(turn|switch) {rest} on"], (s) => run(`turn on ${s.rest}`)),
  E("stop a gesture doing something", "stop thumbs up from liking songs", [N + "stop {g} from {rest}"], (s) => run(`stop ${s.g} from ${s.rest}`)),
  E("practice gestures", "practice thumbs up", [N + "[lets|let me] (practice|practise) [my|the] {rest}"], (s) => run(`practice ${s.rest}`)),
  E("what a gesture does", "what does wave do", [N + "what (does|do) [the|my|a] {g} do [now]"], (s) => run(`what does ${s.g} do`)),
  // Gesture doctor (spec 2026-12-27-gesture-doctor.md).
  E("open the gesture doctor", "open the gesture doctor", [N + "[open|start|show|run|launch] [up] [the|my] (gesture|gestures) doctor", N + "(fix|tune up) [my|the] gestures"], () => run("open the gesture doctor")),
  E("tell the camera it missed a gesture", "that was a swipe left", [N + "that was [supposed to be|meant to be] {rest}", N + "i [just] (did|made|was doing) {rest}", N + "[you|it] missed [my] {rest}", N + "you (didnt|did not) (see|catch) [my] {rest}"], (s) => run(`missed ${s.rest}`)),
  E("a gesture didn't work", "the swipe left didn't work", [N + "{rest} (didnt work|did not work|was missed|got missed)"], (s) => run(`${s.rest} didnt work`)),
];

let done = false;
/** Puts the phrases in, first in the list (they only answer when a gesture is named). */
export function installGestureHubVoice() {
  if (done) return;
  done = true;
  addCatalog(GESTURE_HUB_CATALOG);
  for (const e of GESTURE_HUB_CATALOG) CATALOG.splice(CATALOG.indexOf(e), 1);
  CATALOG.unshift(...GESTURE_HUB_CATALOG);
}
