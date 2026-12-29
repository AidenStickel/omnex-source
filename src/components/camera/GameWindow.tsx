// Camera games: the full game window (Game view "Full game window", and the stand-in for the small card while the
// desktop companion is off). You in the camera picture (mirrored, as in a mirror), CRT Bot big beside you playing
// every game animation, and the game's countdown, score and lines. Loaded only when a game shows it.
import { useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BotSprite } from "../../lib/camera/bot";
import { GAME_OP, GAME_STOP, lastCard, type GameCardData } from "../../lib/camera/games/card";
import { DrawSvg } from "./DrawSvg";
import { BoxMarks, GameBoard } from "./GameBoard";
import { PixelTrophy } from "./PixelTrophy";
import "./gameWindow.css";

const EVENT = "omnex:camera-game";

function GameWindow() {
  const [card, setCard] = useState<GameCardData | null>(lastCard());
  const video = useRef<HTMLVideoElement>(null);
  const botCanvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const on = (e: Event) => setCard((e as CustomEvent<GameCardData | null>).detail);
    window.addEventListener(EVENT, on);
    const bot = new BotSprite(8);
    bot.play("waving");
    const unReact = bot.follow();
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const b = botCanvas.current;
      if (!b) return;
      const c = bot.frame();
      if (b.width !== c.width) (b.width = c.width), (b.height = c.height);
      const ctx = b.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, b.width, b.height);
        bot.drawOn(ctx, b.width / 2, b.height / 2, b.height);
      }
    };
    draw();
    // The camera is already on for the game; show the same picture.
    void import("../../lib/camera/stream").then((m) => {
      const st = m.currentStream();
      if (st && video.current) {
        video.current.srcObject = st;
        void video.current.play().catch(() => {});
      }
    });
    // Stop goes back to the game host by an event (no import back, so no cycle between the two chunks).
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") return void window.dispatchEvent(new Event(GAME_STOP));
      // Part 5: arrow keys slide puzzle tiles; letter keys guess in hangman (not while typing in a box).
      if ((e.target as HTMLElement | null)?.tagName === "INPUT") return;
      const arrow = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" }[e.key];
      const now = lastCard();
      if (arrow && now?.board?.kind === "slide") window.dispatchEvent(new CustomEvent(GAME_OP, { detail: `dir:${arrow}` }));
      else if (now?.keys !== undefined && /^[a-z]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) window.dispatchEvent(new CustomEvent(GAME_OP, { detail: `key:${e.key.toLowerCase()}` }));
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener(EVENT, on);
      window.removeEventListener("keydown", key);
      cancelAnimationFrame(raf);
      unReact();
      if (video.current) video.current.srcObject = null;
    };
  }, []);

  if (!card) return null;
  const op = (o: string) => window.dispatchEvent(new CustomEvent(GAME_OP, { detail: o }));
  const play = !!(card.board || card.choices || card.keys !== undefined || card.input);
  const noCam = card.cam === false;
  return (
    <div className="gw-root" role="dialog" aria-label={`Camera game: ${card.title}`}>
      <div className="gw-top">
        <b>{card.title}</b>
        {card.score && <span className="gw-score">{card.score}</span>}
        <span className="gw-grow" />
        <button className="btn" onClick={() => window.dispatchEvent(new Event(GAME_STOP))}>
          Stop game
        </button>
      </div>
      <div className={`gw-stage${play ? " gw-play" : ""}`}>
        <div className={`gw-you${noCam ? " gw-nocam" : ""}${play && !noCam ? " gw-pip" : ""}`}>
          <video ref={video} muted playsInline autoPlay aria-label="You" />
          {(card.strokes?.length || card.cursor) && <DrawSvg card={card} className="gw-draw" fit="none" />}
          <BoxMarks card={card} />
        </div>
        {play && <GameBoard card={card} op={op} />}
        <canvas ref={botCanvas} className="gw-bot" aria-label="CRT Bot" />
      </div>
      <div className="gw-info">
        {card.big && <div className="gw-big">{card.big}</div>}
        {card.line && <div className="gw-line">{card.line}</div>}
        {typeof card.timer === "number" && (
          <span className="gw-bar" aria-hidden>
            <i style={{ width: `${Math.max(0, Math.min(1, card.timer)) * 100}%` }} />
          </span>
        )}
        {card.trophy && (
          <div className="gw-trophy">
            <PixelTrophy size={22} /> New trophy: {card.trophy}
          </div>
        )}
        {card.hint && <div className="gw-hint">{card.hint}</div>}
        {card.tool && (
          <div className="gw-tools" role="toolbar" aria-label="Doodle tools">
            <button className="btn btn-sm" onClick={() => op("color")} title="Next color (peace sign)">
              <span className="gw-swatch" style={{ background: card.tool.color }} /> Color
            </button>
            <button className="btn btn-sm" onClick={() => op("size")} title="Next thickness (rock on)">Thickness</button>
            <button className="btn btn-sm" onClick={() => op("undo")} title="Undo (thumbs down)">Undo</button>
            <button className="btn btn-sm" onClick={() => op("clear")}>Clear</button>
            <button className="btn btn-sm" onClick={() => op("guess")} title="He guesses it (thumbs up)">Guess it</button>
            <button className="btn btn-sm" onClick={() => op("save")}>Save picture</button>
            <button className="btn btn-sm" onClick={() => op("chat")}>To AI Chat</button>
            <button className="btn btn-sm" onClick={() => op("notes")}>To Notes</button>
          </div>
        )}
      </div>
    </div>
  );
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

/** Opens the full game window over Omnex (once). */
export function showGameWindow() {
  if (root) return;
  host = document.createElement("div");
  host.id = "omnex-game-window";
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(<GameWindow />);
}

export function hideGameWindow() {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
}
