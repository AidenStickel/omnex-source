// Notification center (4.7.0): top-right bell + profile avatar, the
// notifications panel, in-app toasts, and the "You're out of usage" popup.

import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { api, NAVIGATE } from "../lib/api";
import { KIND_ICON, NOTIFICATION_EVENT, NOTIFICATIONS_CHANGED_EVENT, notifications, splitCountdown, timeAgo, type OmnexNotification } from "../lib/notify";
import type { Page } from "./Sidebar";
import { openServer } from "../lib/server";
import { setNc, useNc } from "../lib/ncStore";
import { switchAiAccount } from "../lib/accountSwitch";
import { LOCAL_TOAST } from "../lib/shellEvents";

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

interface Alternative {
  id: string;
  label: string;
  outUntil: number | null;
}

function UsageOutPopup(props: { n: OmnexNotification; onClose: () => void }) {
  const provider = props.n.providerId ?? "";
  const key = `usage.notifyReset.${provider}`;
  const [notifyReset, setNotifyReset] = useState(true);
  // 5.6: your other accounts for this AI, so you can switch and keep working.
  const [alts, setAlts] = useState<Alternative[]>([]);
  const [switchMsg, setSwitchMsg] = useState<string | null>(null);
  useEffect(() => {
    api.settingsAll().then((s) => setNotifyReset(s[key] !== "0")).catch(() => {});
    if (provider) invoke<Alternative[]>("connection_alternatives", { provider }).then(setAlts).catch(() => setAlts([]));
  }, [key, provider]);
  const usable = alts.filter((a) => !a.outUntil);
  const switchTo = (a: Alternative) =>
    void switchAiAccount(provider, a.id, a.label)
      .then(() => {
        void notifications.add("info", "Switched account", `Now using ${a.label}. Your next messages and queued tasks use this account.`).catch(() => {});
        props.onClose();
      })
      .catch((e) => setSwitchMsg(String(e)));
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
        {usable.length > 0 && (
          <div className="usage-out-switch">
            <p>
              <strong>Switch to your other account to keep working?</strong>
            </p>
            <div className="row" style={{ justifyContent: "center", flexWrap: "wrap" }}>
              {usable.map((a) => (
                <button key={a.id} className="btn btn-primary" onClick={() => switchTo(a)}>
                  Switch to {a.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {usable.length === 0 && alts.length > 0 && (
          <p className="small muted">
            Your other {alts.length === 1 ? "account is" : "accounts are"} out of usage too (back{" "}
            {alts.map((a) => `${a.label} ${a.outUntil ? new Date(a.outUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""}`).join(", ")}).
          </p>
        )}
        {alts.length === 0 && (
          <p className="small muted">
            Tip: add another account for this AI in AI & Setup → Connections, and Omnex offers to switch when one runs out.
          </p>
        )}
        {switchMsg && <div className="alert alert-error">{switchMsg}</div>}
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
  const nc = useNc();
  const open = nc.open;
  const setOpen = (v: boolean) => setNc({ open: v });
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
    // 5.12: short in-app messages (for example Refresh results) use the same toasts but are not stored.
    const local = (e: Event) => {
      const d = (e as CustomEvent<{ title: string; body?: string }>).detail;
      const n: OmnexNotification = { id: "local:" + Date.now() + Math.random(), kind: "info", title: d.title, body: d.body ?? "", providerId: null, resetAt: null, createdAt: Date.now(), read: true };
      setToasts((t) => [...t, n].slice(-4));
      window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== n.id)), 7000);
    };
    window.addEventListener(LOCAL_TOAST, local);
    // 5.12 (USE-28): the Inbox page's Mark all read / Clear update the bell too.
    const unChanged = listen(NOTIFICATIONS_CHANGED_EVENT, () => void load());
    return () => {
      void un.then((f) => f());
      void unChanged.then((f) => f());
      window.removeEventListener(LOCAL_TOAST, local);
    };
  }, [load]);

  const unread = list.filter((n) => !n.read).length;
  useEffect(() => {
    setNc({ unread, avatar: props.avatar ?? null, name: props.name ?? null });
  }, [unread, props.avatar, props.name]);
  // Panel opens next to the bell, wherever the layout placed it.
  const a = nc.anchor;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const panelStyle: React.CSSProperties = !a
    ? { top: 56, right: 16 }
    : a.left < vw / 2
      ? {
          // Beside the side navigation, bottom-aligned with the bell.
          left: Math.min(Math.max(a.right, document.querySelector(".sidebar, .command-panel")?.getBoundingClientRect().right ?? a.right) + 8, vw - 396),
          bottom: Math.max(8, vh - a.bottom),
        }
      : { right: Math.max(8, vw - a.right), top: Math.min(a.bottom + 8, vh - 300) };
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setNc({ open: false });
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  const openItem = (n: OmnexNotification) => {
    if (n.id.startsWith("local:")) {
      setToasts((t) => t.filter((x) => x.id !== n.id));
      return;
    }
    void notifications.markRead(n.id).then(load);
    if (n.kind === "update") go("settings");
    else if (n.kind.startsWith("usage")) go("usage");
    else if (n.kind === "task") go("automation");
    else if (n.kind.startsWith("chrome")) go("browser");
    else if (n.kind === "server") openServer("tracking");
    setOpen(false);
  };

  return (
    <>
      {open && <div className="notif-scrim" onClick={() => setOpen(false)} aria-hidden />}
      {open && (
        <div className="notif-panel" role="dialog" aria-label="Notifications" style={panelStyle}>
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
          // 5.12: toasts are reachable by keyboard (Enter or Space opens them).
          <div
            key={n.id}
            className={`toast k-${n.kind}`}
            role="button"
            tabIndex={0}
            onClick={() => openItem(n)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openItem(n);
              }
            }}
          >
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
