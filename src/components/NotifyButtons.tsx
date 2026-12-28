// Bell + profile avatar, rendered inside each layout's navigation so they
// never float over page content (4.7.1).

import { invoke } from "@tauri-apps/api/core";
import { NAVIGATE } from "../lib/api";
import { setNc, useNc } from "../lib/ncStore";

export function NotifyButtons(props: { vertical?: boolean; className?: string }) {
  const nc = useNc();
  return (
    <div className={"nc-buttons" + (props.vertical ? " vertical" : "") + (props.className ? " " + props.className : "")} role="group" aria-label="Notifications, profile and exit">
      <button
        className={"nc-btn" + (nc.open ? " active" : "")}
        aria-label={`Notifications${nc.unread ? `, ${nc.unread} unread` : ""}`}
        aria-expanded={nc.open}
        title="Notifications"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setNc({ open: !nc.open, anchor: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } });
        }}
      >
        <span aria-hidden>🔔</span>
        {nc.unread > 0 && <span className="badge-count">{nc.unread > 99 ? "99+" : nc.unread}</span>}
      </button>
      <button
        className="avatar-btn"
        aria-label="Your profile"
        title={nc.name ?? "Profile"}
        onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "profile" }))}
      >
        {nc.avatar ? <img src={nc.avatar} alt="" /> : <span>{(nc.name ?? "?").trim().charAt(0).toUpperCase() || "?"}</span>}
      </button>
      <button className="nc-btn quit-btn" aria-label="Exit Omnex" title="Exit Omnex" onClick={() => void invoke("ready_close").catch(() => {})}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
          <path d="M12 3v8" />
          <path d="M6.3 7.2a8 8 0 1 0 11.4 0" />
        </svg>
      </button>
    </div>
  );
}
