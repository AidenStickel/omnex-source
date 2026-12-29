// Pill Tabs (2026-12-27): the classic menus load only when a classic look is picked (Settings → Appearance in
// Advanced mode): Linear Pro and Notion draw the one app shell (M2 sidebar or M3 top bar), Carbon Pro and Light the
// sidebar with hub tabs and the Chat mode bar. Clean Slate draws components/pills instead, so none of this is in the
// start-up files.
import type { Hub } from "../../lib/hubs";
import { Sidebar, type NavProps, type Page } from "../Sidebar";
import { ShellCrumb, ShellNav } from "./Shell";

export { ShellCrumb };

export function ClassicNav(props: NavProps & { shell: boolean; rail: boolean; toggleMenu: () => void }) {
  const { shell, rail, toggleMenu, ...nav } = props;
  return shell ? <ShellNav {...nav} rail={rail} setRail={(on) => on !== rail && toggleMenu()} /> : <Sidebar {...nav} variant={rail ? "rail" : "full"} onToggleCollapse={toggleMenu} />;
}

/** The classic hub's page tabs above a page. */
export function ClassicTabs(props: { hub: Hub; tabs: NonNullable<Hub["tabs"]>; page: Page; onNavigate: (p: Page) => void }) {
  return (
    <div className="seg hub-tabs" role="tablist" aria-label={props.hub.label}>
      {props.tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={props.page === t.id} className={props.page === t.id ? "on" : ""} onClick={() => props.onNavigate(t.id)}>
          {t.icon && <span aria-hidden>{t.icon} </span>}
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** The classic AI Chat mode switch above Multi-AI and Images. */
export function ChatModeBar(props: { page: Page; onNavigate: (p: Page) => void }) {
  const modes: [Page, string][] = [["chat", "✦ Chat"], ["multi", "⁂ Multi-AI"], ["images", "🖼 Images"]];
  return (
    <div className="seg hub-bar" role="tablist" aria-label="Chat mode">
      {modes.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={props.page === id} className={props.page === id ? "on" : ""} onClick={() => props.onNavigate(id)}>{label}</button>
      ))}
    </div>
  );
}
