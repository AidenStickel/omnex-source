// Companion voice commands for desktop life and screen awareness (owner's answers 4 and 6): help on ask ("what's
// this?", "help me here", "what am I looking at?", "explain this error"; a bare "what's this?" goes to the camera
// while it's on), several screens ("follow me between screens", "roam all my screens", "stay on this screen"),
// climbing ("climb on any window", "stop climbing on windows") and screen awareness ("stop watching my screen").
// The character's name may come first. Installed by companionCommands.ts; run by companion/desktopOps.ts.
// Tests: tests/ui/companionDesktop.test.mjs.
import type { ArgValue, Step } from "./commands.ts";
import type { CatalogEntry } from "./catalog.ts";
import { screenFlags, screenWins } from "../companion/screenHelp.ts";
import { live } from "../companion/live.ts";

type Slots = Record<string, string>;
const N = "[hey] [crt bot|crt|robot|bot|companion|buddy] ";
const st = (action: string, args: Record<string, ArgValue> = {}): Step => ({ action, args });
const op = (o: string, arg = "") => st("companion", arg ? { op: o, arg } : { op: o });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Companion", describe, example, phrases: phrases.map((p) => N + p), to });
const help = (kind: string) => () => op("screenhelp", kind);

export const COMPANION_SCREEN: CatalogEntry[] = [
  // ---- help on ask: a screenshot of the window in front, read by the local vision model ----
  E("explain this error", "explain this error", ["explain (this|that|the) error [message]", "what does (this|that|the) error mean", "(help me with|fix) (this|that) error", "why (did|does) (this|that|it) (fail|crash|break)"], help("error")),
  E("help me here", "help me here", ["help me (here|with this|with what im doing|on this screen)", "can you help me (here|with this)", "what should i do (here|next)"], help("help")),
  // With the companion off (or screen help off) these stay Omnex's own "what's on this page" (describe_screen).
  E("what am I looking at?", "what am i looking at", ["what am i looking at", "whats on my screen", "what is on my screen", "(look at|read) my screen", "(whats|what is) (this|that) on my screen", "explain (my|this) screen"], () => (live.on && screenFlags.help ? op("screenhelp", "looking") : null)),
  E("what's this? (the screen, while the camera is off)", "whats this", ["(whats|what is) (this|that) [thing|here|window|app]"], () => (screenWins() ? op("screenhelp", "what") : null)),
  // ---- several screens ----
  E("follow me between screens", "follow me between screens", ["follow me (between|across|to) [my|the|other] (screens|monitors|screen|monitor)", "follow me from screen to screen"], () => op("screens", "follow")),
  E("roam all screens", "roam all my screens", ["(roam|wander|walk|use) [on|across] all [of] [my|the] (screens|monitors)", "go anywhere on my (screens|monitors)"], () => op("screens", "all")),
  E("stay on this screen", "stay on this screen", ["stay on (this|my|one) (screen|monitor)", "(dont|do not) leave this (screen|monitor)"], () => op("screens", "stay")),
  // ---- climbing on windows ----
  E("climb on any window", "climb on any window", ["climb on (any|every|all [my]) (window|windows)", "you can climb on any window"], () => op("climbon", "any")),
  E("climb only on my window", "only climb on my window", ["only climb on (my|the) (active|current) window", "only climb on my window", "climb on my (active|current) window [only]"], () => op("climbon", "active")),
  E("stop climbing on windows", "stop climbing on windows", ["(stop|no more) climbing [on] [my] windows", "(dont|do not) climb on [my] windows", "stay off [my] windows"], () => op("climbon", "off")),
  // ---- screen awareness ----
  E("stop watching my screen", "stop watching my screen", ["(stop|dont|do not) (watch|watching|look at|looking at) my screen", "(stop|dont|do not) (react|reacting) to my (apps|programs|screen)", "screen awareness off"], () => op("aware", "off")),
  E("only react to my apps", "only react to my apps", ["only react to my (apps|programs)", "(dont|do not) read my screen"], () => op("aware", "react")),
  E("watch my screen", "you can watch my screen", ["[you can] (watch|look at) my screen", "react to my (apps|programs)", "screen awareness on"], () => op("aware", "help")),
];
