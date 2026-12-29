// Argus's full HUD window (owner's answer 9, 2026-12-27): one transparent, click-through window over every monitor
// (src-tauri/src/argus_talk/hud.rs). Near-black glass, thin cyan #2fe6ff lines, corner brackets, calm. It draws what
// the main window sends (hudRt.ts snapshot) and the latest popup cards (the same panel event as the companion), laid
// out by model.ts hudLayout: time and rings on the main monitor, system status to its left, tasks and the calendar to
// its right, cards and weather beyond. Clicks pass through except on its buttons (hit test from the cursor). Esc
// hides it (Rust). Its own lazy chunk (main.tsx, `?window=hud`). Screen test: tests/ui/jarvisHudScreen.test.mjs.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { CardBody } from "../../../companion/HudCards";
import { HudStore, HUD_EVENT, cleanPanel, type Panel } from "../../../lib/argus/talk/hud";
import type { Scr } from "../../../lib/argus/talk/monitors";
import { HUD_ASK_EVENT, HUD_DATA_EVENT, clockParts, emptySnapshot, hudLayout, motionOf, phaseLine, songTime, visiblePanels, whenLine, type HudPanel, type HudSnapshot, type Placed } from "../../../lib/argus/hud/model";
import { api } from "../../../lib/api";
import { addWidget, emptyLayout, encodeLayout, HUD_LAYOUT_EVENT, HUD_LAYOUT_KEY, movePiece, parseLayout, posKey, removePiece, type HudLayoutState, type Widget } from "../../../lib/argus/hud/edit";
import { EditBar, Piece, WIDGET_ACTION } from "./HudEdit";
import "../../../companion/hudPanels.css";
import "./hudWindow.css";

interface Screens { screens: [number, number, number, number][]; main: number }
const toScr = (r: [number, number, number, number]): Scr => ({ left: r[0], top: r[1], right: r[2], bottom: r[3] });

function Rings(props: { phase: string }) {
  const ticks = Array.from({ length: 60 }, (_, i) => i);
  return (
    <svg className={`ah-rings ah-ph-${props.phase}`} viewBox="-120 -120 240 240" role="img" aria-label="Argus">
      <circle r="112" className="ah-ring ah-r1" />
      <g className="ah-spin ah-spin-a">
        {ticks.map((i) => <line key={i} x1="0" y1={-104} x2="0" y2={i % 5 ? -99 : -94} transform={`rotate(${i * 6})`} className="ah-tick" />)}
      </g>
      <g className="ah-spin ah-spin-b">
        <circle r="84" className="ah-ring ah-r2" strokeDasharray="120 40 60 40" />
      </g>
      <circle r="62" className="ah-ring ah-r3" />
      <g className="ah-spin ah-spin-c">
        <circle r="48" className="ah-ring ah-r4" strokeDasharray="8 10" />
      </g>
      <circle r="22" className="ah-core" />
    </svg>
  );
}

const Brackets = () => (
  <>
    <i className="ah-br ah-tl" />
    <i className="ah-br ah-tr" />
    <i className="ah-br ah-bl" />
    <i className="ah-br ah-brr" />
  </>
);

function Box(props: { title: string; children: React.ReactNode; wide?: boolean; label?: string }) {
  return (
    <section className={`ah-box${props.wide ? " ah-wide" : ""}`} aria-label={props.label ?? props.title}>
      <Brackets />
      <h3 className="ah-title">{props.title}</h3>
      {props.children}
    </section>
  );
}

function PanelView(props: { panel: HudPanel; s: HudSnapshot; now: number; cards: HudStore; act: (a: string) => void }) {
  const { s, now } = props;
  switch (props.panel) {
    case "clock": {
      const c = clockParts(now);
      return (
        <div className="ah-clock" aria-label="Time and date">
          <div className="ah-time">{c.time}</div>
          <div className="ah-date">{c.date}</div>
        </div>
      );
    }
    case "rings":
      return (
        <div className="ah-core-wrap">
          <Rings phase={s.phase} />
          <div className="ah-phase" aria-label="What Argus is doing">{phaseLine(s.phase, s.tasks)}</div>
        </div>
      );
    case "song":
      return s.song ? (
        <Box title={s.song.spotify ? "Now playing · Spotify" : "Now playing"} wide>
          {s.song.art && <img className="ah-art" src={s.song.art} alt="" width={64} height={64} />}
          <div className="ah-big">{s.song.title}</div>
          {s.song.artist && <div className="ah-sub">{s.song.artist}</div>}
          <div className="ah-prog">
            <i className="ah-bar"><b style={{ width: `${s.song.len > 0 ? Math.min(100, (s.song.pos / s.song.len) * 100) : 0}%` }} /></i>
            <span className="ah-mono">{songTime(s.song.pos, s.song.len)}{s.song.playing ? "" : " · paused"}</span>
          </div>
          {s.song.spotify && (
            <div className="ah-sp" role="group" aria-label="Spotify controls">
              <button type="button" data-hit aria-label="Previous song" onClick={() => props.act("sp:previous")}>⏮</button>
              <button type="button" data-hit aria-label={s.song.playing ? "Pause" : "Play"} onClick={() => props.act(s.song?.playing ? "sp:pause" : "sp:resume")}>{s.song.playing ? "⏸" : "▶"}</button>
              <button type="button" data-hit aria-label="Next song" onClick={() => props.act("sp:next")}>⏭</button>
              <button type="button" data-hit aria-label={s.song.liked ? "Liked" : "Like"} aria-pressed={!!s.song.liked} onClick={() => props.act("sp:like")}>{s.song.liked ? "♥" : "♡"}</button>
            </div>
          )}
        </Box>
      ) : null;
    case "system":
      return (
        <Box title="System status">
          {s.meters.length ? (
            s.meters.map((m) => (
              <div key={m.label} className={`ah-meter${m.warn ? " ah-warn" : ""}`}>
                <span>{m.label}</span>
                <i className="ah-bar">{m.pct != null && <b style={{ width: `${Math.max(0, Math.min(100, m.pct))}%` }} />}</i>
                <em className="ah-mono">{m.value}</em>
              </div>
            ))
          ) : (
            <div className="ah-dim">No readings yet.</div>
          )}
          <div className="ah-meter">
            <span>Network</span>
            <em className="ah-mono ah-net">{s.network || "—"}</em>
          </div>
          {s.status && <div className={`ah-status${/nominal/i.test(s.status) ? "" : " ah-warn"}`}>{s.status}</div>}
        </Box>
      );
    case "tasks": {
      const doing = s.tasks.filter((t) => t.tag !== "waiting");
      const waiting = s.tasks.filter((t) => t.tag === "waiting");
      return (
        <Box title="Tasks">
          {doing.length ? doing.map((t, i) => <div key={i} className="ah-row">{t.text}</div>) : <div className="ah-dim">Nothing running. All quiet.</div>}
          {waiting.length > 0 && <div className="ah-tag">Waiting on you</div>}
          {waiting.map((t, i) => <div key={`w${i}`} className="ah-row ah-wait">{t.text}</div>)}
        </Box>
      );
    }
    case "calendar":
      return s.next ? (
        <Box title="Next on the calendar">
          <div className="ah-big">{s.next.title}</div>
          <div className="ah-sub">{whenLine(s.next, now)}{s.next.where ? ` · ${s.next.where}` : ""}</div>
        </Box>
      ) : null;
    case "weather":
      return s.weather ? (
        <Box title="Weather">
          <div className="ah-big">{s.weather}</div>
        </Box>
      ) : null;
    case "cards":
      return (
        <div className="ah-cards" aria-label="Latest cards">
          {props.cards.list.slice(0, 4).map((p) => (
            <section key={p.id} className={`hud-panel hud-k-${p.kind ?? "text"} ah-card`} aria-label={p.title || "Argus"} style={{ opacity: HudStore.alpha(p, now) }}>
              <div className="hud-head">{p.title && <b className="hud-title">{p.title}</b>}</div>
              <CardBody p={p} now={now} act={props.act} />
            </section>
          ))}
        </div>
      );
  }
}

/** The whole HUD: one layer per monitor. `initial` lets the screen test draw it without Tauri. */
const PANELS = new Set<string>(["clock", "rings", "song", "system", "tasks", "calendar", "cards", "weather"]);
const EDIT_EVENT = "omnex://argus-hud-edit";

export function HudWindow(props: { initial?: { screens: Screens; snap: HudSnapshot; cards?: Panel[]; now?: number; edit?: boolean; layout?: HudLayoutState } }) {
  const [edit, setEdit] = useState(props.initial?.edit ?? false);
  const [lay, setLay] = useState<HudLayoutState>(props.initial?.layout ?? emptyLayout());
  const [scr, setScr] = useState<Screens>(props.initial?.screens ?? { screens: [[0, 0, window.innerWidth, window.innerHeight]], main: 0 });
  const [snap, setSnap] = useState<HudSnapshot>(props.initial?.snap ?? emptySnapshot());
  const cards = useRef(new HudStore());
  const [, tick] = useState(0);
  const root = useRef<HTMLDivElement | null>(null);
  if (props.initial?.cards && !cards.current.list.length) for (const c of props.initial.cards) cards.current.show(c, props.initial.now ?? Date.now());

  useEffect(() => {
    if (props.initial) return;
    document.documentElement.classList.add("ah-doc");
    void invoke<Screens>("argus_hud_screens").then((r) => r?.screens?.length && setScr(r)).catch(() => {});
    const d = listen<HudSnapshot>(HUD_DATA_EVENT, (e) => e.payload && setSnap(e.payload));
    const c = listen<{ panel?: Panel; hide?: string }>(HUD_EVENT, (e) => {
      const p = e.payload ?? {};
      if (p.hide === "*") cards.current.list = [];
      else if (p.hide) cards.current.hide(p.hide);
      const clean = cleanPanel(p.panel);
      if (clean) cards.current.show(clean, Date.now());
      tick((x) => x + 1);
    });
    void emit(HUD_ASK_EVENT, {}).catch(() => {});
    const loadLay = () => void api.settingsAll().then((r) => setLay(parseLayout(r[HUD_LAYOUT_KEY]))).catch(() => {});
    loadLay();
    const ed = listen<{ on?: boolean }>(EDIT_EVENT, (e) => setEdit(!!e.payload?.on));
    const ly = listen(HUD_LAYOUT_EVENT, loadLay);
    // Every second: the clock and the cards' fades; ~8 times a second: clicks reach only the HUD's own buttons.
    const t1 = window.setInterval(() => (cards.current.prune(Date.now()), tick((x) => x + 1)), 1000);
    let through = true;
    const t2 = window.setInterval(() => {
      void invoke<{ cx: number; cy: number; wx: number; wy: number }>("companion_cursor").then((k) => {
        const el = k ? document.elementFromPoint(k.cx - k.wx, k.cy - k.wy) : null;
        const want = !(el && el.closest("button, [data-hit]"));
        if (want !== through) (through = want), void invoke("companion_passthrough", { ignore: want }).catch(() => {});
      }).catch(() => {});
    }, 125);
    return () => {
      void d.then((f) => f());
      void c.then((f) => f());
      void ed.then((f) => f());
      void ly.then((f) => f());
      window.clearInterval(t1);
      window.clearInterval(t2);
    };
  }, [props.initial]);

  const now = props.initial?.now ?? Date.now();
  const screens = scr.screens.map(toScr);
  const placed = hudLayout(screens, scr.main, visiblePanels(snap, cards.current.list.length)).filter((p) => !lay.removed.includes(p.panel));
  const save = (next: HudLayoutState) => {
    setLay(next);
    void api.settingsSet(HUD_LAYOUT_KEY, encodeLayout(next)).catch(() => {});
  };
  const reduce = typeof document !== "undefined" && document.documentElement.dataset.motion === "reduce";
  const motion = motionOf(snap.motion, reduce);
  const act = (a: string) => {
    if (a === "off" || a.startsWith("sp:") || a.startsWith("do:")) return void emit(HUD_ASK_EVENT, { action: a }).catch(() => {});
    if (a.startsWith("open:")) void invoke("app_show_main", { page: a.slice(5) }).catch(() => {});
  };
  const at = (i: number, col: Placed["col"]) => placed.filter((p) => p.screen === i && p.col === col && !lay.moved[posKey(i, p.panel)]);
  const size = (r: Scr) => ({ w: r.right - r.left, h: r.bottom - r.top });
  const widget = (w: Widget) => {
    if (PANELS.has(w.kind)) return <PanelView panel={w.kind as HudPanel} s={snap} now={now} cards={cards.current} act={act} />;
    if (w.kind === "cpu") return <PanelView panel="system" s={{ ...snap, meters: snap.meters.filter((m) => /cpu|processor/i.test(m.label)) }} now={now} cards={cards.current} act={act} />;
    const b = WIDGET_ACTION[w.kind]?.(w);
    return <Box title={b?.label ?? w.kind}>{b && <button type="button" className="ah-btn" data-hit onClick={() => act(b.action)}>{b.label}</button>}</Box>;
  };
  return (
    <div ref={root} className={`ah-root ah-m-${motion}`} data-voice-ui>
      {screens.map((r, i) => (
        <div key={i} className={`ah-screen${i === scr.main ? " ah-main" : ""}`} style={{ left: r.left, top: r.top, width: r.right - r.left, height: r.bottom - r.top }} aria-label={i === scr.main ? "Main monitor" : `Monitor ${i + 1}`}>
          <i className="ah-frame" />
          <Brackets />
          {motion === "full" && <i className="ah-scan" />}
          {i === scr.main && (
            <button type="button" className="ah-close" data-hit aria-label="Hide the HUD" title="Hide the HUD (Esc)" onClick={() => act("off")}>
              HUD ✕
            </button>
          )}
          {(["left", "center", "right"] as const).map((col) => {
            const list = at(i, col);
            return list.length ? (
              <div key={col} className={`ah-col ah-col-${col}${i === scr.main && col === "center" ? " ah-col-main" : ""}`}>
                {list.map((p) => (
                  <Piece key={p.panel} id={p.panel} label={p.panel} edit={edit} screen={size(r)} className={`ah-slot ah-s-${p.panel}`} onMove={(pos) => save(movePiece(lay, i, p.panel, pos))} onRemove={() => save(removePiece(lay, p.panel))}>
                    <PanelView panel={p.panel} s={snap} now={now} cards={cards.current} act={act} />
                  </Piece>
                ))}
              </div>
            ) : null;
          })}
          {placed.filter((p) => p.screen === i && lay.moved[posKey(i, p.panel)]).map((p) => (
            <Piece key={p.panel} id={p.panel} label={p.panel} edit={edit} screen={size(r)} pos={lay.moved[posKey(i, p.panel)]} className={`ah-slot ah-s-${p.panel}`} onMove={(pos) => save(movePiece(lay, i, p.panel, pos))} onRemove={() => save(removePiece(lay, p.panel))}>
              <PanelView panel={p.panel} s={snap} now={now} cards={cards.current} act={act} />
            </Piece>
          ))}
          {lay.added.filter((w) => w.screen === i || (i === scr.main && w.screen >= screens.length)).map((w, k) => (
            <Piece key={w.id} id={w.id} label={w.kind} edit={edit} screen={size(r)} pos={lay.moved[posKey(i, w.id)] ?? { x: 40 + 30 * k, y: 140 + 30 * k, w: 260 }} className="ah-widget" onMove={(pos) => save(movePiece(lay, i, w.id, pos))} onRemove={() => save(removePiece(lay, w.id))}>
              {widget(w)}
            </Piece>
          ))}
          {edit && i === scr.main && <EditBar onAdd={(kind, arg) => save(addWidget(lay, kind, i, arg).state)} onReset={() => save(emptyLayout())} onDone={() => (setEdit(false), void invoke("argus_hud_edit", { on: false }).catch(() => {}))} />}
        </div>
      ))}
    </div>
  );
}
