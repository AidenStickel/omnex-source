// Argus Hands by voice (zero tokens to match; spec 2026-12-27-argus-jarvis.md answers 6 and 12): operating apps on
// screen ("Argus, rename these files", "find the Bluetooth setting", "fill in this form", "show me how to…"), its
// three modes, "stop" / "go ahead" / "carry on" while it works, and games ("launch Valorant", "start my last game",
// "what games do I have", "record that", "screenshot", "mute Discord", "what's my FPS"). Installed after start-up
// by VoiceControl.tsx (one line); the work runs in src/lib/argus/hands/voiceOps.ts (loaded on first use).
// Screen tasks sit at the END of the catalog so every existing command wins first; "stop" and known game names
// are checked first of all (only while Argus works, or only for games really installed). Tests:
// tests/ui/argusHands.test.mjs.
import { addActions, type Step } from "./commands.ts";
import { addCatalog, CATALOG, type CatalogEntry } from "./catalog.ts";
import { handsLive } from "../argus/hands/live.ts";
import { matchGame } from "../argus/hands/games.ts";
import { hsWindowFirst } from "./handsWindowCommands.ts";
import { handsPointFirst } from "./handsPointCommands.ts";

type Slots = Record<string, string>;
const N = "[hey|ok|okay] [argus] ";
const st = (op: string, arg = ""): Step => ({ action: "argus_hands", args: { op, arg } });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Argus hands", describe, example, phrases: phrases.map((p) => N + p), to });

/** Words that start a screen task when the owner says "Argus, …". */
const VERB = /^(rename|find|fill|organi[sz]e|sort|select|click|tick|check|uncheck|change|set up|setup|turn|switch|enable|disable|go through|navigate|show me where|move|open|close|type|scroll|search|look for|arrange|put|copy|make|add|go to|minimi[sz]e|maximi[sz]e|start|launch|do)\b/;
/** Questions are never screen tasks ("what's on my screen" is screen help). */
const QUESTION = /^(what|whats|who|whos|why|how|is|are|anything|explain|read)\b/;
/** Never a screen task: Omnex's own things (chats, notes, sessions). */
const OMNEX_THING = /\b(chat|conversation|session|note|notes|checklist|this voice|voice)\b/;

/** Pages voice control's own "open … settings" command already opens. */
const BASE_SETTINGS = /^(windows |pc |computer |system )?(sound|audio|display|screen|bluetooth|network|wifi|wi fi|internet|windows update|update|updates|apps|privacy|notifications|power|battery|storage|default apps)?$/;
const task = (t: string | undefined) => (t ?? "").trim();
const gameStep = (said: string) => {
  const m = matchGame(handsLive.games, said);
  return m && "game" in m ? st("launch", m.game.id) : m ? st("launch", said) : null;
};

/** Games and in-game keys: specific phrases, placed with the other catalogs (before Chat). */
export const HANDS_GAMES: CatalogEntry[] = [
  E("what games do I have", "what games do i have", ["what games (do i have|have i got|are installed)", "(list|show) [me] my games", "how many games do i have"], () => st("list")),
  E("start my last game", "start my last game", ["(start|launch|play|open|load|fire up|boot up) my last game", "(continue|resume) my [last] game", "play what i played last"], () => st("last")),
  E("rescan my games", "rescan my games", ["(rescan|refresh|update|scan) my (games|game library|game libraries)"], () => st("scan")),
  E("launch a game by name", "launch valorant", ["(launch|play|start|boot up|fire up|run) {game}"], (s) => gameStep(task(s.game))),
  E("record that (Game Bar clip)", "record that", ["(record|clip) (that|this)", "save (that|this) clip", "clip it"], () => st("clip")),
  E("start or stop recording the game", "record the game", ["(start|stop) (recording the game|game recording|recording gameplay)", "record [the] (game|gameplay)"], () => st("record")),
  E("game screenshot", "screenshot the game", ["(screenshot|capture) the game", "take a game screenshot", "game screenshot"], () => st("screenshot")),
  E("mute or unmute Discord", "mute discord", ["(mute|unmute) [me] [on] discord", "(mute|unmute) my (mic|microphone) on discord", "toggle discord mute"], () => st("mute")),
  E("deafen on Discord", "deafen me on discord", ["(deafen|undeafen) [me] [on] discord", "discord deafen"], () => st("deafen")),
  E("what's my FPS", "whats my fps", ["(whats|what is) my (fps|frame rate|framerate)", "how many (fps|frames) am i getting", "(show|check) my (fps|frame rate)"], () => st("fps")),
];

/** Screen tasks, modes and stop: placed at the very end of the catalog. */
export const HANDS_SCREEN: CatalogEntry[] = [
  E("stop working on my screen", "hands off", ["(hands off|stop using my (screen|mouse|keyboard)|stop working on my screen)"], () => st("stop")),
  E("work fully on your own", "work on your own", ["(work|do it|do things) [fully|completely] on your own", "you can work on your own", "do it [all] yourself", "full auto"], () => st("mode", "auto")),
  E("ask before risky steps", "ask me before risky steps", ["ask [me] before (risky|big|important) (steps|things|changes)", "ask before you (click|change) (things|anything)"], () => st("mode", "ask")),
  E("only explain, don't touch my screen", "just explain", ["just (explain|tell me how)", "only explain", "(dont|do not) touch my screen"], () => st("mode", "explain")),
  E("find a Windows setting", "find the bluetooth setting", ["(find|where is|where are|take me to|get me to) [the|my] {what} (setting|settings|option|options)"], (s) => (OMNEX_THING.test(s.what ?? "") ? null : st("do", `find the ${task(s.what)} settings`))),
  // Plain "open sound settings" stays voice control's own Windows Settings command (it knows those pages).
  E("open a Windows setting", "open the night light settings", ["(open|show me) [the|my] {what} (setting|settings)"], (s) => (OMNEX_THING.test(s.what ?? "") || BASE_SETTINGS.test(task(s.what)) ? null : st("do", `find the ${task(s.what)} settings`))),
  // "Show me how to…" is the companion's narrated lesson; these just tell the steps.
  E("tell me how to do something", "tell me how to change my wallpaper", ["(explain|tell me|walk me through) how to {what}", "walk me through {what}"], (s) => st("explain", task(s.what))),
  E("rename files on screen", "rename these files", ["rename {what}"], (s) => (OMNEX_THING.test(s.what ?? "") ? null : st("do", `rename ${task(s.what)}`))),
  E("fill in a form on screen", "fill in this form", ["fill (in|out) {what}"], (s) => st("do", `fill in ${task(s.what)}`)),
  E("organize files on screen", "organize my downloads folder", ["(organize|organise|tidy up) {what}"], (s) => (OMNEX_THING.test(s.what ?? "") ? null : st("do", `organize ${task(s.what)}`))),
  E("sort files on screen", "sort my downloads by date", ["sort {what}"], (s) => (OMNEX_THING.test(s.what ?? "") ? null : st("do", `sort ${task(s.what)}`))),
  E("do something on my screen", "take over and change my wallpaper", ["(take over|take control) [and] {what}", "(use|on) my (screen|computer|pc|mouse) [to] {what}", "{what} on my screen"], (s) => (task(s.what) && !QUESTION.test(task(s.what)) && !OMNEX_THING.test(task(s.what)) ? st("do", task(s.what)) : null)),
  // The name said out loud and a screen verb: "Argus, open Notepad and type hello".
  { group: "Argus hands", describe: "Argus, do something on screen", example: "argus open notepad and type hello", phrases: ["[hey|ok|okay] argus {what}"], to: (s) => (VERB.test(task(s.what)) && !OMNEX_THING.test(task(s.what)) ? st("do", task(s.what)) : null) },
];

const STOP = /^(?:(?:hey |ok |okay )?argus )?(stop|stop it|stop that|stop now|cancel|cancel that|abort|halt|hands off|stop stop|escape)$/;
const YES = /^(?:(?:hey |ok |okay )?argus )?(go ahead|yes|yes do it|yes go ahead|do it|okay do it|ok do it|continue|carry on|keep going|done|im done|i did it|all done|proceed|sure)$/;
const NO = /^(?:(?:hey |ok |okay )?argus )?(no|nope|dont|do not|skip that|skip it|not that|no thanks|dont do that)$/;
const LAUNCH = /^(?:(?:hey |ok |okay )?argus )?(?:launch|play|start|boot up|fire up|run|open|load)(?: up)? (.+)$/;
const SHOT = /^(?:(?:hey |ok |okay )?argus )?(?:take a )?(screenshot|screen shot|screen capture)$/;

/** Checked before everything else: "stop" while Argus works, "go ahead" / "no" while it waits, a game by name,
 *  and a plain "screenshot" while a game is in front. */
export function handsFirst(n: string): Step | null {
  if (handsLive.working || handsLive.pending) {
    if (STOP.test(n)) return st("stop");
    if (handsLive.pending && YES.test(n)) return st("approve");
    if (handsLive.pending && NO.test(n)) return st("deny");
  }
  if (handsLive.inGame && handsLive.gameVoice && SHOT.test(n)) return st("screenshot");
  const m = n.match(LAUNCH);
  if (m && handsLive.games.length) {
    const g = matchGame(handsLive.games, m[1]);
    if (g && "game" in g) return st("launch", g.game.id);
  }
  return null;
}

let installed = false;
/** Puts the Hands phrases and the action in (once), and starts the game list and "in a game?" flags. */
export function installArgusHands() {
  if (installed) return;
  installed = true;
  addActions(
    [{ id: "argus_hands", describe: "Argus operates apps on screen (rename files, find a setting, fill a form), launches games and presses in-game keys.", params: [{ name: "op", type: "text", required: true, describe: "do|explain|stop|approve|deny|mode|list|scan|last|launch|clip|record|screenshot|mute|deafen|fps" }, { name: "arg", type: "text", required: false, describe: "the task, game or mode" }], risk: "safe", pc: true, examples: ["find the bluetooth setting", "launch valorant"], group: "Argus hands" }],
    [handsFirst],
    (s) => (s.action === "argus_hands" ? `Argus: ${s.args.op}${s.args.arg ? ` ${s.args.arg}` : ""}` : null),
    true,
  );
  // Hands on screen: "maximize", "half left"… for the window a hand holds (only then; first of all).
  addActions([], [hsWindowFirst, handsPointFirst], () => null, true);
  addCatalog(HANDS_GAMES);
  // Screen tasks go last of all, so every existing phrase keeps winning.
  addCatalog(HANDS_SCREEN);
  for (const e of HANDS_SCREEN) CATALOG.splice(CATALOG.indexOf(e), 1);
  CATALOG.push(...HANDS_SCREEN);
  addCatalog([]);
  if (typeof window !== "undefined") {
    void import("./registry.ts").then(({ EXTRA }) => {
      EXTRA.argus_hands = async (a, ctx) => (await import("../argus/hands/voiceOps")).handsVoice(String(a.op), String(a.arg ?? ""), ctx);
    }).catch(() => {});
    void import("../argus/hands/voiceOps").then((m) => m.startHandsLive()).catch(() => {});
  }
}
