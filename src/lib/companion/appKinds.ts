// Companion: what kind of program is in front, from its program name and window title. One editable table:
// the first row that matches wins. Program names are matched without ".exe", case ignored.
export type AppKind = "coding" | "browsing" | "video" | "music" | "game" | "office" | "omnex" | "other";

export const APP_KINDS: { kind: AppKind; exe?: RegExp; title?: RegExp }[] = [
  { kind: "omnex", exe: /^omnex/ },
  { kind: "video", title: /youtube|netflix|twitch|prime video|disney\+|vimeo|hulu|plex/i },
  { kind: "video", exe: /^(vlc|mpc-hc64|mpc-hc|mpv|potplayer(mini64)?|wmplayer|movies|video\.ui)$/ },
  { kind: "music", exe: /^(spotify|itunes|music\.ui|musicbee|foobar2000|aimp|winamp|tidal|deezer)$/ },
  { kind: "music", title: /spotify|soundcloud|apple music|youtube music/i },
  { kind: "game", exe: /^(steam|epicgameslauncher|riotclientservices|leagueclient|minecraft|javaw|robloxplayerbeta|battle\.net)$/ },
  { kind: "coding", exe: /^(code|code - insiders|cursor|windsurf|devenv|idea64|pycharm64|webstorm64|rider64|clion64|sublime_text|notepad\+\+|zed|godot.*|unity|windowsterminal|wt|powershell|pwsh|cmd|conhost|alacritty|wezterm-gui|kitty|iterm2|terminal|xcode|android studio|studio64)$/ },
  { kind: "office", exe: /^(winword|excel|powerpnt|onenote|outlook|notepad|wordpad|obsidian|notion|libreoffice|soffice|pages|numbers|keynote|acrobat|acrord32)$/ },
  { kind: "browsing", exe: /^(chrome|msedge|firefox|brave|opera|vivaldi|arc|safari|librewolf|zen)$/ },
];

export function appKind(exe: string | null | undefined, title: string | null | undefined): AppKind {
  const e = (exe ?? "").toLowerCase().replace(/\.exe$/, "").replace(/^.*[\\/]/, "");
  const t = title ?? "";
  if (!e && !t) return "other";
  for (const row of APP_KINDS) {
    if (row.exe && !row.exe.test(e)) continue;
    if (row.title && !row.title.test(t)) continue;
    return row.kind;
  }
  return "other";
}
