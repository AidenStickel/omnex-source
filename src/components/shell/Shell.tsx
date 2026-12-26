// Redesign 2026-12: the one app shell for Linear Pro and Notion Workspace. Every page gets the same menu: M2 (the
// sectioned sidebar, default) or M3 (top bar + mega-menu), picked in Settings → Appearance, with the switch
// button in the menu's tools or Ctrl+Shift+M. The secondary and companion windows never draw the shell.
import { useEffect } from "react";
import { useSettings } from "../../lib/settings";
import type { NavProps, Page } from "../Sidebar";
import { pageLabel, shellPlaceOf } from "./shellData";
import { ShellSide } from "./ShellSide";
import { ShellTop } from "./ShellTop";
import "../../shell.css";

export function ShellNav(props: NavProps & { rail: boolean; setRail: (on: boolean) => void }) {
  const { settings, set } = useSettings();
  const m3 = settings.shellMenu === "m3";
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        void set("shellMenu", m3 ? "m2" : "m3");
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [m3, set]);
  return m3 ? <ShellTop {...props} /> : <ShellSide {...props} />;
}

/** M2's slim bar above a page: where you are (place › page). Chat, Code and Multi-AI have their own toolbars. */
export function ShellCrumb(props: { page: Page; onNavigate: (p: Page) => void }) {
  const place = shellPlaceOf(props.page);
  if (!place || ["chat", "code", "multi", "images"].includes(props.page)) return null;
  return (
    <div className="sh-crumb" aria-label="You are here">
      <button onClick={() => props.onNavigate(place.id)}>{place.label}</button>
      <span aria-hidden>›</span>
      <b>{pageLabel(props.page)}</b>
    </div>
  );
}
