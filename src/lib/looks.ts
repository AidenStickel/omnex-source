// 5.10 (N156): the ten Chat / Code sidebar looks and the ten Menu designs (docs/code-page-looks).
// The owner picked look 7 (Split Panel) with menu 10 (Icon launcher) as the default for everyone.
// Settings → Appearance picks a look and a menu, and can change each part of a look.
import { useSettings } from "./settings";

export type SwitchStyle = "icons" | "rail" | "segmented" | "pills" | "bottom";
export type EnvStyle = "groups" | "cards" | "dots" | "tree" | "split";
export type PickerPlace = "composer" | "topbar" | "breadcrumb" | "home";
export type DialogStyle = "modal" | "wizard" | "sheet" | "drawer";

export interface LookParts {
  switch: SwitchStyle;
  env: EnvStyle;
  picker: PickerPlace;
  dialog: DialogStyle;
  dense?: boolean;
  quiet?: boolean;
}
export interface Look { id: number; name: string; blurb: string; best: string; menu: number; parts: LookParts }

export const LOOKS: Look[] = [
  { id: 1, name: "Claude Classic", blurb: "Closest to the Claude app: icon row on top, environments as headings with their sessions underneath.", best: "Feeling at home if you use the Claude app.", menu: 1, parts: { switch: "icons", env: "groups", picker: "composer", dialog: "modal" } },
  { id: 2, name: "Carbon Rail", blurb: "A thin rail on the far left holds Chat, Code and Menu; the panel beside it is all recents.", best: "Keeping Omnex's rail while gaining room for recents.", menu: 2, parts: { switch: "rail", env: "groups", picker: "topbar", dialog: "modal" } },
  { id: 3, name: "Tiles", blurb: "Chat | Code as one wide switch; each environment is a card with its folder, branch and sessions.", best: "Seeing folders and session counts at a glance.", menu: 3, parts: { switch: "segmented", env: "cards", picker: "composer", dialog: "wizard" } },
  { id: 4, name: "Status Board", blurb: "Compact environment rows with a live dot (running, waiting for you, idle) and a session count.", best: "Running several agents and spotting which one needs you.", menu: 4, parts: { switch: "pills", env: "dots", picker: "topbar", dialog: "sheet" } },
  { id: 5, name: "Bottom Tabs", blurb: "Chat and Code tabs sit at the bottom of the sidebar like a phone app; the top is all recents.", best: "Big screens where the top of the sidebar is for recents only.", menu: 5, parts: { switch: "bottom", env: "tree", picker: "breadcrumb", dialog: "modal" } },
  { id: 6, name: "Command", blurb: "Built for the keyboard: the Menu is a search box with shortcuts.", best: "Keyboard users who know where they want to go.", menu: 6, parts: { switch: "segmented", env: "groups", picker: "composer", dialog: "sheet" } },
  { id: 7, name: "Split Panel", blurb: "The sidebar splits in two: environments on top, the chosen environment's sessions below.", best: "Environments with many sessions each.", menu: 10, parts: { switch: "icons", env: "split", picker: "topbar", dialog: "drawer" } },
  { id: 8, name: "Dense", blurb: "Tight rows, folder paths in small type and keyboard hints everywhere. Fits the most on screen.", best: "Laptops and long lists of environments.", menu: 8, parts: { switch: "pills", env: "dots", picker: "breadcrumb", dialog: "modal", dense: true } },
  { id: 9, name: "Workspace Cards", blurb: "The Code start screen asks which environment to work in, with big cards.", best: "Starting fresh tasks often in different projects.", menu: 9, parts: { switch: "segmented", env: "cards", picker: "home", dialog: "wizard" } },
  { id: 10, name: "Focus", blurb: "A quiet rail and a clean start screen; everything else stays out of the way.", best: "Long focused sessions with little on screen.", menu: 10, parts: { switch: "rail", env: "tree", picker: "home", dialog: "modal", quiet: true } },
];

export interface MenuDesign { id: number; name: string; how: string; floating?: boolean; sheet?: boolean }
export const MENUS: MenuDesign[] = [
  { id: 1, name: "Grouped list", how: "Folds open under the Menu button: pages in six named groups that fold on their own." },
  { id: 2, name: "Three columns", how: "A wide panel with three columns; every page shows what's inside.", floating: true },
  { id: 3, name: "Tile grid", how: "Two columns of tiles with live badges." },
  { id: 4, name: "By status", how: "What needs you first, then what's running, then everything else." },
  { id: 5, name: "Bottom sheet", how: "Rises from the bottom of the sidebar with an icon grid per group.", sheet: true },
  { id: 6, name: "Search first", how: "A Go to… box with recent pages and a shortcut beside each page." },
  { id: 7, name: "Mega menu", how: "Groups on the left; point at one to see its pages and their tabs.", floating: true },
  { id: 8, name: "Compact index", how: "Two tight text columns with an Alt+number for each page." },
  { id: 9, name: "Favorites first", how: "Cards with a description; star the pages you use most." },
  { id: 10, name: "Icon launcher", how: "A quiet grid of icons with small labels and a search box, opening beside the sidebar.", floating: true },
];

export const SWITCH_STYLES: { id: SwitchStyle; label: string }[] = [
  { id: "icons", label: "Icons on top" }, { id: "rail", label: "Thin rail" }, { id: "segmented", label: "Wide switch" }, { id: "pills", label: "Pills" }, { id: "bottom", label: "Tabs at the bottom" },
];
export const ENV_STYLES: { id: EnvStyle; label: string }[] = [
  { id: "split", label: "Split: environments, then sessions" }, { id: "groups", label: "Headings with sessions" }, { id: "cards", label: "Cards" }, { id: "dots", label: "Status rows" }, { id: "tree", label: "Folder tree" },
];
export const PICKER_PLACES: { id: PickerPlace; label: string }[] = [
  { id: "topbar", label: "Top bar" }, { id: "composer", label: "Above the message box" }, { id: "breadcrumb", label: "Breadcrumb" }, { id: "home", label: "Start screen" },
];
export const DIALOG_STYLES: { id: DialogStyle; label: string }[] = [
  { id: "drawer", label: "Tall drawer" }, { id: "modal", label: "Centered" }, { id: "wizard", label: "Three steps" }, { id: "sheet", label: "Slides in from the right" },
];

export interface ResolvedLook extends LookParts { look: number; menu: number; name: string }

function parseParts(raw: string): Partial<LookParts> {
  try {
    const v = JSON.parse(raw || "{}");
    return v && typeof v === "object" ? (v as Partial<LookParts>) : {};
  } catch {
    return {};
  }
}

export function resolveLook(look: number, menu: number, partsRaw: string): ResolvedLook {
  const L = LOOKS.find((l) => l.id === look) ?? LOOKS[6];
  const over = parseParts(partsRaw);
  const parts: LookParts = { ...L.parts, ...over };
  return { ...parts, look: L.id, name: L.name, menu: MENUS.some((m) => m.id === menu) ? menu : 10 };
}

/** The look in use (Settings → Appearance). */
export function useLook(): ResolvedLook {
  const { settings } = useSettings();
  return resolveLook(settings.codeLook, settings.menuStyle, settings.codeParts);
}
