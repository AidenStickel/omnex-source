import logo from "../assets/omnex-logo.png";

export type Page =
  | "overview"
  | "chat"
  | "projects"
  | "automation"
  | "models"
  | "connections"
  | "analytics"
  | "settings"
  | "whatsnew"
  | "developer";

export const NAV: { id: Page; label: string; icon: string }[] = [
  { id: "overview", label: "Overview", icon: "◈" },
  { id: "chat", label: "AI Chat", icon: "✦" },
  { id: "projects", label: "Projects", icon: "▤" },
  { id: "automation", label: "Automation", icon: "⟳" },
  { id: "models", label: "Local Models", icon: "▣" },
  { id: "connections", label: "Connections", icon: "⌁" },
  { id: "analytics", label: "Analytics", icon: "▥" },
  { id: "settings", label: "Settings", icon: "⚙" },
];

export function Sidebar(props: {
  page: Page;
  onNavigate: (p: Page) => void;
  devMode: boolean;
  hasUnreadNews: boolean;
  version: string;
  offline: boolean;
  onToggleOffline: () => void;
}) {
  const extra: { id: Page; label: string; icon: string }[] = [{ id: "whatsnew", label: "What's New", icon: "★" }];
  if (props.devMode) extra.push({ id: "developer", label: "Developer", icon: "⌘" });

  const item = (n: { id: Page; label: string; icon: string }, idx?: number) => (
    <button
      key={n.id}
      className={"nav-item" + (props.page === n.id ? " active" : "")}
      aria-current={props.page === n.id ? "page" : undefined}
      onClick={() => props.onNavigate(n.id)}
      title={idx !== undefined ? `${n.label} (Ctrl+${idx + 1})` : n.label}
    >
      <span className="nav-icon" aria-hidden>
        {n.icon}
      </span>
      <span>{n.label}</span>
      {n.id === "whatsnew" && props.hasUnreadNews && <span className="dot" aria-label="new" />}
    </button>
  );

  return (
    <nav className="sidebar" aria-label="Main">
      <div className="brand">
        <img src={logo} alt="" className="brand-logo" />
        <div>
          <div className="brand-name">OMNEX</div>
          <div className="brand-sub">v{props.version}</div>
        </div>
      </div>
      <div className="nav-group">{NAV.map((n, i) => item(n, i))}</div>
      <div className="nav-group nav-bottom">
        <button
          className={"offline-toggle" + (props.offline ? " on" : "")}
          onClick={props.onToggleOffline}
          aria-pressed={props.offline}
          title={props.offline ? "Offline mode: cloud requests are blocked. Click to go online." : "Emergency offline switch: block all cloud requests"}
        >
          <span aria-hidden>{props.offline ? "⛔" : "●"}</span>
          {props.offline ? "Offline mode" : "Online"}
        </button>
        {extra.map((n) => item(n))}
      </div>
    </nav>
  );
}
