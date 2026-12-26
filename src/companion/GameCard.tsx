// Companion window: the small Neon game card for camera games (owner's default game view), in CRT Bot's color like
// the status card. Shows the game, the big countdown or score, a line, a timer bar, a trophy, and air drawings.
import type { GameCardData } from "../lib/camera/games/card";
import { PixelTrophy } from "../components/camera/PixelTrophy";
import { DrawSvg } from "../components/camera/DrawSvg";
import { GameBoard } from "../components/camera/GameBoard";
import "./gameCard.css";

export function GameCard(props: { card: GameCardData; onStop: () => void; onOp?: (op: string) => void; innerRef: (el: HTMLDivElement | null) => void }) {
  const c = props.card;
  // Part 5: a board or answers to click (they go back to the main window, where the game runs).
  const play = !!(props.onOp && (c.board || c.choices));
  return (
    <div ref={props.innerRef} className={`gc-card${play ? " gc-play" : ""}`} role="region" aria-label={`Game: ${c.title}`}>
      <div className="gc-head">
        <b>{c.title}</b>
        {c.score && <span className="gc-score">{c.score}</span>}
        <span className="gc-grow" />
        <button className="gc-x" onClick={props.onStop} title="Stop the game" aria-label="Stop the game">
          ×
        </button>
      </div>
      {(c.strokes || c.cursor) && <DrawSvg card={c} className="gc-draw" fit="xMidYMid meet" scale={0.5} />}
      {c.teach && (
        <span className="gc-bar" aria-label={`Calibration ${Math.round(c.teach.done * 100)}%`}>
          <i style={{ width: `${Math.round(c.teach.done * 100)}%` }} />
        </span>
      )}
      {c.big && !(play && c.board) && <div className="gc-big">{c.big}</div>}
      {play && <GameBoard card={c} op={props.onOp!} compact />}
      {c.line && <div className="gc-line">{c.line}</div>}
      {typeof c.timer === "number" && (
        <span className="gc-bar" aria-hidden>
          <i style={{ width: `${Math.max(0, Math.min(1, c.timer)) * 100}%` }} />
        </span>
      )}
      {c.trophy && (
        <div className="gc-trophy">
          <PixelTrophy size={14} /> {c.trophy}
        </div>
      )}
      {c.hint && <div className="gc-hint">{c.hint}</div>}
    </div>
  );
}
