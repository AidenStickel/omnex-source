// Voice extras: the history browser. Search and filter by words, date, worked or failed and ladder step;
// Replay a command's recording (when "Keep recordings" was on); Fix it (teach what it should have done).
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../../../lib/api";
import type { Mistake } from "../../../lib/voice/v3/learning";
import { SOURCE_LABEL, sourceOf, type Source } from "../../../lib/voice/v3/analytics";
import { filterHistory, NO_HISTORY_FILTER, type HistoryFilter } from "../../../lib/voice/v3/history";

const when = (at: number) => new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function HistoryCard(props: { entries: Mistake[]; onFix: (id: number, text: string) => void }) {
  const [f, setF] = useState<HistoryFilter>(NO_HISTORY_FILTER);
  const [fix, setFix] = useState<{ id: number; text: string } | null>(null);
  const [msg, setMsg] = useState("");
  const rows = filterHistory(props.entries, f).slice(0, 200);
  const replay = async (m: Mistake) => {
    try {
      const url = await invoke<string>("voice3_clip", { name: m.clip });
      await new Audio(url).play()?.catch?.(() => {});
    } catch (e) {
      setMsg(`Couldn't play it: ${errorText(e)}`);
    }
  };
  return (
    <div className="card">
      <h4>History</h4>
      <div className="vx-filters small">
        <input type="search" className="input" aria-label="Search history" placeholder="Search what you said" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <input type="date" className="input" aria-label="History day" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} />
        <select className="input" aria-label="Worked or failed" value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value as HistoryFilter["outcome"] })}>
          <option value="all">Worked and failed</option>
          <option value="worked">Worked</option>
          <option value="failed">Failed or fixed</option>
        </select>
        <select className="input" aria-label="Ladder step" value={f.step} onChange={(e) => setF({ ...f, step: e.target.value as Source | "all" })}>
          <option value="all">Every step</option>
          {(Object.keys(SOURCE_LABEL) as Source[]).map((k) => <option key={k} value={k}>{SOURCE_LABEL[k]}</option>)}
        </select>
      </div>
      {msg && <p className="small vx-warn">{msg}</p>}
      {rows.length ? (
        <ul className="vx-history small">
          {rows.map((m) => (
            <li key={m.id}>
              <span className="muted">{when(m.at)}</span>
              <span className="grow">“{m.heard}” → {m.failed ? <i>not understood</i> : m.ran}{m.fixed ? <span className="tone-warn"> · fixed: {m.fixed}</span> : null}</span>
              {!m.failed && <span className="muted">{SOURCE_LABEL[sourceOf(m.via)]}{typeof m.sure === "number" ? ` · ${m.sure}%` : ""}</span>}
              {m.clip && <button className="link-btn" onClick={() => void replay(m)}>▶ Replay</button>}
              {fix?.id === m.id ? (
                <span className="row" style={{ gap: 4 }}>
                  <input className="input" autoFocus aria-label="What it should have done" placeholder="a command, like open spotify" value={fix.text} onChange={(e) => setFix({ id: m.id, text: e.target.value })} />
                  <button className="btn btn-sm" disabled={!fix.text.trim()} onClick={() => { props.onFix(m.id, fix.text.trim()); setFix(null); }}>Save</button>
                </span>
              ) : (
                !m.fixed && <button className="link-btn" onClick={() => setFix({ id: m.id, text: "" })}>Fix it</button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Nothing matches. Every command you say shows up here.</p>
      )}
    </div>
  );
}
