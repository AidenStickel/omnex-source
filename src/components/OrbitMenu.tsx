// Orbit (layout design #5): a floating radial menu on the right side of the
// window. The MENU hub opens and closes the ring (Escape closes it too); the
// top bar carries the brand and the queue / sync / online status chips.

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { HexMark } from "./HexMark";
import { NotifyButtons } from "./NotifyButtons";
import { allNav, type NavProps } from "./Sidebar";
import { queueSummary, useShellStatus } from "../lib/shellStatus";

const OPEN_KEY = "omnex.orbit.open";

function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) !== "0";
  } catch {
    return true;
  }
}

function isEditable(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

export function OrbitMenu(props: NavProps) {
  const [open, setOpen] = useState(readOpen);
  const status = useShellStatus();
  const hub = useRef<HTMLButtonElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const items = allNav(props.devMode, props.advanced);

  useEffect(() => {
    try {
      localStorage.setItem(OPEN_KEY, open ? "1" : "0");
    } catch {
      /* storage unavailable: keep the in-memory state */
    }
  }, [open]);

  // Escape closes the ring (except while typing in a field or when a dialog handled it).
  useEffect(() => {
    if (!open) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || isEditable(e.target)) return;
      if (document.querySelector(".modal-backdrop, [role='dialog']")) return;
      const inside = ring.current?.contains(document.activeElement);
      setOpen(false);
      if (inside) hub.current?.focus();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);

  // Arrow keys walk around the ring.
  function onRingKey(e: KeyboardEvent<HTMLDivElement>) {
    const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!dir) return;
    const btns = Array.from(ring.current?.querySelectorAll<HTMLButtonElement>(".orbit-item") ?? []);
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    btns[(i + dir + btns.length) % btns.length]?.focus();
  }

  return (
    <>
      <header className="orbit-top">
        <div className="orbit-brand" title={`Omnex v${props.version}`}>
          <HexMark size={22} />
          <span>OMNEX</span>
        </div>
        <div className="orbit-chips">
          <button className="orbit-chip" onClick={() => props.onNavigate("automation")} title="Automation queue and usage limits">
            <span aria-hidden>⟳</span> {queueSummary(status)}
          </button>
          <button className="orbit-chip" onClick={() => props.onNavigate("settings")} title={status.sync.title}>
            <i className={"orbit-dot" + (status.sync.ok ? "" : " warn")} aria-hidden /> {status.sync.label}
          </button>
          <button
            className={"orbit-chip orbit-online" + (props.offline ? " off" : "")}
            role="switch"
            aria-checked={!props.offline}
            onClick={props.onToggleOffline}
            title={props.offline ? "Offline mode: cloud requests are blocked. Click to go online." : "Emergency offline switch: block all cloud requests"}
          >
            <span className="orbit-toggle" aria-hidden>
              <i />
            </span>
            <strong>{props.offline ? "Offline" : "Online"}</strong>
          </button>
          <NotifyButtons />
        </div>
      </header>

      <nav className={"orbit" + (open ? " open" : " closed")} aria-label="Main">
        <div className="orbit-stage">
          {open && <div className="orbit-ringbg" aria-hidden />}
          <button
            ref={hub}
            className="orbit-hub"
            aria-expanded={open}
            aria-controls="orbit-ring"
            aria-label={open ? "Close menu" : "Open menu"}
            title={open ? "Close menu (Esc)" : "Open menu"}
            onClick={() => setOpen((o) => !o)}
          >
            <HexMark size={28} />
            <span>MENU</span>
          </button>
          <div id="orbit-ring" ref={ring} className="orbit-ring" onKeyDown={onRingKey} hidden={!open}>
            {open &&
              items.map((n, k) => {
                const active = props.page === n.id;
                const style = { "--a": `${-90 + (360 / items.length) * k}deg` } as CSSProperties;
                return (
                  <button
                    key={n.id}
                    className={"orbit-item" + (active ? " active" : "")}
                    style={style}
                    aria-current={active ? "page" : undefined}
                    aria-label={n.label}
                    title={k < 9 ? `${n.label} (Ctrl+${k + 1})` : n.label}
                    onClick={() => props.onNavigate(n.id)}
                  >
                    <i aria-hidden>{n.icon}</i>
                    <span className="orbit-label">{n.label}</span>
                    {n.id === "whatsnew" && props.hasUnreadNews && <span className="dot" aria-label="new" />}
                  </button>
                );
              })}
          </div>
        </div>
      </nav>
    </>
  );
}
