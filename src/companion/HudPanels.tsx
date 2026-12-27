// Argus's HUD panels (owner's answer 8): cyan glass panels beside the hologram, on the side with room, fading when
// their time is up. Dark glass under every line keeps them readable on any wallpaper, like the rings' navy edge.
// A click on a panel closes it. Its own lazy chunk (CompanionWindow.tsx loads it only for Argus).
import { useEffect, useState } from "react";
import { HudStore } from "../lib/argus/talk/hud";
import type { CompanionRuntime } from "./runtime";
import "./hudPanels.css";

export function HudPanels(props: { rt: CompanionRuntime; w: number; h: number; stage: number; size: number }) {
  const t = props.rt.hd.talk;
  const [, tick] = useState(0);
  const n = t?.hud.list.length ?? 0;
  useEffect(() => {
    if (!n) return;
    const id = window.setInterval(() => tick((x) => x + 1), 120);
    return () => window.clearInterval(id);
  }, [n]);
  if (!t || !n) return null;
  const now = Date.now();
  const right = t.side() === "right";
  const cx = props.w / 2;
  const gap = props.size / 2 + 6;
  const style = right ? { left: cx + gap } : { right: props.w - cx + gap };
  return (
    <div className={`hud-col ${right ? "hud-r" : "hud-l"}`} style={{ ...style, top: props.h - props.stage / 2 }} aria-live="polite">
      {t.hud.list.map((p) => (
        <section key={p.id} className="hud-panel cw-solid" style={{ opacity: HudStore.alpha(p, now) }} onClick={() => t.hidePanel(p.id)} title="Click to close" aria-label={p.title || "Argus"}>
          {p.title && <b className="hud-title">{p.title}</b>}
          {p.lines.map((l, i) => <div key={i} className="hud-line">{l}</div>)}
        </section>
      ))}
    </div>
  );
}
