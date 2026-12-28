// Argus's HUD panels and popup cards (owner's answer 8; popup cards 2026-12-27): near-black panels with thin cyan
// lines beside the hologram, on the side with room, fading when their time is up (not while the mouse is on one).
// Plain text panels close on a click; cards have buttons (Stop, Open, Details), clickable rows and a × to dismiss.
// Stop goes back to the main window (HUD_ACTION_EVENT); Open brings Omnex forward on that page. Its own lazy chunk
// (CompanionWindow.tsx loads it only for Argus).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { HudStore, HUD_ACTION_EVENT } from "../lib/argus/talk/hud";
import type { CompanionRuntime } from "./runtime";
import { CardBody } from "./HudCards";
import "./hudPanels.css";

/** A card button or row was clicked. */
export function cardAction(id: string, action: string, hide: (id: string) => void) {
  if (action === "dismiss") return hide(id);
  if (action.startsWith("open:")) return void invoke("app_show_main", { page: action.slice(5) }).catch(() => {});
  void emit(HUD_ACTION_EVENT, { id, action }).catch(() => {});
  if (action === "stop" || action.startsWith("act:")) hide(id);
}

export function HudPanels(props: { rt: CompanionRuntime; w: number; h: number; stage: number; size: number }) {
  const t = props.rt.hd.talk;
  const [, tick] = useState(0);
  const col = useRef<HTMLDivElement | null>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const [colH, setColH] = useState(0);
  const n = t?.hud.list.length ?? 0;
  useEffect(() => {
    if (!n) return;
    const id = window.setInterval(() => {
      // The mouse on a card (from the cursor the window already polls) keeps it from fading.
      const c = props.rt.cursor;
      if (c && t) for (const p of t.hud.list) {
        const r = els.current.get(p.id)?.getBoundingClientRect();
        if (r) t.holdPanel(p.id, c.cx - c.wx >= r.left && c.cx - c.wx <= r.right && c.cy - c.wy >= r.top && c.cy - c.wy <= r.bottom);
      }
      tick((x) => x + 1);
    }, 120);
    return () => window.clearInterval(id);
  }, [n, t, props.rt]);
  useLayoutEffect(() => {
    const h = col.current?.offsetHeight ?? 0;
    if (Math.abs(h - colH) >= 2) setColH(h);
    t?.setWantH(h);
  });
  if (!t || !n) return null;
  const now = Date.now();
  const right = t.side() === "right";
  const cx = props.w / 2;
  const gap = props.size / 2 + 6;
  const style = right ? { left: cx + gap } : { right: props.w - cx + gap };
  // Centered on the ring when it fits, else kept inside the window.
  const ring = props.h - props.stage / 2;
  const top = Math.max(6, Math.min(props.h - colH - 6, ring - colH / 2));
  const hide = (id: string) => t.hidePanel(id);
  return (
    <div ref={col} className={`hud-col ${right ? "hud-r" : "hud-l"}`} style={{ ...style, top }} aria-live="polite">
      {t.hud.list.map((p) => {
        const kind = p.kind ?? "text";
        const plain = kind === "text";
        return (
          <section
            key={p.id}
            ref={(el) => void (el ? els.current.set(p.id, el) : els.current.delete(p.id))}
            className={`hud-panel hud-k-${kind}${p.level && p.level !== "info" ? ` hud-lv-${p.level}` : ""}${p.held ? " hud-held" : ""} cw-solid`}
            style={{ opacity: HudStore.alpha(p, now) }}
            onClick={plain ? () => hide(p.id) : undefined}
            onMouseEnter={() => t.holdPanel(p.id, true)}
            onMouseLeave={() => t.holdPanel(p.id, false)}
            title={plain ? "Click to close" : undefined}
            aria-label={p.title || "Argus"}
            data-kind={kind}
          >
            <div className="hud-head">
              {p.title && <b className="hud-title">{p.title}</b>}
              {!plain && (
                <button type="button" className="hud-x" aria-label={`Dismiss ${p.title || "card"}`} onClick={(e) => (e.stopPropagation(), hide(p.id))}>
                  ×
                </button>
              )}
            </div>
            <CardBody p={p} now={now} act={(a) => cardAction(p.id, a, hide)} />
          </section>
        );
      })}
    </div>
  );
}
