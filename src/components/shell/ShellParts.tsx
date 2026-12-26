// Redesign 2026-12: small parts both menus use: the logo, the search button, a page row and the footer tools.
import type { ReactNode } from "react";
import logo from "../../assets/omnex-logo.png";
import { OPEN_PALETTE } from "../../lib/voice/events";
import { useSettings } from "../../lib/settings";
import { Ico } from "../code/Ico";
import { NavGlyph } from "../NavGlyph";
import { NotifyButtons } from "../NotifyButtons";
import { OPEN_TOUR } from "../Tour";
import { AdvancedSwitch, type NavProps, type Page } from "../Sidebar";
import { pageGlyph, pageLabel } from "./shellData";

export const openPalette = (query = "") => window.dispatchEvent(new CustomEvent(OPEN_PALETTE, { detail: { query } }));

export function Brand(props: { name?: boolean; version: string }) {
  return (
    <span className="sh-brand" title={`Omnex v${props.version}`}>
      <img src={logo} alt="" width={20} height={20} />
      {props.name !== false && <b>Omnex</b>}
    </span>
  );
}

export function SearchButton(props: { compact?: boolean; label?: string; className?: string }) {
  return (
    <button className={props.className ?? "sh-search"} onClick={() => openPalette()} title="Search pages, chats, settings and commands (Ctrl+K)" aria-label="Search or jump to (Ctrl+K)">
      <Ico n="search" s={14} />
      {!props.compact && <span className="grow">{props.label ?? "Search or jump to"}</span>}
      {!props.compact && <kbd>Ctrl K</kbd>}
    </button>
  );
}

/** One page in the menu: icon, name, an optional count, and a pin button that shows on hover. */
export function PageRow(props: { id: Page; current: Page; onGo: (p: Page) => void; count?: number; pinned?: boolean; onPin?: (p: Page) => void; sub?: boolean; adv?: boolean; rail?: boolean; extra?: ReactNode }) {
  const on = props.current === props.id;
  const label = pageLabel(props.id);
  return (
    <div className={"sh-row" + (on ? " on" : "") + (props.sub ? " sub" : "")}>
      <button className="sh-row-b" aria-current={on ? "page" : undefined} onClick={() => props.onGo(props.id)} title={label} aria-label={label + (props.count ? `, ${props.count} unread` : "")}>
        <span className="sh-ic" aria-hidden><NavGlyph id={props.id} glyph={pageGlyph(props.id)} /></span>
        {!props.rail && <span className="sh-lb">{label}</span>}
        {!props.rail && props.adv && <span className="sh-adv">Adv.</span>}
        {!props.rail && props.extra}
        {!props.rail && !!props.count && <em className="sh-n">{props.count > 99 ? "99+" : props.count}</em>}
      </button>
      {!props.rail && props.onPin && (
        <button className={"sh-pin" + (props.pinned ? " on" : "")} onClick={() => props.onPin?.(props.id)} title={props.pinned ? "Unpin" : "Pin to the top of the menu"} aria-label={(props.pinned ? "Unpin " : "Pin ") + label} aria-pressed={!!props.pinned}>
          <Ico n="pin" s={12} />
        </button>
      )}
    </div>
  );
}

export const openFeedback = () => window.dispatchEvent(new Event("omnex:open-feedback"));
export const openTour = () => window.dispatchEvent(new Event(OPEN_TOUR));

/** Footer tools (compact: the M3 top bar, which moves feedback, the tutorial and What's New into the mega-menu): notifications, profile and exit; then feedback, tutorial, What's New, offline, Advanced and the menu switch. */
export function ShellTools(props: NavProps & { vertical?: boolean; compact?: boolean }) {
  const { settings, set } = useSettings();
  const m3 = settings.shellMenu === "m3";
  const v = props.vertical;
  return (
    <div className={"sh-tools" + (v ? " vertical" : "")}>
      <NotifyButtons vertical={v} />
      <div className="sh-tools-row">
        {!props.compact && <>
        <button className="sh-ib" onClick={() => window.dispatchEvent(new Event("omnex:open-feedback"))} title="Report a bug or send feedback" aria-label="Report a bug or send feedback"><NavGlyph id="feedback" glyph="✉" /></button>
        <button className="sh-ib sh-help" onClick={() => window.dispatchEvent(new Event(OPEN_TOUR))} title="Feature tutorial (F1)" aria-label="Feature tutorial">?</button>
        <button className={"sh-ib" + (props.page === "whatsnew" ? " on" : "")} onClick={() => props.onNavigate("whatsnew")} title="What's New" aria-label={"What's New" + (props.hasUnreadNews ? ", new" : "")}>
          <NavGlyph id="whatsnew" glyph="✸" />
          {props.hasUnreadNews && <i className="sh-dot" aria-hidden />}
        </button>
        </>}
        <button className={"sh-ib" + (props.offline ? " warn" : "")} onClick={props.onToggleOffline} aria-pressed={props.offline} title={props.offline ? "Offline mode: cloud requests are blocked. Click to go online." : "Emergency offline switch: block all cloud requests"} aria-label={props.offline ? "Offline mode on" : "Online"}>
          <span aria-hidden>{props.offline ? "⛔" : "●"}</span>
        </button>
        <button className="sh-ib" onClick={() => void set("shellMenu", m3 ? "m2" : "m3")} title={m3 ? "Switch to the sidebar menu (Ctrl+Shift+M)" : "Switch to the top bar menu (Ctrl+Shift+M)"} aria-label={m3 ? "Switch to the sidebar menu" : "Switch to the top bar menu"}>
          <Ico n={m3 ? "panel" : "menu"} s={15} />
        </button>
        <AdvancedSwitch advanced={props.advanced} onToggle={props.onToggleAdvanced} compact />
      </div>
    </div>
  );
}
