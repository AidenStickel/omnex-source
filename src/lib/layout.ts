import type { Theme } from "./settings";

/** App shell per theme, matching the design directions:
 *  aurora → floating icon rail (#2), bento → top bar with pills (#10),
 *  synthwave → command panel (#13), orbit → floating radial menu (layout #5),
 *  workbench → IDE shell with bottom panel (layout #22); everything else → classic sidebar. */
export type Layout = "sidebar" | "rail" | "topbar" | "command" | "radial" | "ide";

export function layoutFor(theme: Theme): Layout {
  switch (theme) {
    case "aurora":
      return "rail";
    case "bento":
      return "topbar";
    case "synthwave":
      return "command";
    case "orbit":
      return "radial";
    case "workbench":
      return "ide";
    default:
      return "sidebar";
  }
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
