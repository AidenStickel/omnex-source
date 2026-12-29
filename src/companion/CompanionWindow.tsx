// The desktop companion window (index.html?window=companion, its own lazy chunk): the character on a
// transparent canvas, its speech bubble and the little type box. The work happens in runtime.ts.
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { emit } from "@tauri-apps/api/event";
import { CMD_EVENT } from "../lib/companion/events";
import { CompanionRuntime, type View } from "./runtime";
import type { ExtrasView } from "./extras";
import { StatusCard } from "./StatusCard";
import { PlayLayer } from "./PlayLayer";
import { CameraDot } from "./CameraDot";
import { ScreenEye } from "./ScreenEye";
import { MicDock } from "./MicButton";
import { LyricsBox, lyricsH, lyricsShown } from "./LyricsBox";
import { GameCard } from "./GameCard";
import { tune } from "../lib/companion/tune";
import { charName } from "../lib/companion/characters";
import { HOLO_NEON } from "../lib/companion/holo/id";
import "./companionWindow.css";

/** Argus Talk: HUD panels beside the hologram (their own chunk, only for Argus). */
const HudPanels = lazy(() => import("./HudPanels").then((m) => ({ default: m.HudPanels })));

/** Part 1d: the companion chat in Omnex (the Companion page's Chat tab). */
const openChat = () => void emit(CMD_EVENT, { op: "chat" }).catch(() => {});

/** The character's neon color for its speech bubble (CRT Bot amber, Argus cyan). */
const NEON: Record<string, string> = { crt: "#ffa53c", hologram: HOLO_NEON };

export function CompanionWindow() {
  const rt = useRef<CompanionRuntime | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLFormElement>(null);
  const ballEl = useRef<HTMLDivElement>(null);
  const cardEl = useRef<HTMLDivElement | null>(null);
  const [xv, setXv] = useState<ExtrasView>({ sign: null, ball: null, flash: false, mode: "", card: null, pinned: false });
  const [view, setView] = useState<View>({ bubble: null, typing: false, why: "", poof: false });
  const [text, setText] = useState("");
  const [dims, setDims] = useState({ stage: 192, w: 300, h: 362, top: 72, size: 192 });
  const [, setTick] = useState(0);

  useEffect(() => {
    document.documentElement.classList.add("companion-doc");
    const r = new CompanionRuntime();
    rt.current = r;
    r.canvas = canvas.current;
    r.onView = (v) => {
      setView(v);
      setXv(r.extras.view);
      setDims(r.dims());
      setTick((t) => t + 1);
    };
    r.solidRects = () => [bubble.current, box.current, ballEl.current, cardEl.current].filter((e): e is HTMLDivElement | HTMLFormElement => !!e).map((e) => e.getBoundingClientRect())
        .concat(Array.from(document.querySelectorAll(".cw-solid")).map((e) => e.getBoundingClientRect()));
    void r.start().then(() => setDims(r.dims()));
    // Part 1d: a file dropped on it (it asks what to do), the right-click radial menu.
    let unDrop: (() => void) | null = null;
    void getCurrentWebview().onDragDropEvent((e) => r.toys.dragDrop(e.payload as { type: string; paths?: string[] })).then((f) => (unDrop = f)).catch(() => {});
    const menu = (e: MouseEvent) => e.preventDefault();
    window.addEventListener("contextmenu", menu);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") (r.openTyping(false), r.toys.closeRadial());
      else if ((e.key === "/" || e.key === "Enter") && !r.view.typing) r.openTyping(true);
    };
    window.addEventListener("keydown", key);
    const resize = window.setInterval(() => setDims(r.dims()), 1000);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("contextmenu", menu);
      unDrop?.();
      window.clearInterval(resize);
      r.stop();
    };
  }, []);

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    rt.current?.sendTyped(text.trim());
    setText("");
  };
  const b = view.bubble;
  const long = (b?.reply.length ?? 0) > tune("bubble.longChars");
  // Owner's pick (2026-12-26): the Neon bubble, glowing in each character's own color.
  const who = rt.current?.s.character ?? "crt";
  const holo = !!rt.current?.isHolo();
  const neon = NEON[who] ?? "#b9a7ff";
  const spriteTop = dims.top;
  // HUD panels beside Argus: the bubble stays over the ring, between the two columns (owner, 2026-12-28).
  const hudRoom = rt.current?.hd.talk?.room() ?? 0;
  // The lyrics box sits above his antennas and the music notes that float over his head (owner, 2026-12-26:
  // "companion still covers a lot of the text").
  const LYRICS_CLEAR = tune("bubble.lyricsClear");
  // Lyrics and captions: voice first hides them while the bubble shows; captions first stacks the bubble on top.
  const ly = rt.current?.lyrics.view;
  const lyOn = lyricsShown(ly) && (!b || rt.current?.s.lyricsShare === "captions");
  // Argus has no antennas or notes over its head: the lyrics box sits just above the ring.
  const lyricsBottom = holo ? dims.stage - dims.top + tune("bubble.lyricsGapPx") : dims.stage * (LYRICS_CLEAR / 48) + tune("bubble.lyricsGapPx");
  const above = lyOn && b ? lyricsH(rt.current?.s.lyricsSize) + (holo ? tune("bubble.lyricsGapPx") : dims.stage * ((LYRICS_CLEAR - 30) / 48)) : 0;
  return (
    <div className={`cw-root cw-mode-${xv.mode || "none"}${rt.current?.toys.view.dropHover ? " cw-drophover" : ""}`} style={{ width: dims.w, height: dims.h, ["--neon" as string]: neon }}>
      {view.typing && (
        <form ref={box} className="cw-type" onSubmit={send}>
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={tune("bubble.placeholder")} aria-label="Type to the companion" onBlur={() => !text && rt.current?.openTyping(false)} />
          <button type="button" className="cw-full" onMouseDown={(e) => e.preventDefault()} onClick={openChat} title="Open the full chat in Omnex" aria-label="Open the full chat">↗</button>
        </form>
      )}
      {b && (
        <div ref={bubble} className="cw-bubble" style={{ ...(holo && hudRoom ? { left: hudRoom + 10, right: hudRoom + 10 } : {}), bottom: dims.stage - spriteTop + tune("bubble.gapPx") + above, maxHeight: above ? tune("bubble.stackMaxPx") - above : undefined }} role="status" aria-live="polite">
          {b.said && <div className="cw-said">“{b.said}”</div>}
          {(b.reply || b.thinking) && <b className="cw-who">{charName(who)}</b>}
          {b.thinking && !b.reply && (
            <div className="cw-think" aria-label="Thinking">
              <i />
              <i />
              <i />
            </div>
          )}
          {b.reply && <div className="cw-reply">{long ? `${b.reply.slice(0, tune("bubble.cutChars")).trimEnd()}…` : b.reply}</div>}
          {long && (
            <button className="cw-open" onClick={openChat}>
              Open in Omnex
            </button>
          )}
        </div>
      )}
      {lyOn && ly && <LyricsBox v={ly} bottom={lyricsBottom} size={rt.current?.s.lyricsSize} />}
      {view.why && <div className="cw-why">{view.why}</div>}
      {xv.sign && (
        <div className="cw-sign" style={{ bottom: holo ? dims.stage - dims.top + 6 : dims.stage * tune("win.signLift") }} role="timer" aria-label={`${xv.sign.label} ${xv.sign.text}`}>
          <small>{xv.sign.label}</small>
          <b>{xv.sign.text}</b>
          {typeof xv.sign.pct === "number" && (
            <span className="cw-bar" aria-hidden>
              <i style={{ width: `${xv.sign.pct}%` }} />
            </span>
          )}
        </div>
      )}
      {xv.card && (
        <StatusCard
          card={xv.card}
          pinned={xv.pinned}
          innerRef={(el) => {
            cardEl.current = el;
          }}
          onAction={(a) => rt.current?.extras.cardAction(a)}
          onPin={() => rt.current?.extras.pinCard()}
          onClose={() => rt.current?.extras.hideCard()}
        />
      )}
      {!xv.card && rt.current?.cam.card && (
        <GameCard
          card={rt.current.cam.card}
          innerRef={(el) => {
            cardEl.current = el;
          }}
          onStop={() => rt.current?.cam.stop()}
          onOp={(o) => rt.current?.cam.op(o)}
        />
      )}
      {xv.ball && (
        <div
          ref={ballEl}
          className="cw-ball"
          style={{ left: xv.ball.x - 9, top: xv.ball.y - 9 }}
          onPointerDown={(e) => rt.current?.extras.ballDown(e.nativeEvent)}
          onPointerMove={(e) => rt.current?.extras.ballMove(e.nativeEvent)}
          onPointerUp={() => rt.current?.extras.ballUp()}
          aria-label="Ball"
        />
      )}
      {xv.flash && <div className="cw-flash" aria-hidden />}
      <CameraDot />
      <ScreenEye />
      <canvas
        ref={canvas}
        className={"cw-canvas" + (holo ? " cw-holo" : "") + (view.poof ? " cw-poof" : "")}
        style={{ width: dims.stage, height: dims.stage, left: (dims.w - dims.stage) / 2 }}
        onPointerDown={(e) => rt.current?.pointerDown(e.nativeEvent)}
        onPointerMove={(e) => rt.current?.pointerMove(e.nativeEvent)}
        onPointerUp={() => rt.current?.pointerUp()}
        onDoubleClick={() => rt.current?.openTyping(true)}
        onContextMenu={(e) => (e.preventDefault(), rt.current?.toys.openRadial())}
        aria-label={holo ? charName(who) : "Companion"}
      />
      <MicDock w={dims.w} h={dims.h} stage={dims.stage} size={dims.size} holo={holo} />
      {rt.current && <PlayLayer rt={rt.current} w={dims.w} h={dims.h} stage={dims.stage} />}
      {holo && rt.current?.hd.talk && <Suspense fallback={null}><HudPanels rt={rt.current} w={dims.w} h={dims.h} stage={dims.stage} size={dims.size} /></Suspense>}
    </div>
  );
}
