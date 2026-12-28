// Redesign 2026-12 (docs/superpowers/specs/2026-12-26-redesign-design.md): two look themes, each with three
// variants, drawn from docs/redesign-concepts/c2.css (Linear Pro) and c4.css (Notion Workspace). The colors
// live in src/tokens.css; this file names them for Appearance and tells the shell which variant is light.
// Carbon Pro and Light stay as extra choices; they keep their own CSS (carbon.css loads only when picked).
import type { Theme } from "./settings";

export type LookTheme = "linear" | "notion" | "slate";
export interface Variant {
  id: string;
  name: string;
  note: string;
  light: boolean;
  /** Preview colors for the picker: side, page, accent, text. */
  swatch: [string, string, string, string];
}

export const LOOK_VARIANTS: Record<LookTheme, Variant[]> = {
  // Pill Tabs (owner's pick, 2026-12-27): Clean Slate A, near-black + Argus cyan, with the example's light sample.
  slate: [
    { id: "dark", name: "Dark", note: "Default · near-black, soft panels, Argus cyan", light: false, swatch: ["#16181b", "#0b0c0e", "#2fe6ff", "#f1f2f4"] },
    { id: "light", name: "Light", note: "Soft white panels on light gray", light: true, swatch: ["#ffffff", "#f5f5f7", "#2fe6ff", "#1d1d1f"] },
  ],
  linear: [
    { id: "graphite", name: "Graphite", note: "Default · dark, dense, calm", light: false, swatch: ["#0b0b0d", "#101012", "#7466ff", "#e3e3e8"] },
    { id: "snow", name: "Snow", note: "Bright white", light: true, swatch: ["#f6f6f8", "#ffffff", "#5b50e8", "#1b1b20"] },
    { id: "ink", name: "Ink", note: "Deep blue", light: false, swatch: ["#080c12", "#0c1118", "#3d8bff", "#dfe7f2"] },
  ],
  notion: [
    { id: "soft", name: "Soft dark", note: "Default · soft, document-like", light: false, swatch: ["#202020", "#191919", "#8f73f0", "#e3e3e1"] },
    { id: "paper", name: "Paper", note: "Clean white page", light: true, swatch: ["#f8f8f7", "#ffffff", "#7c5cdb", "#37352f"] },
    { id: "sepia", name: "Sepia", note: "Warm paper", light: true, swatch: ["#efe5d3", "#f7f0e3", "#a35d24", "#3f3122"] },
  ],
};

export const LOOK_NAMES: Record<string, string> = { slate: "Clean Slate", linear: "Linear Pro", notion: "Notion Workspace", carbon: "Carbon Pro", light: "Light" };

/** True for the redesign looks (tokens in tokens.css, line icons). Linear and Notion draw the classic shell (M2 or M3). */
export function isLookTheme(theme: Theme | string): theme is LookTheme {
  return theme === "linear" || theme === "notion" || theme === "slate";
}

/** Pill Tabs: Clean Slate draws the pill shell (components/pills) instead of a sidebar. */
export function isPillTheme(theme: Theme | string): boolean {
  return theme === "slate";
}

/** The variant in use: the saved one when it belongs to this look, else the look's default (its first). */
export function variantOf(theme: Theme | string, saved: string): Variant | null {
  if (!isLookTheme(theme)) return null;
  const list = LOOK_VARIANTS[theme];
  return list.find((v) => v.id === saved) ?? list[0];
}

/** Display name, for example "Linear Pro · Snow". */
export function themeLabel(theme: Theme | string, saved: string): string {
  const v = variantOf(theme, saved);
  return (LOOK_NAMES[theme] ?? theme) + (v ? ` · ${v.name}` : "");
}

/**
 * The attributes the root element gets. Look themes set data-theme to "dark" or "light" so every older
 * Light override (code.css, v55.css, ...) still applies to Snow, Paper and Sepia; data-look and data-variant
 * pick the tokens; data-shell picks the menu (m2 sidebar or m3 top bar).
 */
export function rootAttrs(theme: Theme, saved: string, menu: string): { theme: string; look?: string; variant?: string; shell?: string } {
  const v = variantOf(theme, saved);
  if (!v) return { theme };
  return { theme: v.light ? "light" : "dark", look: theme, variant: v.id, shell: theme === "slate" ? "pills" : menu === "m3" ? "m3" : "m2" };
}
