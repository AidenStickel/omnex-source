// index.html?window=companion-lab: every character in every state, animated, for checking the art.
import { useEffect, useRef, useState } from "react";
import { CHARACTER_IDS } from "../lib/companion/characters";
import { CompanionEngine } from "../lib/companion/engine";
import { draw } from "../lib/companion/render";
import { ALL_STATES } from "../lib/companion/state";
import { mockIPC } from "@tauri-apps/api/mocks";
import { CompanionPage } from "../pages/CompanionPage";

/** ?window=companion-lab&page=1 shows the Companion page on its own (no Omnex shell), for checking its layout. */
const PAGE = new URLSearchParams(window.location.search).get("page") === "1";
// In a plain browser (no Omnex around it) the page talks to a stand-in that answers nothing.
if (PAGE && !("__TAURI_INTERNALS__" in window && (window as unknown as { __TAURI_INTERNALS__?: { invoke?: unknown } }).__TAURI_INTERNALS__?.invoke)) mockIPC(() => null, { shouldMockEvents: true });

export function CompanionLab() {
  return PAGE ? <div style={{ background: "var(--bg)", minHeight: "100vh" }}><CompanionPage /></div> : <Lab />;
}

function Lab() {
  const [fps, setFps] = useState<12 | 24>(24);
  const [scale, setScale] = useState(3);
  const refs = useRef(new Map<string, HTMLCanvasElement>());
  useEffect(() => {
    const engines = CHARACTER_IDS.flatMap((id) => ALL_STATES.map((st) => ({ key: `${id}:${st}`, e: new CompanionEngine(id, fps), st })));
    let raf = 0;
    const t0 = performance.now();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      for (const { key, e, st } of engines) {
        // Loop each state: restart one-shots every 3 s.
        if (e.sm.cur !== st || now - e.sm.since > 3000) {
          e.sm.base = st === "sleeping" ? "sleeping" : "idle";
          e.sm.cur = st;
          e.sm.since = now;
        }
        e.inputs.level = st === "talking" || st === "listening" ? 0.3 + 0.5 * Math.abs(Math.sin((now - t0) / 140)) : 0;
        e.inputs.vx = st === "drag" ? Math.sin((now - t0) / 400) * 600 : st === "moving" ? 80 : 0;
        const c = refs.current.get(key);
        if (e.frame(now) && c) draw(c, e.buf, scale);
      }
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [fps, scale]);
  return (
    <div style={{ padding: 16, background: "#1b1d22", color: "#ddd", minHeight: "100vh", fontFamily: "system-ui" }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12 }}>
        <b>Companion lab</b>
        <button onClick={() => setFps(fps === 12 ? 24 : 12)}>{fps} fps</button>
        <button onClick={() => setScale(scale === 3 ? 2 : 3)}>scale {scale}</button>
      </div>
      {CHARACTER_IDS.map((id) => (
        <div key={id} style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 16 }}>
          {ALL_STATES.map((st) => (
            <figure key={st} style={{ margin: 0, textAlign: "center", fontSize: 10 }}>
              <canvas ref={(c) => void (c ? refs.current.set(`${id}:${st}`, c) : refs.current.delete(`${id}:${st}`))} style={{ imageRendering: "pixelated", background: "#23262d", borderRadius: 4 }} />
              <figcaption>{id} · {st}</figcaption>
            </figure>
          ))}
        </div>
      ))}
    </div>
  );
}
