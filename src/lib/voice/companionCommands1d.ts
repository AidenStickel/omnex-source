// Companion voice commands, Part 1d (spec docs/superpowers/specs/2026-12-26-companion-voice-commands.md, "Rough-
// handling reactions" and "More interactivity"): making up ("sorry", "my bad", "here's a treat"), the toss game,
// "how many times did I throw you?", tag, hide and seek, the laser, photo mode, toys, the block tower, its menu,
// "come to this screen", comments, peekaboo and climbing. The character's name may come first. "Sorry" and the treat
// only count while the companion is on. Tests: tests/ui/companionPlay.test.mjs. Installed by companionCommands.ts.
import type { ArgValue, Step } from "./commands.ts";
import type { CatalogEntry } from "./catalog.ts";
import { live } from "../companion/live.ts";

type Slots = Record<string, string>;
const N = "[hey] [crt bot|crt|robot|bot|companion|buddy] ";
const st = (action: string, args: Record<string, ArgValue> = {}): Step => ({ action, args });
const op = (o: string, arg = "") => st("companion", arg ? { op: o, arg } : { op: o });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Companion", describe, example, phrases: phrases.map((p) => N + p), to });
const whenOn = (f: (s: Slots) => Step | null) => (s: Slots) => (live.on ? f(s) : null);

export const COMPANION_1D: CatalogEntry[] = [
  // ---- making up and the toss game ----
  E("say sorry", "sorry", ["(sorry|im sorry|i am sorry|my bad|sorry about that|oops sorry|sorry buddy)", "i (didnt|did not) mean (it|to)"], whenOn(() => op("makeup", "sorry"))),
  E("give it a treat", "heres a treat", ["(heres|here is|have) a treat", "treat time", "(do you want|want) a treat"], whenOn(() => op("makeup", "treat"))),
  E("play toss", "lets play toss", ["[lets] play toss", "toss game", "can i (throw|toss) you"], () => op("toss", "on")),
  E("stop the toss game", "stop playing toss", ["(stop|end|quit) [playing] [the] toss [game]", "no more tossing"], () => op("toss", "off")),
  E("best toss", "whats my best toss", ["(whats|what is) my (best|longest) (toss|throw)"], () => op("toss", "best")),
  E("how many throws today", "how many times did i throw you today", ["how many times (did|have) i (throw|thrown) you [today]", "how often did i throw you [today]"], () => op("roughcount")),
  // ---- cursor games, photo, toys ----
  E("play tag", "lets play tag", ["[lets] play tag", "chase me", "tag youre it"], () => op("cursorgame", "tag")),
  E("hide and seek", "lets play hide and seek", ["[lets] play hide and seek", "hide and seek"], () => op("cursorgame", "seek")),
  E("the laser game", "chase the laser", ["(chase|follow) the laser", "laser (game|pointer)", "play with the laser"], () => op("cursorgame", "laser")),
  E("take a photo of it", "take a picture of you", ["take a (picture|photo|selfie) of (you|yourself)", "(selfie|photo) (time|mode)", "pose for a (picture|photo)"], () => op("photo")),
  E("play with a toy", "play with your ball", ["play with your {toy}", "(get|grab) your {toy}"], (s) => (/^(ball|yarn|toys?)$/.test(s.toy) ? op("toy", s.toy === "yarn" ? "yarn" : "ball") : null)),
  E("build the block tower", "build your tower", ["(build|stack) [your|a] (tower|blocks)", "add a block [to your tower]"], () => op("blocks")),
  E("clear the block tower", "knock down your tower", ["(knock down|clear|remove|get rid of|put away) [your|the] (tower|blocks|block tower)", "no more blocks"], () => op("blocksclear")),
  // ---- menu, screens, comments, windows ----
  E("open its menu", "show me your menu", ["(show me|open) your menu", "companion menu"], () => op("radial")),
  E("come to this screen", "come to this screen", ["come to (this|my) (screen|monitor)", "come over to this (screen|monitor)"], () => op("toscreen")),
  E("stop the comments", "stop commenting", ["(stop|no more) (commenting|comments)", "(dont|do not) comment on what im doing"], () => op("comments", "off")),
  E("fewer comments", "comment less", ["comment less", "fewer comments"], () => op("comments", "less")),
  E("more comments", "comment more", ["comment more", "more comments"], () => op("comments", "more")),
  E("peekaboo", "play peekaboo", ["[play] peekaboo", "peek at me"], () => op("peek")),
  E("climb a window", "climb that window", ["climb (this|that|a|the) window", "sit on top of (this|that|a|the) window"], () => op("climb")),
  // ---- local AI skills (src/lib/localSkillsVoice.ts): says what it will do and asks first ----
  E("use a skill", "use the make pdf skill on my notes", ["(use|run|start) [the|my] {skill} skill (on|for|to|with|about) {task}", "(use|run|start) [the|my] {skill} skill"], (s) => op("skill", `${s.skill ?? ""}|${s.task ?? ""}`)),
  // ---- lyrics and captions in its bubble (lyricsPlan.ts; "what song is this" is the what's-playing command) ----
  E("show the lyrics", "show the lyrics", ["(show|display) [me] [the] lyrics", "lyrics [please|on]", "turn on [the] lyrics", "(sing along|karaoke) [mode]"], () => op("lyrics", "show")),
  E("caption this", "caption this", ["caption (this|that|it) [video|song|for me]", "(show|turn on) [the] (captions|subtitles)", "captions [please|on]", "what are they saying"], () => op("lyrics", "captions")),
  E("stop captions", "stop captions", ["(stop|hide|end) [the] (captions|lyrics|subtitles)", "turn off [the] (captions|lyrics|subtitles)", "no more (captions|lyrics|subtitles)", "(captions|lyrics) off"], () => op("lyrics", "stop")),
];
