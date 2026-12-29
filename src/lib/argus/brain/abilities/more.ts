// Argus brain part 2: files with undo (Task 5), awareness (Task 6), pointing + voice (Task 7) and watch and learn
// (Task 8), run by the driver (brain/files.ts, aware.ts, point.ts, watch.ts via brain/part2.ts). Reached by name
// through the note (likelyNote), so the fixed tool list stays the same. Delete goes to the Recycle Bin and always
// asks first (its name says delete). Pure. Tests: brainFiles, brainAware, brainPoint, brainWatch.
import { ext, NONE, schema, str, type Ability, type Args } from "../abilities.ts";

const s = (a: Args, k: string) => String(a[k] ?? "").trim();
const FOLDER = (d: string) => str(`${d}: downloads, desktop, documents, pictures, music, videos, or a full path`);
const FILES = str("which files: words in their names, a kind (pictures, pdfs, screenshots), *.jpg, or everything");
const made = (a: Ability, label?: (x: Args) => string): Ability => ({ ...a, covers: [], label });

export const FILE_ABILITIES: Ability[] = [
  made(ext("list_folder", "List what's in a folder: how many files of each kind and the newest names.", schema([["folder", FOLDER("the folder"), false]]), "safe", ["whats in my downloads", "list the folder", "show the files in"])),
  made(ext("move_files", "Move files from one folder to another (undo puts them back).", schema([["files", FILES], ["from", FOLDER("from"), false], ["to", FOLDER("to")]]), "undoable",
    ["move", "put my", "into the folder", "move the files"]), (a) => `Move ${s(a, "files")} to ${s(a, "to")}`),
  made(ext("rename_file", "Rename one file in a folder (its ending is kept; undo renames it back).", schema([["name", str("words in its current name")], ["new_name", str("the new name")], ["folder", FOLDER("where it is"), false]]), "undoable",
    ["rename", "call the file", "change the name"]), (a) => `Rename ${s(a, "name")} to ${s(a, "new_name")}`),
  made(ext("sort_folder", "Sort a folder's files into subfolders by month, by kind or by first letter (undo puts them back).", schema([["folder", FOLDER("the folder"), false], ["by", str("how", ["date", "type", "name"]), false]]), "undoable",
    ["sort my", "organize", "tidy up my downloads", "clean up the folder", "by date", "by type"]), (a) => `Sort ${s(a, "folder") || "downloads"} by ${s(a, "by") || "date"}`),
  made(ext("delete_files", "Move files to the Recycle Bin (never permanently; undo brings them back). Always asks first.", schema([["files", FILES], ["from", FOLDER("the folder"), false]]), "ask",
    ["delete", "get rid of", "throw away", "recycle", "bin"]), (a) => `Move ${s(a, "files")} from ${s(a, "from") || "downloads"} to the Recycle Bin`),
];

export const AWARE_ABILITIES: Ability[] = [
  made(ext("read_clipboard", "Read the text on the clipboard (what the owner copied).", NONE, "safe", ["clipboard", "what i copied", "copied text", "paste"])),
  made(ext("selected_text", "Read the text the owner has selected in the window in front.", NONE, "safe", ["selected", "highlighted", "this text", "what i selected"])),
  made(ext("recent_files", "List the files the owner opened recently (newest first).", NONE, "safe", ["recent files", "what was i working on", "the file i just had open", "last document"])),
];

export const POINT_ABILITIES: Ability[] = [
  made(ext("whats_that", "Say what the owner is pointing at (hand on camera, or the mouse): the control and the window.", NONE, "safe", ["whats that", "what is this", "what am i pointing at", "this thing"])),
  made(ext("close_this", "Close the window the owner is pointing at (it asks itself about unsaved work).", NONE, "undoable", ["close this", "close that", "get rid of this window"]), () => "Close the window you're pointing at"),
  made(ext("put_that_there", "Move the window the owner pointed at first to where they point now.", NONE, "undoable", ["put that there", "move that there", "put it there", "move this over there"]), () => "Move that window there"),
];

export const WATCH_ABILITIES: Ability[] = [
  made(ext("watch_me", "Start watching the owner do a task on screen, to learn it (never records passwords).", NONE, "safe", ["watch me", "watch me do this", "learn this", "watch how i"])),
  made(ext("stop_watching", "Stop watching; the steps are kept under a name (asks for one if none was said).", schema([["name", str("what to call it"), false]]), "safe", ["thats it", "done watching", "stop watching", "got it", "and call it"])),
  made(ext("name_learned", "Give the task just watched its name, so saying the name does it.", schema([["name", str("the name")]]), "safe", ["call it", "name it", "save it as"])),
];
