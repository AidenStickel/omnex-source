// Argus Hands: planning one step at a time (answer 6). Deterministic first: Windows Settings pages by name
// ("find the Bluetooth setting") and plain one-step asks ("click Save", "type hello in Search", "press ctrl s",
// "scroll down") run without any AI. Everything else asks the local model for the NEXT step only, as one line of
// JSON, given the task, what was done so far and the numbered controls UI Automation sees in the window in front.
// The model never sees a screenshot here; pictures are only used to find one named thing (hands.rs).

export interface El {
  id: number;
  name: string;
  kind: string;
  x: number;
  y: number;
  w: number;
  h: number;
  enabled: boolean;
  password: boolean;
  aid: string;
}

export interface Obs {
  hwnd: number;
  title: string;
  exe: string;
  rect: [number, number, number, number];
  uac: boolean;
  elements: El[];
}

export type Do = "click" | "type" | "keys" | "scroll" | "open" | "wait" | "done" | "stuck";
export interface Action {
  do: Do;
  /** A control number from the list. */
  id?: number;
  /** A control's visible name, when it has no number (or for the picture search). */
  target?: string;
  text?: string;
  keys?: string;
  /** Scroll: positive = up. */
  lines?: number;
  /** A Windows Settings page id (hands.rs settings_uri). */
  page?: string;
  double?: boolean;
  right?: boolean;
  say?: string;
}

/** Spoken words → Windows Settings page ids (Rust allows only these). First match wins. */
export const SETTINGS_WORDS: [RegExp, string, string][] = [
  [/\bbluetooth\b/, "bluetooth", "Bluetooth"],
  [/\b(wi ?fi|wireless)\b/, "wifi", "Wi-Fi"],
  [/\bvpn\b/, "vpn", "VPN"],
  [/\b(network|internet|ethernet)\b/, "network", "network"],
  [/\bnight ?light\b/, "nightlight", "night light"],
  [/\b(hdr|graphics|gpu)\b/, "graphics", "graphics"],
  [/\b(display|screen resolution|resolution|brightness|monitors?|scaling)\b/, "display", "display"],
  [/\b(sound|audio|speakers?|volume|output device|input device)\b/, "sound", "sound"],
  [/\b(microphone|mic)\b/, "microphone", "microphone privacy"],
  [/\b(camera|webcam)\b/, "camera", "camera privacy"],
  [/\blocation\b/, "location", "location"],
  [/\bnotifications?\b/, "notifications", "notifications"],
  [/\b(focus assist|do not disturb|quiet hours)\b/, "focus", "focus assist"],
  [/\b(power|sleep|battery)\b/, "power", "power and sleep"],
  [/\b(storage|disk space|storage sense)\b/, "storage", "storage"],
  [/\bdefault apps?\b/, "defaultapps", "default apps"],
  [/\b(startup apps?|start up apps?|startup)\b/, "startup", "startup apps"],
  [/\b(apps|programs|installed apps)\b/, "apps", "apps"],
  [/\b(mouse|touchpad|pointer)\b/, "mouse", "mouse"],
  [/\b(keyboard|typing)\b/, "keyboard", "typing"],
  [/\bprinters?\b/, "printers", "printers"],
  [/\bdevices?\b/, "devices", "devices"],
  [/\b(windows update|updates?)\b/, "windowsupdate", "Windows Update"],
  [/\b(date|time|time zone|clock)\b/, "time", "date and time"],
  [/\b(language|region)\b/, "language", "language"],
  [/\b(sign in options|sign in|windows hello)\b/, "signin", "sign-in options"],
  [/\b(account|accounts)\b/, "accounts", "accounts"],
  [/\b(wallpaper|background|desktop background)\b/, "background", "background"],
  [/\b(colou?rs?|dark mode|light mode|accent)\b/, "colors", "colors"],
  [/\bthemes?\b/, "themes", "themes"],
  [/\block ?screen\b/, "lockscreen", "lock screen"],
  [/\btaskbar\b/, "taskbar", "taskbar"],
  [/\bgame ?mode\b/, "gamemode", "Game Mode"],
  [/\b(game ?bar|xbox game bar)\b/, "gamebar", "Game Bar"],
  [/\b(captures|game ?dvr|recording)\b/, "captures", "captures"],
  [/\bclipboard\b/, "clipboard", "clipboard"],
  [/\b(multitasking|snap)\b/, "multitasking", "multitasking"],
  [/\b(about|pc name|specs|system info)\b/, "about", "about"],
  [/\btroubleshoot/, "troubleshoot", "troubleshoot"],
  [/\bbackup\b/, "backup", "backup"],
  [/\bprivacy\b/, "privacy", "privacy"],
];

/** "find the Bluetooth setting" → { page, label }, only when the words ask for a setting. */
export function settingsPage(task: string): { page: string; label: string } | null {
  const t = task.toLowerCase();
  if (!/\b(settings?|options?|preferences?)\b/.test(t)) return null;
  for (const [re, page, label] of SETTINGS_WORDS) if (re.test(t)) return { page, label };
  return /^(open|show|find|go to)( me)?( the| my)? (windows )?settings$/.test(t.trim()) ? { page: "home", label: "Windows" } : null;
}

const KEY_WORDS: Record<string, string> = { control: "ctrl", ctrl: "ctrl", shift: "shift", alt: "alt", windows: "win", win: "win", enter: "enter", return: "enter", escape: "escape", esc: "escape", tab: "tab", space: "space", backspace: "backspace", delete: "delete", home: "home", end: "end", up: "up", down: "down", left: "left", right: "right", f2: "f2", f5: "f5" };

/** "control s" → "ctrl+s"; null when a word isn't a key. */
export function spokenKeys(s: string): string | null {
  const parts = s.toLowerCase().replace(/\b(the|key|keys|plus|and)\b/g, " ").split(/[\s+]+/).filter(Boolean);
  if (!parts.length || parts.length > 4) return null;
  const out: string[] = [];
  for (const p of parts) {
    const k = KEY_WORDS[p] ?? (/^([a-z0-9]|f([1-9]|1[0-2]))$/.test(p) ? p : null);
    if (!k) return null;
    out.push(k);
  }
  return out.join("+");
}

/** Plain asks that need no AI: the steps to run, ending with "done". Null = ask the model. */
export function quickPlan(task: string): Action[] | null {
  const t = task.trim().toLowerCase().replace(/[.!?]+$/, "");
  const sp = settingsPage(t);
  if (sp) return [{ do: "open", page: sp.page, say: `Opening ${sp.label} settings.` }, { do: "done", say: `Here are your ${sp.label} settings.` }];
  let m = t.match(/^(?:click|tap|press|hit|select|choose)(?: on)?(?: the)? (.+?)(?: (?:button|link|tab|option|menu|box))?$/);
  if (m) {
    const keys = /^(press|hit)/.test(t) ? spokenKeys(m[1]) : null;
    return keys ? [{ do: "keys", keys }, { do: "done", say: "Done." }] : [{ do: "click", target: m[1] }, { do: "done", say: "Done." }];
  }
  m = t.match(/^(?:type|write|enter) (.+?) (?:in|into) (?:the )?(.+?)(?: box| field)?$/);
  if (m) return [{ do: "type", target: m[2], text: m[1] }, { do: "done", say: "Typed it." }];
  // "open notepad": the Start menu, its name, Enter (one app, no "and then").
  m = t.match(/^(?:open|launch|start|run)(?: up)? (?:the |my )?([a-z0-9][a-z0-9 .+-]{1,40})$/);
  if (m && !/\b(and|then|file|folder|setting|settings|option|options|menu|tab)\b/.test(m[1])) return [{ do: "keys", keys: "win" }, { do: "wait" }, { do: "type", text: m[1] }, { do: "wait" }, { do: "keys", keys: "enter" }, { do: "done", say: `Opened ${m[1]}.` }];
  m = t.match(/^scroll (up|down)(?: (a lot|more|a bit))?$/);
  if (m) return [{ do: "scroll", lines: (m[1] === "up" ? 1 : -1) * (m[2] === "a lot" ? 10 : m[2] === "a bit" ? 2 : 5) }, { do: "done", say: "Scrolled." }];
  return null;
}

// ---------- matching names ----------

const toWords = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);

/** 0 (no match) … 100 (same words). */
export function nameScore(target: string, name: string): number {
  const t = toWords(target);
  const n = toWords(name);
  if (!t.length || !n.length) return 0;
  const tj = t.join(" ");
  const nj = n.join(" ");
  if (tj === nj) return 100;
  if (nj.startsWith(tj)) return 85;
  if (nj.includes(tj)) return 70;
  const hit = t.filter((w) => n.includes(w)).length;
  return hit === t.length ? 60 : Math.floor((hit * 50) / t.length);
}

/** The control best matching a name (score ≥ 50; ties: enabled, then not plain text, then first). */
export function matchElement(els: El[], target: string): El | null {
  let best: El | null = null;
  let key = [-1, 0, 0];
  for (const e of els) {
    const s = nameScore(target, e.name);
    if (s < 50) continue;
    const k = [s, e.enabled ? 1 : 0, e.kind !== "text" ? 1 : 0];
    if (k[0] > key[0] || (k[0] === key[0] && (k[1] > key[1] || (k[1] === key[1] && k[2] > key[2])))) (best = e), (key = k);
  }
  return best;
}

export const center = (e: El): [number, number] => [Math.round(e.x + e.w / 2), Math.round(e.y + e.h / 2)];

// ---------- the model ----------

export const PLAN_SYSTEM = [
  "You operate a Windows 10 PC for its owner, one step at a time, using the numbered controls of the window in front.",
  "Reply with ONLY one JSON object and nothing else. Forms:",
  '{"do":"click","id":N} | {"do":"click","target":"visible text"} (double-click: add "double":true)',
  '{"do":"type","id":N,"text":"..."} types into that box | {"do":"keys","keys":"ctrl+a"} | {"do":"scroll","lines":-5}',
  '{"do":"open","page":"bluetooth"} opens a Windows Settings page | {"do":"wait"} | {"do":"done","say":"short result"} | {"do":"stuck","say":"why"}',
  "Use ids from the list when you can. Rename a file in Explorer: click it, keys f2, type the new name, keys enter.",
  "Never type passwords or payment details, never buy, never send or post, never delete, never click Allow on permission prompts: reply stuck for those.",
  'When the task is finished, reply {"do":"done"}. Keep "say" under 12 words.',
].join("\n");

export function elementLine(e: El): string {
  const flags = [!e.enabled && "off", e.password && "password"].filter(Boolean).join(", ");
  return `[${e.id}] ${e.kind} "${e.name.replace(/"/g, "'")}"${flags ? ` (${flags})` : ""}`;
}

/** The user message for the next step: the task, what's done, the window and up to `max` controls. */
export function buildPrompt(task: string, obs: Obs, history: string[], max = 90): string {
  const app = obs.exe.split(/[\\/]/).pop() ?? "";
  const list = obs.elements.slice(0, max).map(elementLine).join("\n");
  const done = history.length ? history.slice(-8).map((h, i) => `${i + 1}. ${h}`).join("\n") : "nothing yet";
  return `Task: ${task}\nDone so far:\n${done}\nWindow in front: "${obs.title}" (${app})\nControls:\n${list || "(none readable)"}\nThe next step as JSON:`;
}

const DOS: Do[] = ["click", "type", "keys", "scroll", "open", "wait", "done", "stuck"];

/** The model's answer → one checked action, or null. Thinking blocks and extra words are ignored. */
export function parseAction(raw: string): Action | null {
  const text = raw.split("</think>").pop() ?? raw;
  const at = text.indexOf("{");
  if (at < 0) return null;
  let depth = 0;
  let end = -1;
  for (let i = at; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(text.slice(at, end + 1));
  } catch {
    return null;
  }
  const d = String(o.do ?? o.action ?? "").toLowerCase() as Do;
  if (!DOS.includes(d)) return null;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 2000) : undefined);
  const a: Action = { do: d };
  const id = Number(o.id);
  if (Number.isInteger(id) && id > 0) a.id = id;
  if (str(o.target)) a.target = str(o.target);
  if (str(o.text)) a.text = String(o.text).slice(0, 2000);
  if (str(o.keys)) a.keys = str(o.keys)!.toLowerCase().replace(/\s+/g, "");
  if (str(o.page)) a.page = str(o.page)!.toLowerCase();
  if (str(o.say)) a.say = str(o.say)!.slice(0, 160);
  if (o.double === true) a.double = true;
  if (o.right === true) a.right = true;
  const lines = Number(o.lines);
  if (Number.isFinite(lines)) a.lines = Math.max(-20, Math.min(20, lines));
  if ((d === "click" || d === "type") && !a.id && !a.target) return null;
  if (d === "type" && a.text === undefined) return null;
  if (d === "keys" && !a.keys) return null;
  if (d === "open" && !a.page) return null;
  return a;
}

export const EXPLAIN_SYSTEM = "You explain how to do things on Windows 10 to the PC's owner. Reply in up to 6 short numbered steps, plain words, no markdown headings.";

/** "Click Save", "Type “hi” in Search", "Press ctrl+s", "Open Bluetooth settings". */
export function describe(a: Action, el?: El | null): string {
  const what = el?.name || a.target || (a.id ? `control ${a.id}` : "it");
  switch (a.do) {
    case "click":
      return `${a.double ? "Double-click" : a.right ? "Right-click" : "Click"} ${what}`;
    case "type":
      return `Type “${(a.text ?? "").slice(0, 40)}” in ${what}`;
    case "keys":
      return `Press ${a.keys}`;
    case "scroll":
      return `Scroll ${(a.lines ?? -5) > 0 ? "up" : "down"}`;
    case "open":
      return `Open ${SETTINGS_WORDS.find((w) => w[1] === a.page)?.[2] ?? a.page} settings`;
    case "wait":
      return "Wait a moment";
    default:
      return a.say ?? a.do;
  }
}
