import logo from "../assets/omnex-logo.png";
import { HexMark } from "./HexMark";
import { NotifyButtons } from "./NotifyButtons";

export type Page =
  | "overview"
  | "chat"
  | "multi"
  | "messages"
  | "projects"
  | "automation"
  | "models"
  | "studio"
  | "installs"
  | "github"
  | "connections"
  | "analytics"
  | "settings"
  | "whatsnew"
  | "developer"
  | "storage"
  | "usage"
  | "roadmap"
  | "profile";

export const NAV: { id: Page; label: string; icon: string }[] = [
  { id: "overview", label: "Overview", icon: "◈" },
  { id: "chat", label: "AI Chat", icon: "✦" },
  { id: "messages", label: "Messages", icon: "✉" },
  { id: "projects", label: "Projects", icon: "▤" },
  { id: "automation", label: "Automation", icon: "⟳" },
  { id: "usage", label: "Usage", icon: "⏳" },
  { id: "models", label: "Local AI Center", icon: "⬢" },
  { id: "connections", label: "Connections", icon: "⇄" },
  { id: "installs", label: "Installs", icon: "⤓" },
  { id: "studio", label: "Developer Studio", icon: "⌨" },
  { id: "github", label: "GitHub & skills", icon: "⌘" },
  { id: "analytics", label: "Analytics", icon: "▥" },
  { id: "settings", label: "Settings", icon: "⚙" },
];

export interface NavProps {
  page: Page;
  onNavigate: (p: Page) => void;
  devMode: boolean;
  hasUnreadNews: boolean;
  version: string;
  offline: boolean;
  onToggleOffline: () => void;
}

/** All destinations including What's New (Ctrl+9) and Developer. */
export function allNav(devMode: boolean) {
  const items = [...NAV, { id: "whatsnew" as Page, label: "What's New", icon: "✸" }, { id: "roadmap" as Page, label: "Roadmap", icon: "⛳" }];
  if (devMode) items.push({ id: "developer", label: "Developer", icon: "⌘" });
  return items;
}

export function Sidebar(props: NavProps & { variant?: "full" | "rail" }) {
  const rail = props.variant === "rail";
  const extra: { id: Page; label: string; icon: string }[] = [
    { id: "whatsnew", label: "What's New", icon: "✸" },
    { id: "roadmap", label: "Roadmap", icon: "⛳" },
  ];
  if (props.devMode) extra.push({ id: "developer", label: "Developer", icon: "⌘" });

  const item = (n: { id: Page; label: string; icon: string }, idx?: number) => (
    <button
      key={n.id}
      className={"nav-item" + (props.page === n.id ? " active" : "")}
      aria-current={props.page === n.id ? "page" : undefined}
      aria-label={n.label}
      onClick={() => props.onNavigate(n.id)}
      title={idx !== undefined ? `${n.label} (Ctrl+${idx + 1})` : n.label}
    >
      <span className="nav-icon" aria-hidden>
        {n.icon}
      </span>
      {!rail && <span>{n.label}</span>}
      {n.id === "whatsnew" && props.hasUnreadNews && <span className="dot" aria-label="new" />}
    </button>
  );

  return (
    <nav className={"sidebar" + (rail ? " rail" : "")} aria-label="Main">
      <div className="brand" title={`Omnex v${props.version}`}>
        {rail ? (
          <HexMark size={34} className="rail-mark" />
        ) : (
          <>
            <img src={logo} alt="" className="brand-logo" />
            <div>
              <div className="brand-name">OMNEX</div>
              <div className="brand-sub">v{props.version}</div>
            </div>
          </>
        )}
      </div>
      <div className="nav-group">{NAV.map((n, i) => item(n, i))}</div>
      <div className="nav-group nav-bottom">
        <NotifyButtons vertical={rail} />
        <button
          className={"offline-toggle" + (props.offline ? " on" : "")}
          onClick={props.onToggleOffline}
          aria-pressed={props.offline}
          aria-label={props.offline ? "Offline mode on" : "Online"}
          title={props.offline ? "Offline mode: cloud requests are blocked. Click to go online." : "Emergency offline switch: block all cloud requests"}
        >
          <span aria-hidden>{props.offline ? "⛔" : "●"}</span>
          {!rail && (props.offline ? "Offline mode" : "Online")}
        </button>
        {extra.map((n) => item(n))}
      </div>
    </nav>
  );
}

/** Bento Board (#10): logo + nav pills across the top. */
export function TopNav(props: NavProps) {
  return (
    <nav className="topnav" aria-label="Main">
      <div className="topnav-brand" title={`Omnex v${props.version}`}>
        <HexMark size={30} />
        <span>Omnex</span>
      </div>
      <div className="topnav-items">
        {allNav(props.devMode).map((n, i) => (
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
