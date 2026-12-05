import { GlassRing } from "./GlassRing";
import { RefreshButton } from "./RefreshButton";
import { NotifyButtons } from "./NotifyButtons";
import { useState } from "react";
import { ALWAYS_SHOWN, arrangeHubs, hiddenSet, HUBS, NEWS_HUB, visibleHubs } from "../lib/hubs";
import { useSettings } from "../lib/settings";
import { TourButton } from "./Tour";
import { MenuUsage, SPACE_COLOR, SPACE_INFO, SpaceTiles, useInboxUnread, WorkspaceSwitcher } from "./MenuExtras";
import { NavGlyph } from "./NavGlyph";

export type Page =
  | "overview"
  | "chat"
  | "code"
  | "browser"
  | "multi"
  | "messages"
  | "inbox"
  | "voice"
  | "projects"
  | "automation"
  | "models"
  | "studio"
  | "installs"
  | "aimodels"
  | "skills"
  | "github"
  | "accounts"
  | "connections"
  | "analytics"
  | "settings"
  | "whatsnew"
  | "developer"
  | "storage"
  | "usage"
  | "roadmap"
  | "server"
  | "workflows"
  | "documents"
  | "notes"
  | "aistatus"
  | "history"
  | "slack"
  | "report"
  | "schedules"
  | "pdf"
  | "chatgpt"
  | "images"
  | "profile";

/** 5.5: the sidebar lists hubs (see lib/hubs.ts); every hub, as in Advanced mode. */
export const NAV: { id: Page; label: string; icon: string }[] = HUBS.map(({ id, label, icon }) => ({ id, label, icon }));

export interface NavProps {
  page: Page;
  onNavigate: (p: Page) => void;
  devMode: boolean;
  hasUnreadNews: boolean;
  version: string;
  offline: boolean;
  onToggleOffline: () => void;
  /** 5.5: Advanced mode shows Messages and Developer, and more detail. */
  advanced: boolean;
  onToggleAdvanced: () => void;
  /** 5.7: collapse the sidebar to icons (« / » button, Ctrl+B). Only for the classic sidebar. */
  onToggleCollapse?: () => void;
}

/** All destinations for the current mode, including What's New and the hidden developer page. */
export function allNav(devMode: boolean, advanced = true, menu?: { order: string; hidden: string }) {
  const hubs = menu ? arrangeHubs(visibleHubs(advanced), menu.order, menu.hidden) : visibleHubs(advanced);
  const items: { id: Page; label: string; icon: string }[] = [
    ...hubs.map(({ id, label, icon }) => ({ id, label, icon })),
    { id: NEWS_HUB.id, label: NEWS_HUB.label, icon: NEWS_HUB.icon },
  ];
  if (devMode) items.push({ id: "developer", label: "Developer tools", icon: "⌘" });
  return items;
}

/** 5.5: the Advanced mode switch (sidebar bottom; also Settings → General and Ctrl+Shift+A). */
export function AdvancedSwitch(props: { advanced: boolean; onToggle: () => void; compact?: boolean }) {
  return (
    <button
      className={"mode-toggle" + (props.advanced ? " on" : "") + (props.compact ? " compact" : "")}
      role="switch"
      aria-checked={props.advanced}
      aria-label="Advanced mode"
      onClick={props.onToggle}
      title={props.advanced ? "Advanced mode: all pages and more detail (Ctrl+Shift+A)" : "Simple mode: the essentials, compact (Ctrl+Shift+A)"}
    >
      <span className="mode-track" aria-hidden>
        <span className="mode-knob" />
      </span>
      {!props.compact && <span>Advanced</span>}
    </button>
  );
}

export function Sidebar(props: NavProps & { variant?: "full" | "rail" }) {
  const rail = props.variant === "rail";
  const extra: { id: Page; label: string; icon: string }[] = [{ id: NEWS_HUB.id, label: NEWS_HUB.label, icon: NEWS_HUB.icon }];
  if (props.devMode) extra.push({ id: "developer", label: "Developer tools", icon: "⌘" });
  const { settings, set } = useSettings();
  // 5.8.4 (N130): your own menu order and hidden pages (Arrange menu).
  const [arranging, setArranging] = useState(false);
  const [dragId, setDragId] = useState<Page | null>(null);
  const arranged = arrangeHubs(visibleHubs(props.advanced), settings.menuOrder, settings.menuHidden, arranging);
  // 5.9 fix: while arranging, the order lives here and is saved once (on drop, ↑/↓ or Done). HTML drag and
  // drop never fired on Windows (Tauri's file drop takes those events), so rows move with the pointer instead.
  const [draft, setDraft] = useState<Page[] | null>(null);
  const main = arranging && draft ? draft.map((id) => arranged.find((h) => h.id === id)).filter((h): h is (typeof arranged)[number] => !!h) : arranged;
  const hidden = hiddenSet(settings.menuHidden);
  const inboxUnread = useInboxUnread();
  const saveOrder = (ids: Page[]) => void set("menuOrder", JSON.stringify(ids));
  const moveTo = (from: Page, to: Page) => {
    if (from === to) return;
    setDraft((cur) => {
      const ids = [...(cur ?? arranged.map((h) => h.id))];
      const a = ids.indexOf(from);
      const b = ids.indexOf(to);
      if (a < 0 || b < 0) return cur;
      ids.splice(b, 0, ...ids.splice(a, 1));
      return ids;
    });
  };
  const nudge = (id: Page, d: number) => {
    const ids = [...(draft ?? arranged.map((h) => h.id))];
    const i = ids.indexOf(id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setDraft(ids);
    saveOrder(ids);
  };
  const startArrange = () => { setDraft(arranged.map((h) => h.id)); setArranging(true); };
  const finishArrange = () => { if (draft) saveOrder(draft); setArranging(false); setDraft(null); setDragId(null); };
  /** Pointer drag: the row under the pointer becomes the drop place; saved when you let go. */
  const onPointerDown = (e: React.PointerEvent, id: Page) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    setDragId(id);
    const move = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-hub]") as HTMLElement | null;
      const over = el?.dataset.hub as Page | undefined;
      if (over) moveTo(id, over);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDragId(null);
      setDraft((cur) => { if (cur) saveOrder(cur); return cur; });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const toggleHidden = (id: Page) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    void set("menuHidden", JSON.stringify([...next]));
  };
  const arrangeRow = (n: { id: Page; label: string; icon: string }) => (
    <div
      key={n.id}
      className={"nav-item nav-arrange" + (hidden.has(n.id) ? " is-hidden" : "") + (dragId === n.id ? " dragging" : "")}
      data-hub={n.id}
      onPointerDown={(e) => onPointerDown(e, n.id)}
      title="Drag to move, or use the arrows"
    >
      <span className="nav-grip" aria-hidden>⋮⋮</span>
      <span className="nav-icon" aria-hidden><NavGlyph id={n.id} glyph={n.icon} /></span>
      <span className="grow">{n.label}</span>
      <button className="nav-eye" onClick={() => nudge(n.id, -1)} aria-label={`Move ${n.label} up`} title="Move up">↑</button>
      <button className="nav-eye" onClick={() => nudge(n.id, 1)} aria-label={`Move ${n.label} down`} title="Move down">↓</button>
      {ALWAYS_SHOWN.includes(n.id) ? (
        <span className="nav-eye muted" title="Always shown">·</span>
      ) : (
        <button className="nav-eye" onClick={() => toggleHidden(n.id)} aria-pressed={!hidden.has(n.id)} title={hidden.has(n.id) ? "Show in the menu" : "Hide from the menu"} aria-label={hidden.has(n.id) ? `Show ${n.label}` : `Hide ${n.label}`}>
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            {hidden.has(n.id) ? <><path d="M3 3l18 18" /><path d="M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9" /><path d="M6.6 6.6A17 17 0 0 0 2 12s4 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /></> : <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>}
          </svg>
        </button>
      )}
    </div>
  );

  const item = (n: { id: Page; label: string; icon: string }, idx?: number) => (
    <button
      key={n.id}
      className={"nav-item" + (props.page === n.id ? " active" : "")}
      style={SPACE_COLOR[n.id] ? ({ ["--c" as string]: SPACE_COLOR[n.id] } as React.CSSProperties) : undefined}
      aria-current={props.page === n.id ? "page" : undefined}
      // 5.12: the label carries the unread count and "new" dot, which a plain label would hide.
      aria-label={n.label + (n.id === "inbox" && inboxUnread > 0 ? `, ${inboxUnread} unread` : "") + (n.id === "whatsnew" && props.hasUnreadNews ? ", new" : "")}
      onClick={() => props.onNavigate(n.id)}
      title={`${n.label}${SPACE_INFO[n.id] ? `: ${SPACE_INFO[n.id]}` : ""}${idx !== undefined && idx < 9 ? ` (Ctrl+${idx + 1})` : ""}`}
    >
      <span className="nav-icon" aria-hidden>
        <NavGlyph id={n.id} glyph={n.icon} />
      </span>
      {!rail && <span>{n.label}</span>}
      {n.id === "whatsnew" && props.hasUnreadNews && <span className="dot" aria-label="new" />}
      {n.id === "inbox" && inboxUnread > 0 && <span className="nav-count" aria-label={`${inboxUnread} unread`}>{inboxUnread > 99 ? "99+" : inboxUnread}</span>}
    </button>
  );

  return (
    <nav className={"sidebar" + (rail ? " rail" : "")} aria-label="Main">
      <div className="brand" title={`Omnex v${props.version}`}>
        {rail ? (
          <GlassRing size={36} glow className="rail-mark" title="Omnex" />
        ) : (
          <>
            <GlassRing size={34} glow className="brand-logo" />
            <div className="grow">
              <div className="brand-name">OMNEX</div>
              <div className="brand-sub">v{props.version}</div>
            </div>
            <RefreshButton className="brand-refresh" size={18} />
            {/* 5.6.11: a big collapse button right of the logo (owner). */}
            {props.onToggleCollapse && (
              <button className="brand-collapse" onClick={props.onToggleCollapse} title="Collapse the menu to icons (Ctrl+B)" aria-label="Collapse menu">
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="16" rx="3" />
                  <path d="M9 4v16" />
                  <path d="M16 9l-3 3 3 3" />
                </svg>
              </button>
            )}
          </>
        )}
      </div>
      {rail && props.onToggleCollapse && <button className="menu-toggle" onClick={props.onToggleCollapse} title="Expand menu (Ctrl+B)" aria-label="Expand menu">»</button>}
      {!rail && <WorkspaceSwitcher offline={props.offline} onToggleOffline={props.onToggleOffline} onNavigate={props.onNavigate} />}
      {!rail && <SpaceTiles page={props.page} onNavigate={props.onNavigate} />}
      <div className={"nav-group" + (arranging ? " arranging" : "")}>
        {arranging ? main.map(arrangeRow) : main.map((n, i) => item(n, i))}
        {!rail && (
          <div className="nav-arrange-bar">
            {arranging && <button className="link-btn small" onClick={() => { setDraft(null); void set("menuOrder", ""); void set("menuHidden", ""); }} title="Standard order, nothing hidden">Reset</button>}
            <button className="link-btn small" onClick={() => (arranging ? finishArrange() : startArrange())} title={arranging ? "Finish arranging" : "Drag to reorder the menu and hide pages you don't use"}>
              {arranging ? "Done" : "Arrange menu"}
            </button>
          </div>
        )}
      </div>
      <div className="nav-group nav-bottom">
        {!rail && <MenuUsage offline={props.offline} onNavigate={props.onNavigate} />}
        <NotifyButtons vertical={rail} />
        {rail && <button
          className={"offline-toggle" + (props.offline ? " on" : "")}
          onClick={props.onToggleOffline}
          aria-pressed={props.offline}
          aria-label={props.offline ? "Offline mode on" : "Online"}
          title={props.offline ? "Offline mode: cloud requests are blocked. Click to go online." : "Emergency offline switch: block all cloud requests"}
        >
          <span aria-hidden>{props.offline ? "⛔" : "●"}</span>
          {!rail && (props.offline ? "Offline mode" : "Online")}
        </button>}
        <button className="nav-item feedback-btn" onClick={() => window.dispatchEvent(new Event("omnex:open-feedback"))} aria-label="Report a bug or send feedback" title="Report a bug or send feedback">
          <span className="nav-icon" aria-hidden><NavGlyph id="feedback" glyph="✉" /></span>
          {!rail && <span>Feedback</span>}
        </button>
        {extra.map((n) => item(n))}
        <TourButton compact={rail} />
        <AdvancedSwitch advanced={props.advanced} onToggle={props.onToggleAdvanced} compact={rail} />
      </div>
    </nav>
  );
}

/** Bento Board (#10): logo + nav pills across the top. */
export function TopNav(props: NavProps) {
  const { settings } = useSettings();
  const menu = { order: settings.menuOrder, hidden: settings.menuHidden };
  return (
    <nav className="topnav" aria-label="Main">
      <div className="topnav-brand" title={`Omnex v${props.version}`}>
        <GlassRing size={30} glow />
        <span>Omnex</span>
      </div>
      <div className="topnav-items">
        {allNav(props.devMode, props.advanced, menu).map((n, i) => (
          <button
            key={n.id}
            className={"pill" + (props.page === n.id ? " active" : "")}
            aria-current={props.page === n.id ? "page" : undefined}
            onClick={() => props.onNavigate(n.id)}
            title={i < 9 ? `Ctrl+${i + 1}` : undefined}
          >
            {n.label}
            {n.id === "whatsnew" && props.hasUnreadNews && <span className="dot" aria-label="new" />}
          </button>
        ))}
      </div>
      <NotifyButtons />
      <TourButton compact />
      <AdvancedSwitch advanced={props.advanced} onToggle={props.onToggleAdvanced} compact />
      <button
        className={"offline-toggle compact" + (props.offline ? " on" : "")}
        onClick={props.onToggleOffline}
        aria-pressed={props.offline}
        title="Emergency offline switch"
      >
        <span aria-hidden>{props.offline ? "⛔" : "●"}</span>
        {props.offline ? "Offline" : "Online"}
      </button>
    </nav>
  );
}
