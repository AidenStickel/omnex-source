// Argus brain part 2: the universal screen abilities (Task 1: read any window's controls, click, type, keys, scroll,
// bring a window forward; Task 2: look with the local vision model). Run by the driver (`ctx.ext`, brain/screen.ts and
// brain/part2.ts), for anything on screen that no other ability covers. type_text and press_keys replace the older
// voice actions of the same names (they typed only into Omnex, or asked first): typing and keys are undoable, so they
// run; Enter in a chat app still asks (it sends). Pure. Tests: tests/ui/brainScreen.test.mjs.
import { ext, num, schema, str, type Ability, type Args } from "../abilities.ts";

const s = (a: Args, k: string) => String(a[k] ?? "").trim();
const ROLE = str("what kind of control, when it helps", ["button", "box", "link", "tab", "menu", "item", "checkbox"]);
const WINDOW = str("a window's title or program, when not the one in front");
const BOOL = (description: string) => ({ type: "boolean" as const, description });

function made(a: Ability, o: { covers?: string[]; label?: (x: Args) => string; long?: boolean }): Ability {
  return { ...a, covers: o.covers ?? [], label: o.label, long: o.long };
}

export const SCREEN_ABILITIES: Ability[] = [
  made(ext("screen_elements", "Read the controls (buttons, boxes, links, items) of the window in front or a named window, by name. Use before working on screen.", schema([["window", WINDOW, false]]), "safe",
    ["on screen", "on my screen", "what buttons", "in this window", "read the window"]), { long: true }),
  made(ext("click_element", "Click a control on screen by its visible name (from screen_elements). Never buy, send or delete buttons.", schema([["name", str("the control's name, like Save or Bluetooth")], ["role", ROLE, false], ["window", WINDOW, false], ["double", BOOL("double-click"), false], ["right", BOOL("right-click"), false]]), "undoable",
    ["click", "press the", "tap", "select", "choose", "hit the button", "check the box"]), { label: (a) => `Click ${s(a, "name")}`, long: true }),
  made(ext("type_text", "Type text on screen: into a box named `into`, or wherever the cursor is. `enter` presses Enter after.", schema([["text", str("what to type")], ["into", str("the box's name, like Search or File name"), false], ["window", WINDOW, false], ["enter", BOOL("press Enter afterwards"), false]]), "undoable",
    ["type", "write", "enter the text", "fill in", "put in the box", "search for"]), { covers: ["type_text"], label: (a) => `Type “${s(a, "text").slice(0, 30)}”${s(a, "into") ? ` into ${s(a, "into")}` : ""}`, long: true }),
  made(ext("press_keys", "Press keys or a shortcut in the window in front, like ctrl+s, f2, enter or alt+tab.", schema([["keys", str("keys joined with +, like ctrl+s")]]), "undoable",
    ["press", "hit enter", "shortcut", "keyboard", "ctrl", "control", "escape", "alt tab"]), { covers: ["press_keys"], label: (a) => `Press ${s(a, "keys")}`, long: true }),
  made(ext("scroll_screen", "Scroll the window in front up or down.", schema([["direction", str("up or down", ["up", "down"])], ["amount", num("how far, 1 to 20 (5 = a page)", 1, 20), false]]), "undoable",
    ["scroll", "scroll down", "scroll up", "further down", "page down"]), { label: (a) => `Scroll ${s(a, "direction")}`, long: true }),
  made(ext("focus_window", "Bring a window to the front by its title or program (a certain folder, a Chrome window, a document).", schema([["name", str("words from its title, or the program")]]), "undoable",
    ["bring up the", "switch to the window", "the window called", "go to the folder window"]), { label: (a) => `Bring ${s(a, "name")} to the front`, long: true }),
  // Task 2: the local vision model, only when names can't answer.
  made(ext("look_at_screen", "Look at the screen with the local vision model and answer a question about it (text in pictures, errors, what's shown).", schema([["question", str("what to find out, like what does the error say")], ["area", str("the window in front (default) or the whole screen", ["window", "screen"]), false]]), "safe",
    ["whats on my screen", "look at my screen", "what does it say", "can you see", "what am i looking at", "read the error"]), { label: () => "Look at the screen", long: true }),
  made(ext("find_on_screen", "Find something on screen by how it looks (an icon with no name) with the local vision model; says where.", schema([["description", str("what it looks like, like the gear icon")]]), "safe",
    ["where is the", "find the icon", "where on the screen"]), { label: (a) => `Find ${s(a, "description")} on screen`, long: true }),
];
