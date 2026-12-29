// What goes inside one of Argus's popup cards, by kind (cardModel.ts): the welcome headline, now playing with its
// progress bar and Stop, while-you-were-away rows that open their page, system status bars, a live countdown, an
// answer, an alert and "What I'm doing". Near-black with thin cyan lines, calm. Part of HudPanels' lazy chunk.
import { countdown, type CardRow } from "../lib/argus/talk/cardModel";
import type { ShownPanel } from "../lib/argus/talk/hud";
import { playTime } from "../lib/argus/talk/cards";

const Bar = (p: { pct: number; warn?: boolean; label?: string }) => (
  <i className={`hud-bar${p.warn ? " hud-warn" : ""}`} role="progressbar" aria-label={p.label} aria-valuenow={Math.round(p.pct)} aria-valuemin={0} aria-valuemax={100}>
    <b style={{ width: `${Math.max(0, Math.min(100, p.pct))}%` }} />
  </i>
);

function Rows(p: { rows: CardRow[]; act: (a: string) => void }) {
  const doing = p.rows.filter((r) => r.tag !== "waiting");
  const waiting = p.rows.filter((r) => r.tag === "waiting");
  const one = (r: CardRow, i: number) =>
    r.open ? (
      <button key={i} type="button" className="hud-row hud-link" onClick={(e) => (e.stopPropagation(), p.act(`open:${r.open}`))} title="Open in Omnex">
        {r.text}
      </button>
    ) : (
      <div key={i} className="hud-row">{r.text}</div>
    );
  return (
    <div className="hud-rows">
      {doing.map(one)}
      {waiting.length > 0 && <div className="hud-tag">Waiting on you</div>}
      {waiting.map(one)}
    </div>
  );
}

/** The card's content (everything under the title). `now` drives the countdown and its bar. */
export function CardBody(props: { p: ShownPanel; now: number; act: (action: string) => void }) {
  const { p, now, act } = props;
  const left = p.endsAt ? p.endsAt - now : 0;
  return (
    <>
      {p.art && <img className="hud-art" src={p.art} alt="" width={56} height={56} />}
      {p.big && <div className="hud-big">{p.big}</div>}
      {p.sub && <div className="hud-sub">{p.sub}</div>}
      {p.endsAt != null && (
        <>
          <div className="hud-count" role="timer">{countdown(left)}</div>
          <Bar pct={p.endsAt > p.at ? ((now - p.at) / (p.endsAt - p.at)) * 100 : 100} label="Time gone" />
        </>
      )}
      {p.progress && (
        <div className="hud-prog">
          <Bar pct={(p.progress.pos / p.progress.len) * 100} label="Song progress" />
          <span className="hud-time">{playTime(p.progress.pos, p.progress.len)}</span>
        </div>
      )}
      {p.body && <p className="hud-body">{p.body}</p>}
      {p.lines.map((l, i) => <div key={i} className="hud-line">{l}</div>)}
      {p.meters && (
        <div className="hud-meters">
          {p.meters.map((m) => (
            <div key={m.label} className={`hud-meter${m.warn ? " hud-warn" : ""}`}>
              <span className="hud-ml">{m.label}</span>
              {m.pct != null ? <Bar pct={m.pct} warn={m.warn} label={m.label} /> : <i className="hud-bar hud-none" />}
              <em className="hud-mv">{m.value}</em>
            </div>
          ))}
        </div>
      )}
      {p.rows && <Rows rows={p.rows} act={act} />}
      {p.status && <div className={`hud-status${p.level && p.level !== "info" ? " hud-warn" : ""}`}>{p.status}</div>}
      {p.buttons && (
        <div className="hud-btns">
          {p.buttons.map((b) => (
            <button key={b.action} type="button" className="hud-btn" onClick={(e) => (e.stopPropagation(), act(b.action))}>
              {b.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
