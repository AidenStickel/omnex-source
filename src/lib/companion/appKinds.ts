// Companion: what kind of program is in front, from its program name and window title. One built-in table (the
// first row that matches wins) plus the owner's own list from the Companion page ("program = kind", one per line),
// which comes first. Program names are matched without ".exe", case ignored. Screen awareness (appReact.ts) reacts
// to the kind; "never react to these apps" is a separate list. Pure: tests/ui/companionDesktop.test.mjs.
export type AppKind = "coding" | "browsing" | "video" | "music" | "game" | "chat" | "office" | "omnex" | "other";

/** The kinds in the Companion page's app list, with their labels. */
export const KIND_LABELS: [AppKind, string][] = [
  ["game", "Game"], ["coding", "Code editor"], ["video", "Video player"], ["browsing", "Browser"], ["music", "Music"],
  ["chat", "Chat app"], ["office", "Office"], ["omnex", "Omnex"], ["other", "Other (no reaction)"],
];
const KINDS = new Set<string>(KIND_LABELS.map(([k]) => k));

export const APP_KINDS: { kind: AppKind; exe?: RegExp; title?: RegExp }[] = [
  { kind: "omnex", exe: /^omnex/ },
  { kind: "video", title: /youtube|netflix|twitch|prime video|disney\+|vimeo|hulu|plex/i },
  { kind: "video", exe: /^(vlc|mpc-hc64|mpc-hc|mpv|potplayer(mini64)?|wmplayer|movies|video\.ui)$/ },
  { kind: "music", exe: /^(spotify|itunes|music\.ui|musicbee|foobar2000|aimp|winamp|tidal|deezer)$/ },
  { kind: "music", title: /spotify|soundcloud|apple music|youtube music/i },
  { kind: "chat", exe: /^(discord|slack|teams|ms-teams|telegram|whatsapp|signal|zoom|skype|element|messenger)$/ },
  { kind: "chat", title: /whatsapp|messenger|discord|slack|telegram web/i },
  { kind: "game", exe: /^(steam|epicgameslauncher|riotclientservices|leagueclient|league of legends|minecraft|javaw|robloxplayerbeta|battle\.net|valorant|fortniteclient-win64-shipping|cs2|dota2|overwatch|gta5|rocketleague|eldenring)$/ },
  { kind: "coding", exe: /^(code|code - insiders|cursor|windsurf|devenv|idea64|pycharm64|webstorm64|rider64|clion64|sublime_text|notepad\+\+|zed|godot.*|unity|windowsterminal|wt|powershell|pwsh|cmd|conhost|alacritty|wezterm-gui|kitty|iterm2|terminal|xcode|android studio|studio64)$/ },
  { kind: "office", exe: /^(winword|excel|powerpnt|onenote|outlook|notepad|wordpad|obsidian|notion|libreoffice|soffice|pages|numbers|keynote|acrobat|acrord32)$/ },
  { kind: "browsing", exe: /^(chrome|msedge|firefox|brave|opera|vivaldi|arc|safari|librewolf|zen)$/ },
];

/** A program name as the lists use it: lowercase, no folder, no ".exe". */
export const exeName = (exe: string | null | undefined) => (exe ?? "").trim().toLowerCase().replace(/^.*[\\/]/, "").replace(/\.exe$/, "");

export interface AppRow { exe: string; kind: AppKind }

/** The owner's list: "program = kind" per line ("obs64 = video"); bad lines are skipped. Kinds may be written as
 *  their labels ("code editor", "browser", "chat app"). */
export function parseAppMap(text: string): AppRow[] {
  const byLabel = new Map(KIND_LABELS.map(([k, l]) => [l.toLowerCase().replace(/ \(.*\)$/, ""), k]));
  const out: AppRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([^=]+?)\s*=\s*(.+?)\s*$/);
    if (!m) continue;
    const exe = exeName(m[1]);
    const k = m[2].toLowerCase();
    const kind = (KINDS.has(k) ? k : byLabel.get(k)) as AppKind | undefined;
    if (exe && kind) out.push({ exe, kind });
  }
  return out;
}

export const formatAppMap = (rows: AppRow[]) => rows.map((r) => `${r.exe} = ${r.kind}`).join("\n");

/** "Never react to these apps": program names, one per line or comma-separated. */
export const parseNever = (text: string): string[] => [...new Set(text.split(/[\n,]/).map(exeName).filter(Boolean))];

/** The owner's rows, set from the companion settings (aware.ts, and the Companion page's preview). */
let userRows: AppRow[] = [];
export function setAppRows(rows: AppRow[]) {
  userRows = rows;
}

export function appKind(exe: string | null | undefined, title: string | null | undefined, rows: AppRow[] = userRows): AppKind {
  const e = exeName(exe);
  const t = title ?? "";
  if (!e && !t) return "other";
  const mine = e ? rows.find((r) => r.exe === e) : undefined;
  if (mine) return mine.kind;
  for (const row of APP_KINDS) {
    if (row.exe && !row.exe.test(e)) continue;
    if (row.title && !row.title.test(t)) continue;
    return row.kind;
  }
  return "other";
}
