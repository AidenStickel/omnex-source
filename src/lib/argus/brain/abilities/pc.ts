// Argus JARVIS brain, Task 1: the PC abilities: apps, windows, sound, music (Spotify and media keys), system and files.
// Each wraps a voice action Omnex already has (src/lib/voice/commands.ts, v3/actions3.ts, spotifyCommands.ts).
// Owner A8: Chrome/web, Spotify & media, Files & Windows first. Pure. Tests: tests/ui/brainAbilities.test.mjs.
import { act, look, NONE, num, schema, str, type Ability, type Args } from "../abilities.ts";
import { SETTINGS_PAGES } from "../../../voice/commands.ts";

const s = (a: Args, k: string) => String(a[k] ?? "").trim();
const PLACES = ["desktop", "documents", "downloads", "pictures", "music", "videos"];

export const PC_ABILITIES: Ability[] = [
  // Apps and windows
  act("open_app", "Open (launch) an installed program by name.", schema([["name", str("program name, like spotify or vs code")]]), (a) => ({ action: "open_app", args: { name: s(a, "name") } }),
    { words: ["open", "launch", "start", "run", "fire up", "boot", "load", "program", "app", "game", "project"], label: (a) => `Open ${s(a, "name")}` }),
  act("focus_app", "Bring an open program's window to the front (opens it if it isn't running).", schema([["name", str("program name")]]), (a) => ({ action: "switch_app", args: { name: s(a, "name") } }),
    { words: ["switch to", "go to", "bring up", "show me", "front", "focus", "back to"], label: (a) => `Switch to ${s(a, "name")}` }),
  act("close_app", "Close a program's windows by name (no name = the window in front). It asks itself if work is unsaved.", schema([["name", str("program name", undefined), false]]), (a) => ({ action: "window", args: { op: "close", ...(s(a, "name") ? { name: s(a, "name") } : {}) } }),
    { words: ["close", "quit", "exit", "kill", "shut", "get rid of"], label: (a) => `Close ${s(a, "name") || "the window in front"}` }),
  act("close_other_windows", "Close every window except Omnex.", NONE, () => ({ action: "close_others", args: {} }), { risk: "ask", words: ["close everything", "close all", "everything but", "except", "clean up my screen"], label: () => "Close every other window" }),
  act("window_control", "Minimize, maximize or restore a window by program name (no name = the window in front).", schema([["op", str("what to do", ["minimize", "maximize", "restore"])], ["name", str("program name"), false]]),
    (a) => ({ action: "window", args: { op: s(a, "op"), ...(s(a, "name") ? { name: s(a, "name") } : {}) } }), { words: ["minimize", "maximize", "restore", "hide", "bigger", "full size", "shrink", "window"] }),
  act("snap_window", "Snap a window to the left or right half of the screen.", schema([["side", str("which half", ["left", "right"])], ["name", str("program name"), false]]),
    (a) => ({ action: "snap_window", args: { side: s(a, "side"), ...(s(a, "name") ? { name: s(a, "name") } : {}) } }), { words: ["snap", "left side", "right side", "half", "side by side"] }),
  act("show_desktop", "Show the desktop (minimize every window; again brings them back).", NONE, () => ({ action: "show_desktop", args: {} }), { words: ["desktop", "minimize everything", "hide everything", "clear the screen"] }),
  look("list_open_apps", "Say which programs are open now (or how many windows one has).", schema([["name", str("program name"), false]]), (a) => (s(a, "name") ? `how many ${s(a, "name")} windows are open` : "what apps are open"), ["whats open", "running", "open apps", "programs open"], ["whats_open"]),

  // Sound and music
  act("set_volume", "Set the PC's sound volume to a percent.", schema([["level", num("0 to 100", 0, 100)]]), (a) => ({ action: "volume", args: { op: "set", level: String(Math.round(Number(a.level))) } }),
    { words: ["volume to", "percent", "set the volume", "sound at"], label: (a) => `Set the volume to ${a.level}%` }),
  act("change_volume", "Turn the PC's sound up or down a step.", schema([["direction", str("up or down", ["up", "down"])]]), (a) => ({ action: "volume", args: { op: s(a, "direction") === "down" ? "down" : "up" } }),
    { words: ["louder", "quieter", "softer", "crank", "turn it up", "turn it down", "turn the music down", "too loud", "cant hear", "volume", "blast", "lower", "raise", "pump it up"], label: (a) => `Turn the volume ${s(a, "direction")}` }),
  act("mute_sound", "Mute or unmute the PC's sound.", NONE, () => ({ action: "volume", args: { op: "mute" } }), { words: ["mute", "unmute", "silence", "sound off", "kill the sound"] }),
  act("media_control", "Play, pause, next or previous track for whatever is playing (media keys).", schema([["op", str("what to do", ["play", "pause", "next", "previous"])]]), (a) => ({ action: "media", args: { op: s(a, "op") } }),
    { words: ["pause", "play", "resume", "skip", "next song", "previous", "go back", "stop the music", "hold the music", "unpause"], label: (a) => ({ play: "Play", pause: "Pause", next: "Next track", previous: "Previous track" })[s(a, "op")] ?? "Media key" }),
  act("play_music", "Play a song, artist, playlist, mood or video by name (Spotify when installed, else YouTube).", schema([["query", str("what to play")], ["app", str("where", ["spotify", "youtube"]), false]]),
    (a) => ({ action: "play_media", args: { query: s(a, "query"), ...(s(a, "app") ? { app: s(a, "app") } : {}) } }), { words: ["play", "put on", "listen to", "music", "song", "playlist", "some", "tunes", "spotify", "youtube"], label: (a) => `Play ${s(a, "query")}` }),
  act("spotify_queue", "Add a song to the Spotify queue.", schema([["query", str("the song")]]), (a) => ({ action: "spotify", args: { op: "queue_add", query: s(a, "query") } }), { covers: [], words: ["queue", "up next", "after this", "add to the queue"] }),
  act("spotify_like", "Like the song playing on Spotify (save it).", NONE, () => ({ action: "spotify", args: { op: "like" } }), { covers: [], words: ["like this song", "save this song", "love this", "heart"] }),
  act("spotify_shuffle", "Turn Spotify shuffle on or off.", schema([["on", { type: "boolean", description: "true = shuffle on" }]]), (a) => ({ action: "spotify", args: { op: "shuffle", on: a.on !== false } }), { covers: [], words: ["shuffle", "mix it up", "random order"] }),
  look("whats_playing", "Say what song or video is playing now.", NONE, () => "whats playing", ["what song", "whats this song", "who sings", "playing", "track"], ["whats_playing"]),

  // System
  look("pc_status", "How busy and hot this PC is: processor, memory, graphics card, disk, temperature.", NONE, () => "how is my pc doing", ["pc", "computer", "cpu", "gpu", "ram", "memory", "temperature", "hot", "slow", "disk", "space", "performance", "lag"], ["pc_status"]),
  act("open_windows_settings", "Open a Windows Settings page.", schema([["page", str("settings page", SETTINGS_PAGES)]]), (a) => ({ action: "windows_settings", args: { page: s(a, "page") } }), { words: ["settings", "bluetooth", "wifi", "network", "display", "sound settings", "windows update", "notifications"] }),
  act("lock_pc", "Lock the computer.", NONE, () => ({ action: "power", args: { op: "lock" } }), { risk: "ask", words: ["lock", "lock up", "im leaving", "lock the computer"], label: () => "Lock the computer" }),
  act("take_screenshot", "Take a screenshot (saved in the Omnex data folder).", NONE, () => ({ action: "screenshot", args: {} }), { words: ["screenshot", "screen shot", "capture the screen", "snap the screen"] }),

  // Files
  act("open_folder", "Open a folder: desktop, documents, downloads, pictures, music, videos, or a folder by name.", schema([["place", str("known place or folder name")]]), (a) => ({ action: "open_folder", args: { place: s(a, "place") } }), { words: ["folder", "downloads", "documents", "desktop", "pictures", "directory"] }),
  act("open_file", "Open a document by name from the usual folders (programs and scripts are never opened).", schema([["name", str("file name")]]), (a) => ({ action: "open_file", args: { name: s(a, "name") } }), { words: ["open the file", "document", "pdf", "spreadsheet"] }),
  act("find_file", "Find a file by name in the usual folders and say where it is.", schema([["name", str("file name or part of it")]]), (a) => ({ action: "find_file", args: { name: s(a, "name") } }), { risk: "safe", words: ["find", "where is", "locate", "file", "where did i put", "look for"] }),
  act("open_latest_download", "Open the newest file in Downloads.", NONE, () => ({ action: "latest_download", args: {} }), { words: ["latest download", "what i just downloaded", "newest download"] }),
  act("create_folder", "Create a new folder on the desktop or in documents, downloads, pictures, music or videos.", schema([["name", str("new folder name")], ["place", str("where", PLACES), false]]),
    (a) => ({ action: "create_folder", args: { name: s(a, "name"), ...(s(a, "place") ? { place: s(a, "place") } : {}) } }), { words: ["new folder", "make a folder", "create a folder"] }),
];
