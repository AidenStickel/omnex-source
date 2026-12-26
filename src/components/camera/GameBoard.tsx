// Companion games Part 5: what you click in a game, for the full game window and (compact) the small game card:
// the board (tic-tac-toe, Connect 4, sliding puzzle, memory pads), answer choices (trivia, guess the song, math
// sprint, 20 questions), hangman's letter keys and the window's text box. Each click is an op for the game ("cell:4",
// "pick:2", "key:e", "text:paris"); boxing's targets draw over your picture (BoxMarks).
import { useState } from "react";
import type { GameCardData } from "../../lib/camera/games/card";
import "./gameBoard.css";

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

export function GameBoard(props: { card: GameCardData; op: (o: string) => void; compact?: boolean }) {
  const { card: c, op, compact } = props;
  const [text, setText] = useState("");
  const b = c.board;
  const hot = new Set(b?.hot ?? []);
  const send = () => {
    const t = text.trim();
    if (t) op(`text:${t}`);
    setText("");
  };
  return (
    <div className={`gb-root${compact ? " gb-compact" : ""}`}>
      {b && (
        <div className={`gb-board gb-${b.kind}`} style={{ gridTemplateColumns: `repeat(${b.cols}, 1fr)` }} role="grid" aria-label="Game board">
          {b.cells.map((v, i) => {
            const pad = b.kind === "pads";
            const color = pad && v.startsWith("#") ? v : undefined;
            return (
              <button
                key={i}
                className={`gb-cell${hot.has(i) ? " gb-hot" : ""}${b.lit === i ? " gb-lit" : ""}${v ? ` gb-v-${v.startsWith("#") ? "pad" : v}` : " gb-empty"}`}
                style={color ? { background: color } : undefined}
                disabled={b.off || (b.kind === "slide" && !v)}
                onClick={() => op(`cell:${i}`)}
                aria-label={b.kind === "c4" ? `Column ${(i % b.cols) + 1}` : pad ? `Pad ${i + 1}` : v ? `${v}` : `Square ${i + 1}`}
              >
                {b.kind === "ttt" || b.kind === "slide" ? v : pad && !color ? v : ""}
              </button>
            );
          })}
        </div>
      )}
      {c.choices && (
        <div className="gb-choices">
          {c.choices.map((ch, i) => (
            <button
              key={i}
              className={`btn btn-sm gb-choice${c.right === i ? " gb-right" : c.picked === i && c.right !== undefined ? " gb-wrong" : ""}`}
              disabled={c.right !== undefined}
              onClick={() => op(`pick:${i}`)}
            >
              <b>{String.fromCharCode(65 + i)}</b> {ch}
            </button>
          ))}
        </div>
      )}
      {c.keys !== undefined && !compact && (
        <div className="gb-keys" role="group" aria-label="Letters">
          {[...LETTERS].map((k) => (
            <button key={k} className="gb-key" disabled={c.keys!.includes(k)} onClick={() => op(`key:${k}`)}>
              {k.toUpperCase()}
            </button>
          ))}
        </div>
      )}
      {c.input && !compact && (
        <form
          className="gb-input"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={c.input} aria-label={c.input} autoFocus />
          <button className="btn btn-sm" type="submit">
            Answer
          </button>
        </form>
      )}
    </div>
  );
}

/** Boxing: targets, his throws and hits over your picture (0..1 as you see yourself). */
export function BoxMarks(props: { card: GameCardData }) {
  const m = props.card.marks ?? [];
  if (!m.length) return null;
  return (
    <svg className="gb-marks" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
      {m.map((x, i) => (
        <circle key={i} cx={x.x} cy={x.y} r={x.r} className={`gb-mark gb-mark-${x.kind}`} />
      ))}
    </svg>
  );
}
