// Companion window: the small Neon game card for camera games (owner's default game view), in CRT Bot's color like
// the status card. Shows the game, the big countdown or score, a line, a timer bar, a trophy, and air drawings.
import type { GameCardData } from "../lib/camera/games/card";
import { PixelTrophy } from "../components/camera/PixelTrophy";
import "./gameCard.css";

export function GameCard(props: { card: GameCardData; onStop: () => void; innerRef: (el: HTMLDivElement | null) => void }) {
  const c = props.card;
  return (
    <div ref={props.innerRef} className="gc-card" role="region" aria-label={`Game: ${c.title}`}>
      <div className="gc-head">
        <b>{c.title}</b>
        {c.score && <span className="gc-score">{c.score}</span>}
        <span className="gc-grow" />
        <button className="gc-x" onClick={props.onStop} title="Stop the game" aria-label="Stop the game">
          ×
        </button>
      </div>
      {c.strokes && (
        <svg className="gc-draw" viewBox="0 0 1 1" preserveAspectRatio="xMidYMid meet" aria-label="Your air drawing">
          {c.strokes.map((s, i) => (
            <polyline key={i} points={s.reduce<string[]>((a, v, j) => (j % 2 ? a : [...a, `${v},${s[j + 1]}`]), []).join(" ")} />
          ))}
        </svg>
      )}
      {c.big && <div className="gc-big">{c.big}</div>}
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
