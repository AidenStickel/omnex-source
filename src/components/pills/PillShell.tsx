// Pill Tabs (owner's pick, 2026-12-27): the app shell of Clean Slate A (docs/overhaul-looks/preview/r2-cs-a.js).
// One header row: the Omnex logo, the 8 hub pills centered (each with a hover dropdown of its pages), then search,
// Simple / Advanced, the Settings gear (with its own dropdown), notifications, profile and Exit. Under it, every hub
// page except Home gets the title row: hub name and line, its gear, and its pages as pill tabs.
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import logo from "../../assets/omnex-logo.png";
import type { NavProps, Page } from "../Sidebar";
import { NotifyButtons } from "../NotifyButtons";
import { useNc } from "../../lib/ncStore";
import { OPEN_PALETTE } from "../../lib/voice/events";
import { BAR_HUBS, pillHub, pillHubOf, pillTabs, type PillHub, type PillPage } from "../../lib/pillHubs";
import { HubPill } from "./HubPill";
import { PillIcon } from "./PillIcon";
import { openGear, openPillPage, useHoverMenu } from "./useHoverMenu";

export function ModeSwitch(props: { advanced: boolean; onToggle: () => void }) {
  const pick = (adv: boolean) => adv !== props.advanced && props.onToggle();
  return (
    <div className="px-sa" role="radiogroup" aria-label="Mode" title="Simple hides advanced buttons and tabs (Ctrl+Shift+A)">
      <button role="radio" aria-checked={!props.advanced} className={props.advanced ? "" : "on"} onClick={() => pick(false)}>Simple</button>
      <button role="radio" aria-checked={props.advanced} className={props.advanced ? "on" : ""} onClick={() => pick(true)}>Advanced</button>
    </div>
  );
}

export function PillShell(props: NavProps) {
  const menu = useHoverMenu();
  const nc = useNc();
  // Esc closes a menu the mouse opened (the keyboard's own Esc is handled in the menu).
  const { open, now } = menu;
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && now(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, now]);
  const common = { page: props.page, advanced: props.advanced, devMode: props.devMode, menu, onNavigate: props.onNavigate };
  return (
    <header className="px-top">
      <button className="px-brand" onClick={() => props.onNavigate("overview")} title={`Omnex v${props.version}`}>
        <img src={logo} alt="" width={24} height={24} />
        <b>Omnex</b>
      </button>
      <nav className="px-bar" aria-label="Hubs">
        {BAR_HUBS.map((h) => (
          <HubPill key={h.key} hub={h} {...common} dot={h.key === "home" && (nc.unread > 0 || props.hasUnreadNews)} counts={h.key === "home" ? { inbox: nc.unread } : undefined} />
        ))}
      </nav>
      <div className="px-right">
        {props.offline && <button className="px-off" onClick={props.onToggleOffline} title="Offline mode: cloud requests are blocked. Click to go online.">Offline</button>}
        <button className="px-ib" onClick={() => window.dispatchEvent(new CustomEvent(OPEN_PALETTE, { detail: { query: "" } }))} title="Search pages, chats, settings and commands (Ctrl+K)" aria-label="Search or jump to (Ctrl+K)">
          <PillIcon n="search" s={17} />
        </button>
        <ModeSwitch advanced={props.advanced} onToggle={props.onToggleAdvanced} />
        <HubPill hub={pillHub("settings")} {...common} iconOnly />
        <NotifyButtons className="px-nc" />
      </div>
    </header>
  );
}

/** A hub's pages as pill tabs (the example's seg2 tabs). */
export function PillTabs(props: { hub: PillHub; tabs: PillPage[]; page: Page; onNavigate: (p: Page) => void; className?: string; counts?: Partial<Record<Page, number>> }) {
  return (
    <nav className={"px-tabs" + (props.className ? " " + props.className : "")} role="tablist" aria-label={`${props.hub.label} pages`}>
      {props.tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={t.id === props.page} className={t.id === props.page ? "on" : ""} data-page={t.id} onClick={() => openPillPage(t, props.onNavigate)}>
          {t.label}
          {!!props.counts?.[t.id] && <span className="px-tc">{props.counts[t.id]}</span>}
          {t.advanced && <em className="px-adv" title="Advanced">A</em>}
        </button>
      ))}
    </nav>
  );
}

/** The gear beside a hub's title: opens that hub's settings. */
export function HubGear(props: { hub: PillHub; onNavigate: (p: Page) => void }) {
  return (
    <button className="px-gear" onClick={() => openGear(props.hub.gear, props.onNavigate)} title={`${props.hub.label} settings`} aria-label={`${props.hub.label} settings`}>
      <PillIcon n="gear" s={16} />
    </button>
  );
}

/** The title row above a hub page: name and line on the left, the gear, the pill tabs in the middle and a slot
 *  (#px-acts) on the right where a page can put its own buttons (phase 2). Home draws its own (PillHome). */
export function PillHead(props: { page: Page; advanced: boolean; devMode: boolean; onNavigate: (p: Page) => void }) {
  const hub = pillHubOf(props.page);
  if (!hub || props.page === "overview") return null;
  const tabs = pillTabs(hub, props.advanced, props.devMode, props.page);
  return (
    <div className="px-head">
      <div className="px-title">
        <h1>{hub.label}</h1>
        <p>{hub.desc}</p>
      </div>
      {hub.key !== "settings" && <HubGear hub={hub} onNavigate={props.onNavigate} />}
      <span className="grow" />
      {tabs.length > 0 && <PillTabs hub={hub} tabs={tabs} page={props.page} onNavigate={props.onNavigate} />}
      <span className="grow" />
      <div className="px-acts" id="px-acts" />
    </div>
  );
}

/** Phase 2: a page puts its main buttons on the hub's title row (right side, like the example's actions). Outside
 *  Clean Slate (no title row) the buttons draw where the page placed them. */
export function HubActions(props: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    setSlot(document.getElementById("px-acts"));
    setChecked(true);
  }, []);
  if (!checked) return null;
  return slot ? createPortal(props.children, slot) : <>{props.children}</>;
}
