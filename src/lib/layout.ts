import type { Theme } from "./settings";

/** App shell per theme: Carbon Pro → menu that collapses to an icon rail; Light → classic sidebar.
 *  5.12: "topbar" and "ide" stay in the type for older checks but are never returned (Bento and Workbench were removed). */
export type Layout = "sidebar" | "rail" | "topbar" | "ide";

export function layoutFor(theme: Theme): Layout {
  return theme === "carbon" ? "rail" : "sidebar";
}

export function relTime(ms: number): string {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 2 * 86400) return "Yesterday";
  if (s < 7 * 86400) return new Date(ms).toLocaleDateString(undefined, { weekday: "short" });
  return new Date(ms).toLocaleDateString();
}
