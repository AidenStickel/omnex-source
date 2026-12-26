// Companion chat: the character's live mini sprite beside the thread (the same engine and drawing as the live
// preview), holding the animation for what it is doing: idle, thinking, answering, working, waiting, listening.
import { useEffect, useRef } from "react";
import { CompanionEngine } from "../../../lib/companion/engine";
import { draw } from "../../../lib/companion/render";
import type { CharacterId, StateId } from "../../../lib/companion/types";

export function MiniSprite(props: { character: CharacterId; state: string; size?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const want = useRef(props.state);
  want.current = props.state;
  useEffect(() => {
    let e: CompanionEngine;
    try {
      e = new CompanionEngine(props.character, 12);
    } catch {
      return;
    }
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const st = want.current as StateId;
      e.inputs.level = st === "talking" ? 0.3 + 0.5 * Math.abs(Math.sin(now / 150)) : 0;
      const len = e.sm.dur(st) || 3000;
      if (st === "idle") {
        if (e.sm.cur !== "idle" && now - e.sm.since > len) e.sm.setBase("idle", now);
      } else if (e.sm.cur !== st || now - e.sm.since > len + 400) {
        e.sm.base = "idle";
        e.sm.cur = st;
        e.sm.since = now;
      }
      if (e.frame(now) && canvas.current) draw(canvas.current, e.buf, 2);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [props.character]);
  const px = props.size ?? 96;
  return <canvas ref={canvas} className="cc-sprite" style={{ width: px, height: px }} aria-label="The companion" />;
}
