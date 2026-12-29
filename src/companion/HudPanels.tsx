// Argus's HUD panels and popup cards (owner's answer 8; popup cards 2026-12-27): near-black panels with thin cyan
// lines beside the hologram, fading when their time is up (not while the mouse is on one). Since 2026-12-28 (owner:
// "3 panels on either side ... dragged around and exited") they split evenly into a left and a right column around
// the ring (hudLayout.ts), never over the answer bubble, at most 3 a side with a "+N more" chip; every panel has a ×,
// and dragging its title bar moves it (remembered per monitor; "tidy the panels" puts them back). Its own lazy chunk
// (CompanionWindow.tsx loads it only for Argus).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { HudStore, HUD_ACTION_EVENT, PANEL_W } from "../lib/argus/talk/hud";
import { layoutPanels, parsePins, pinKey, PINS_KEY, type Pins } from "../lib/argus/talk/hudLayout";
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

const readPins = (): Pins => {
  try {
    return parsePins(localStorage.getItem(PINS_KEY));
  } catch {
    return {};
  }
};

export function HudPanels(props: { rt: CompanionRuntime; w: number; h: number; stage: number; size: number }) {
  const t = props.rt.hd.talk;
  const [, tick] = useState(0);
  const els = useRef(new Map<string, HTMLElement>());
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [pins, setPins] = useState<Pins>(readPins);
  const [all, setAll] = useState(false);
  const drag = useRef<{ id: string; key: string; dx: number; dy: number } | null>(null);
  const n = t?.hud.list.length ?? 0;
  const pinsV = (t as { pinsV?: number } | null)?.pinsV ?? 0;
  useEffect(() => setPins(readPins()), [pinsV]);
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
  const monitor = `${Math.round(props.rt.area?.left ?? 0)},${Math.round(props.rt.area?.top ?? 0)}`;
  const list = t?.hud.list ?? [];
  const bubble = typeof document !== "undefined" ? document.querySelector(".cw-bubble")?.getBoundingClientRect() : undefined;
  const lay = layoutPanels(
    list.map((p) => ({ id: p.id, h: heights[p.id] ?? 96, pin: pins[pinKey(monitor, p.id)] })),
    { w: props.w, h: props.h, cx: props.w / 2, cy: props.h - props.stage / 2, r: props.size / 2, colW: PANEL_W, gap: 8, answer: bubble && bubble.width ? { x: bubble.left, y: bubble.top, w: bubble.width, h: bubble.height } : null },
    all,
  );
  useLayoutEffect(() => {
    const next: Record<string, number> = {};
    let changed = false;
    for (const [id, el] of els.current) {
      next[id] = el.offsetHeight || 96;
      if (Math.abs((heights[id] ?? 0) - next[id]) >= 2) changed = true;
    }
    if (changed) setHeights(next);
    t?.setWantH(lay.needH);
  });
  if (!t || !n) return null;
  const now = Date.now();
  const hide = (id: string) => t.hidePanel(id);
  const at = new Map(lay.placed.map((p) => [p.id, p]));
  const down = (id: string) => (e: React.PointerEvent) => {
    const p = at.get(id);
    if (!p || (e.target as HTMLElement).closest("button")) return;
    drag.current = { id, key: pinKey(monitor, id), dx: e.clientX - p.x, dy: e.clientY - p.y };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d) setPins((ps) => ({ ...ps, [d.key]: { x: Math.round(e.clientX - d.dx), y: Math.round(e.clientY - d.dy) } }));
  };
  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    setPins((ps) => {
      try {
        localStorage.setItem(PINS_KEY, JSON.stringify(ps));
      } catch {
        // the spot just isn't remembered
      }
      return ps;
    });
  };
  return (
    <div className="hud-layer" aria-live="polite">
      {list.map((p) => {
        const pos = at.get(p.id);
        if (!pos) return null;
        const kind = p.kind ?? "text";
        return (
          <section
            key={p.id}
            ref={(el) => void (el ? els.current.set(p.id, el) : els.current.delete(p.id))}
            className={`hud-panel hud-k-${kind} hud-${pos.side === "left" ? "l" : pos.side === "right" ? "r" : "pin"}${p.level && p.level !== "info" ? ` hud-lv-${p.level}` : ""}${p.held ? " hud-held" : ""} cw-solid`}
            style={{ left: pos.x, top: pos.y, width: pos.w, opacity: HudStore.alpha(p, now) }}
            onClick={kind === "text" ? (e) => !(e.target as HTMLElement).closest(".hud-head") && hide(p.id) : undefined}
            onMouseEnter={() => t.holdPanel(p.id, true)}
            onMouseLeave={() => t.holdPanel(p.id, false)}
            aria-label={p.title || "Argus"}
            data-kind={kind}
            data-side={pos.side}
          >
            <div className="hud-head" onPointerDown={down(p.id)} onPointerMove={move} onPointerUp={up} title="Drag to move">
              {p.title && <b className="hud-title">{p.title}</b>}
              <button type="button" className="hud-x" aria-label={`Dismiss ${p.title || "card"}`} onClick={(e) => (e.stopPropagation(), hide(p.id))}>
                ×
              </button>
            </div>
            <CardBody p={p} now={now} act={(a) => cardAction(p.id, a, hide)} />
          </section>
        );
      })}
      {(lay.more.length > 0 || all) && (
        <button type="button" className="hud-more" style={{ left: props.w / 2 - 40, top: Math.max(4, props.h - props.stage / 2 + props.size / 2 + 4) }} onClick={() => setAll(!all)} aria-label={all ? "Show fewer panels" : `${lay.more.length} more panels`}>
          {all ? "Fewer" : `+${lay.more.length} more`}
        </button>
      )}
    </div>
  );
}
