import { GlassRing } from "./GlassRing";
import { NotifyButtons } from "./NotifyButtons";
import { HUBS, NEWS_HUB, visibleHubs } from "../lib/hubs";
import { TourButton } from "./Tour";
import { MenuUsage, SPACE_COLOR, SPACE_INFO, SpaceTiles, useInboxUnread, WorkspaceSwitcher } from "./MenuExtras";
import { NavGlyph } from "./NavGlyph";

export type Page =
  | "overview"
  | "chat"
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
export function allNav(devMode: boolean, advanced = true) {
  const items: { id: Page; label: string; icon: string }[] = [
    ...visibleHubs(advanced).map(({ id, label, icon }) => ({ id, label, icon })),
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
  const main = visibleHubs(props.advanced);
  const inboxUnread = useInboxUnread();

  const item = (n: { id: Page; label: string; icon: string }, idx?: number) => (
    <button
      key={n.id}
      className={"nav-item" + (props.page === n.id ? " active" : "")}
      style={SPACE_COLOR[n.id] ? ({ ["--c" as string]: SPACE_COLOR[n.id] } as React.CSSProperties) : undefined}
      aria-current={props.page === n.id ? "page" : undefined}
      aria-label={n.label}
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
      <div className="nav-group">{main.map((n, i) => item(n, i))}</div>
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
  return (
    <nav className="topnav" aria-label="Main">
      <div className="topnav-brand" title={`Omnex v${props.version}`}>
        <GlassRing size={30} glow />
        <span>Omnex</span>
      </div>
      <div className="topnav-items">
        {allNav(props.devMode, props.advanced).map((n, i) => (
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
