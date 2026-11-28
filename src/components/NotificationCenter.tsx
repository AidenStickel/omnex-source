// Notification center (4.7.0): top-right bell + profile avatar, the
// notifications panel, in-app toasts, and the "You're out of usage" popup.

import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, NAVIGATE } from "../lib/api";
import { KIND_ICON, NOTIFICATION_EVENT, notifications, splitCountdown, timeAgo, type OmnexNotification } from "../lib/notify";
import type { Page } from "./Sidebar";

const go = (p: Page) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: p }));

export function Countdown({ until, compact = false }: { until: number; compact?: boolean }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const c = splitCountdown(until, now);
  if (c.done) return <span className="cd-done">Available now</span>;
  const parts: [number, string][] = [
    [c.days, compact ? "d" : "days"],
    [c.hours, compact ? "h" : "hours"],
    [c.minutes, compact ? "m" : "min"],
    [c.seconds, compact ? "s" : "sec"],
  ];
  if (compact) return <span className="mono">{parts.filter(([v], i) => v > 0 || i >= 2).map(([v, u]) => `${v}${u}`).join(" ")}</span>;
  return (
    <div className="cd-grid" role="timer" aria-live="off">
      {parts.map(([v, u]) => (
        <div key={u} className="cd-cell">
          <strong>{String(v).padStart(2, "0")}</strong>
          <span>{u}</span>
        </div>
      ))}
    </div>
  );
}

function UsageOutPopup(props: { n: OmnexNotification; onClose: () => void }) {
  const provider = props.n.providerId ?? "";
  const key = `usage.notifyReset.${provider}`;
  const [notifyReset, setNotifyReset] = useState(true);
  useEffect(() => {
    api.settingsAll().then((s) => setNotifyReset(s[key] !== "0")).catch(() => {});
  }, [key]);
  return (
    <div className="modal-backdrop" role="presentation" onClick={props.onClose}>
      <div className="modal usage-out" role="alertdialog" aria-labelledby="uo-title" onClick={(e) => e.stopPropagation()}>
        <div className="usage-out-icon" aria-hidden>
          ⛔
        </div>
        <h2 id="uo-title">You're out of usage</h2>
        <p className="muted">{props.n.body}</p>
        {props.n.resetAt && (
          <>
            <p className="small muted">
              Usage comes back at <strong>{new Date(props.n.resetAt).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}</strong>
            </p>
            <Countdown until={props.n.resetAt} />
          </>
        )}
        <label className="row toggle" style={{ justifyContent: "center" }}>
          <input
            type="checkbox"
            checked={notifyReset}
            onChange={(e) => {
              setNotifyReset(e.target.checked);
              void api.settingsSet(key, e.target.checked ? "1" : "0");
            }}
          />
          Notify me when my usage resets
        </label>
        <div className="row" style={{ justifyContent: "center" }}>
          <button
            className="btn btn-primary"
            onClick={() => {
              go("automation");
              props.onClose();
            }}
          >
            Continue to queue
          </button>
          <button className="btn" onClick={props.onClose}>
            I'll wait
          </button>
        </div>
        <button
          className="link-btn small"
          onClick={() => {
            go("usage");
            props.onClose();
          }}
        >
          Open the live countdown
        </button>
      </div>
    </div>
  );
}

export function NotificationCenter(props: { avatar?: string | null; name?: string | null }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<OmnexNotification[]>([]);
  const [toasts, setToasts] = useState<OmnexNotification[]>([]);
  const [popup, setPopup] = useState<OmnexNotification | null>(null);
  const load = useCallback(() => notifications.list(100).then(setList).catch(() => {}), []);

  useEffect(() => {
    void load();
    const un = listen<OmnexNotification>(NOTIFICATION_EVENT, (e) => {
      const n = e.payload;
      setList((l) => [n, ...l].slice(0, 100));
      if (n.kind === "usage_out") setPopup(n);
      else {
        setToasts((t) => [...t, n].slice(-4));
        window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== n.id)), 7000);
      }
    });
    return () => {
      void un.then((f) => f());
    };
  }, [load]);

  const unread = list.filter((n) => !n.read).length;
  const openItem = (n: OmnexNotification) => {
    void notifications.markRead(n.id).then(load);
    if (n.kind === "update") go("settings");
    else if (n.kind.startsWith("usage")) go("usage");
    else if (n.kind === "task") go("automation");
    setOpen(false);
  };

  return (
    <>
      <div className="topright" role="toolbar" aria-label="Notifications and profile">
        <button
          className={"icon-btn" + (open ? " active" : "")}
          aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          🔔{unread > 0 && <span className="badge-count">{unread > 99 ? "99+" : unread}</span>}
        </button>
        <button className="avatar-btn" aria-label="Your profile" title={props.name ?? "Profile"} onClick={() => go("profile")}>
          {props.avatar ? <img src={props.avatar} alt="" /> : <span>{(props.name ?? "?").trim().charAt(0).toUpperCase() || "?"}</span>}
        </button>
      </div>
      {open && (
        <div className="notif-panel" role="dialog" aria-label="Notifications">
          <div className="row">
            <strong className="grow">Notifications</strong>
            <button className="link-btn small" onClick={() => void notifications.markRead(null).then(load)} disabled={!unread}>
              Mark all read
            </button>
            <button className="link-btn small danger-text" onClick={() => void notifications.clear().then(load)} disabled={!list.length}>
              Clear
            </button>
          </div>
          {list.length === 0 && <p className="muted small">No notifications yet. Updates, usage limits and finished tasks show up here.</p>}
          <ul className="notif-list">
            {list.map((n) => (
              <li key={n.id} className={n.read ? "" : "unread"}>
                <button className="notif-item" onClick={() => openItem(n)}>
                  <span className={`notif-icon k-${n.kind}`} aria-hidden>
                    {KIND_ICON[n.kind] ?? "•"}
                  </span>
                  <span className="grow">
                    <strong>{n.title}</strong>
                    <span className="small muted">{n.body}</span>
                    {n.resetAt && n.resetAt > Date.now() && (
                      <span className="small">
                        Resets in <Countdown until={n.resetAt} compact />
                      </span>
                    )}
                  </span>
                  <span className="small muted nowrap">{timeAgo(n.createdAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((n) => (
          <div key={n.id} className={`toast k-${n.kind}`} role="status" onClick={() => openItem(n)}>
            <span aria-hidden>{KIND_ICON[n.kind]}</span>
            <span className="grow">
              <strong>{n.title}</strong>
              <span className="small">{n.body}</span>
            </span>
          </div>
        ))}
      </div>
      {popup && <UsageOutPopup n={popup} onClose={() => setPopup(null)} />}
    </>
  );
}
