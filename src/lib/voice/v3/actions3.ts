// Voice control 3: the extra built-in commands (owner's "as smart as possible" answers): facts to remember and
// forget, what's open, PC and Omnex status, what's playing, the latest download, finding a file, snapping a
// window, closing everything but Omnex, volume by a percent, and "close" / "close it" with nothing named.
// Rules only (zero tokens); handlers3.ts runs them. Registered into the action list by addActions, so the home
// AI, custom commands and chains can use them too. Tests: tests/ui/voice3Actions.test.mjs.
import { addActions, type ActionDef, type ArgValue, type Step } from "../commands.ts";
import { parseFact, parseForget } from "./learning.ts";

const t = (name: string, describe: string, required = true) => ({ name, type: "text" as const, required, describe });
const st = (action: string, args: Record<string, ArgValue> = {}): Step => ({ action, args });

export const ACTIONS3: ActionDef[] = [
  { id: "remember_fact", describe: "Remember a fact about you (\"my game project is RovePlay\"); also saved in Omnex's Memory.", params: [t("key", "what it is about, starting with my"), t("value", "the fact")], risk: "safe", examples: ["remember my game project is roveplay"], group: "Voice" },
  { id: "forget_fact", describe: "Forget a fact you told voice control.", params: [t("key", "what it is about")], risk: "safe", examples: ["forget my game project"], group: "Voice" },
  { id: "whats_open", describe: "Say which apps are open, or how many windows an app has.", params: [t("name", "app name", false)], risk: "safe", pc: true, examples: ["what apps are open", "how many chrome windows are open"], group: "Questions and everyday" },
  { id: "pc_status", describe: "Say how busy the computer is: processor, memory, graphics card, disk and temperature.", params: [], risk: "safe", pc: true, examples: ["how is my pc doing"], group: "Questions and everyday" },
  { id: "omnex_status", describe: "Say how Omnex is doing: sync, Claude and ChatGPT usage, and what Build itself is working on.", params: [], risk: "safe", examples: ["how is omnex doing"], group: "Questions and everyday" },
  { id: "whats_playing", describe: "Say what song or video is playing.", params: [], risk: "safe", pc: true, examples: ["whats playing"], group: "Computer: sound, files and system" },
  { id: "latest_download", describe: "Open the newest file in Downloads.", params: [], risk: "safe", pc: true, examples: ["open my latest download"], group: "Computer: sound, files and system" },
  { id: "find_file", describe: "Find a file by name in your usual folders and say where it is (\"open it\" opens it).", params: [t("name", "file name")], risk: "safe", pc: true, examples: ["find the file called budget"], group: "Computer: sound, files and system" },
  { id: "snap_window", describe: "Snap a window to the left or right half of the screen.", params: [{ name: "side", type: "enum", values: ["left", "right"], required: true, describe: "left or right" }, t("name", "app name", false)], risk: "safe", pc: true, examples: ["snap chrome to the left"], group: "Computer: apps, windows and browser" },
  { id: "close_others", describe: "Close every window except Omnex (asks first; apps can still ask to save).", params: [], risk: "confirm", pc: true, examples: ["close everything except omnex"], group: "Computer: apps, windows and browser" },
];

const SNAP = /^(?:snap|move|put|dock)(?: the| my)? (.+?)(?: window)? (?:to|on) the (left|right)(?: side| half)?$|^(?:snap|move|put|dock)(?: (?:it|this|this window|the window))? (?:to|on) the (left|right)(?: side| half)?$/;

export const RULES3: ((n: string, s: string) => Step | null)[] = [
  (_n, s) => {
    const f = parseFact(s);
    return f ? st("remember_fact", { key: f.key, value: f.value }) : null;
  },
  (n) => {
    const k = parseForget(n);
    return k ? st("forget_fact", { key: k }) : null;
  },
  (n) => (/^(what|which) (apps|programs|windows) (are|do i have) (open|running)( right now)?$|^whats open$|^what is open$/.test(n) ? st("whats_open") : null),
  (n) => {
    const m = n.match(/^how many (.+?) (windows|tabs)( are| do i have)?( open)?$/);
    return m ? st("whats_open", { name: m[1].replace(/^(the|my) /, "") }) : null;
  },
  (n) => (/^(how is|hows|how s) (my )?(pc|computer|system) (doing|running)$|^(pc|computer|system) status$|^(check|show) (my )?(pc|computer|system) (status|health)$|^how (hot|busy) is (my )?(pc|computer|cpu|gpu)$/.test(n) ? st("pc_status") : null),
  (n) => (/^(how is|hows) omnex( doing)?$|^omnex status$|^(is )?(my )?sync (ok|working|healthy)$|^what is (build itself|improve|omnex) (doing|working on)$/.test(n) ? st("omnex_status") : null),
  (n) => (/^(whats|what is|what s) (playing|this song|this track|the song)( right now| now)?$|^what song is (this|playing)$|^who is (singing|this)$/.test(n) ? st("whats_playing") : null),
  (n) => (/^(open|show)( me)? (my |the )?(latest|newest|last|most recent) download(ed file)?$/.test(n) ? st("latest_download") : null),
  (n) => {
    const m = n.match(/^(?:find|where is|locate)(?: (?:the|my))? file (?:called |named )?(.+)$|^where is (?:the |my )?(.+?) file$/);
    return m ? st("find_file", { name: (m[1] ?? m[2]).trim() }) : null;
  },
  (n) => {
    const m = n.match(SNAP);
    if (!m) return null;
    return m[1] && !/^(it|this|this window|the window)$/.test(m[1]) ? st("snap_window", { side: m[2], name: m[1] }) : st("snap_window", { side: m[2] ?? m[3] });
  },
  (n) => (/^close (everything|all( (the )?windows)?|all apps|every window)( (except|but) omnex)?$/.test(n) ? st("close_others") : null),
  (n) => {
    const m = n.match(/^(?:turn )?(?:the )?(?:volume|sound) (up|down)(?: by)? (\d{1,3})(?: percent)?$|^(?:turn|put) (?:the )?(?:volume|sound) (up|down) (\d{1,3})(?: percent)?$/);
    return m ? st("volume", { op: m[1] ?? m[3], level: String(Math.min(100, Number(m[2] ?? m[4]))) }) : null;
  },
  // "close" / "close it" with nothing named: the window just used (smart.ts fills "it"; this asks when unknown).
  (n) => (/^(close|quit|exit)( the)?( app| window| program)?$/.test(n) ? { action: "window", args: { op: "close" }, missing: "name", ask: "Close which app?" } : null),
];

export function describe3(s: Step): string | null {
  const a = s.args;
  switch (s.action) {
    case "remember_fact": return `Remember: ${a.key} is ${a.value}`;
    case "forget_fact": return `Forget ${a.key}`;
    case "whats_open": return a.name ? `Count the open ${a.name} windows` : "Say which apps are open";
    case "pc_status": return "Say how the computer is doing";
    case "omnex_status": return "Say how Omnex is doing";
    case "whats_playing": return "Say what's playing";
    case "latest_download": return "Open the newest download";
    case "find_file": return `Find the file “${a.name}”`;
    case "snap_window": return `Snap ${a.name ? `“${a.name}”` : "the window"} to the ${a.side}`;
    case "close_others": return "Close every window except Omnex";
    default: return null;
  }
}

let added = false;
/** Puts the extra commands into the action list (once). */
export function installActions3() {
  if (added) return;
  added = true;
  addActions(ACTIONS3, RULES3, describe3);
}
installActions3();
