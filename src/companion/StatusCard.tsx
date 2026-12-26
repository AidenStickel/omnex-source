// Part 1c: the status card next to the companion (owner's pick: the Neon mini dashboard, in the character's color).
// Bars per plan (every account summed, the best one named), resets in plain time, the forecast, jobs with %, money
// in dollars and plan value. Buttons: Open Usage, Switch account (asks first, right here), Pause / Resume, Open a
// job, and an alert's own buttons. It hides after ~20 s unless pinned (Card time setting). Data comes ready-made
// from the main window (ops1c.ts); every button goes back there.
import { useState } from "react";
import type { CardData } from "../lib/companion/statusFmt";
import "./statusCard.css";

interface Props {
  card: CardData;
  pinned: boolean;
  onAction: (a: string) => void;
  onPin: () => void;
  onClose: () => void;
  innerRef: (el: HTMLDivElement | null) => void;
}

const tone = (p: number) => (p >= 90 ? "hot" : p >= 80 ? "warm" : "");
const STATE: Record<string, string> = { run: "running", need: "needs you", queued: "queued", paused: "paused", fail: "failed" };

export function StatusCard({ card, pinned, onAction, onPin, onClose, innerRef }: Props) {
  const [ask, setAsk] = useState<{ provider: string; id: string | null; nick: string } | null>(null);
  const running = card.jobs.some((j) => j.state === "run" || j.state === "queued");
  return (
    <div ref={innerRef} className="sc-card" role="region" aria-label="AI status">
      <div className="sc-head">
        <b>AI status</b>
        <span className="grow" />
        <button className={"sc-ico" + (pinned ? " on" : "")} onClick={onPin} aria-pressed={pinned} title={pinned ? "Unpin: hide by itself" : "Pin: keep it open"}>
          Pin
        </button>
        <button className="sc-ico" onClick={onClose} aria-label="Close the status card" title="Close">
          ×
        </button>
      </div>
      {card.alert && (
        <div className="sc-alert" role="alert">
          <div>{card.alert.text}</div>
          <div className="sc-row">
            {card.alert.actions.map((a) => (
              <button key={a.label} className="sc-btn" onClick={() => onAction(`alert|${a.op}|${a.arg}`)}>
                {a.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {card.plans.map((p) => (
        <div key={p.name} className="sc-plan">
          <div className="sc-pname">
            <b>{p.name}</b> <small>{p.sub}</small>
          </div>
          {p.bars.map((b) => (
            <div key={b.label} className={"sc-bar " + tone(b.pct)} title={`${b.label}: ${b.pct}% used${b.reset ? `, resets ${b.reset}` : ""}`}>
              <span className="sc-bl">{b.label}</span>
              <span className="sc-track" role="progressbar" aria-valuenow={b.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${p.name} ${b.label}`}>
                <i style={{ width: `${b.pct}%` }} />
              </span>
              <span className="sc-pct">{b.pct}%</span>
              <span className="sc-reset">{b.reset}</span>
            </div>
          ))}
          {p.switchTo && !ask && (
            <button className="sc-link" onClick={() => setAsk(p.switchTo)}>
              Switch to {p.switchTo.nick}
            </button>
          )}
          {ask && ask.provider === p.switchTo?.provider && (
            <div className="sc-row sc-ask">
              <span>Switch to {ask.nick}?</span>
              <button className="sc-btn" onClick={() => (onAction(`switch|${ask.provider}|${ask.id ?? ""}|${ask.nick}`), setAsk(null))}>
                Yes
              </button>
              <button className="sc-btn ghost" onClick={() => setAsk(null)}>
                No
              </button>
            </div>
          )}
        </div>
      ))}
      {!card.plans.length && <div className="sc-muted">No plan readings yet.</div>}
      {card.forecast && <div className="sc-fore">{card.forecast}.</div>}
      {card.jobs.length > 0 && (
        <div className="sc-jobs">
          {card.jobs.map((j) => (
            <button key={j.kind + j.id} className={"sc-job s-" + j.state} onClick={() => onAction(`open|${j.kind}:${j.id}`)} title="Open it">
              <span className="sc-jt">{j.title}</span>
              {j.pct !== null && (
                <span className="sc-track small">
                  <i style={{ width: `${j.pct}%` }} />
                </span>
              )}
              <span className="sc-js">{j.pct !== null ? `${j.pct}%` : STATE[j.state] ?? j.state}</span>
              {j.state === "run" && <span className="sc-reset">{j.time}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="sc-foot">
        {card.money && <span className="sc-money">{card.money}</span>}
        <span className="grow" />
        <button className="sc-btn ghost" onClick={() => onAction("usage")}>
          Usage
        </button>
        {card.paused ? (
          <button className="sc-btn" onClick={() => onAction("resume")}>
            Resume
          </button>
        ) : (
          running && (
            <button className="sc-btn ghost" onClick={() => onAction("pause")}>
              Pause
            </button>
          )
        )}
      </div>
    </div>
  );
}
