// 5.10 (N144): the session board on Overview, and Code sessions in History (tagged Code).
import { agentName, ago, openCodeSession, stateOf, useCodeState } from "../../lib/code";
import { boardLabel } from "../../lib/proof";

const go = (p: string) => window.dispatchEvent(new CustomEvent("omnex:navigate", { detail: p }));

/** Overview: every session as a row: running, waiting for you, done or failed. */
export function CodeBoardCard() {
  const { state } = useCodeState("local");
  if (!state || !state.sessions.length) return null;
  const order = { need: 0, run: 1, fail: 2, done: 3, idle: 4 } as const;
  const list = [...state.sessions].filter((s) => !s.finished).sort((a, b) => order[stateOf(a)] - order[stateOf(b)] || b.updatedAt - a.updatedAt).slice(0, 6);
  const need = state.sessions.filter((s) => stateOf(s) === "need").length;
  const run = state.sessions.filter((s) => stateOf(s) === "run").length;
  const envName = (id: string) => state.envs.find((e) => e.id === id)?.name ?? "";
  return (
    <div className="card code-board">
      <div className="row">
        <h3 className="grow">Code sessions</h3>
        <span className="muted small">{need ? `${need} need${need === 1 ? "s" : ""} you · ` : ""}{run} running</span>
        <button className="btn btn-sm" onClick={() => go("code")}>Open Code</button>
      </div>
      {list.length === 0 && <p className="muted small">No open sessions.</p>}
      <ul className="code-board-list">
        {list.map((s) => {
          const st = stateOf(s);
          return (
            <li key={s.id}>
              <button className="code-board-row" onClick={() => openCodeSession(s.id)} title={s.waiting ?? s.lastText ?? s.title}>
                <i className={"code-dot code-dot-" + st} aria-hidden />
                <span className="grow ell"><b>{s.title}</b><small className="muted"> · {envName(s.envId)} · {agentName(s.agent)}{s.branch ? ` · ${s.branch}` : ""}</small></span>
                <span className={"code-st code-st-" + st} title={s.proof?.command ? `Check: ${s.proof.command}` : undefined}>{boardLabel(s)}</span>
                {(s.filesChanged > 0) && <span className="muted small">+{s.adds} −{s.dels}</span>}
                {s.contextPct != null && <span className="muted small">ctx {Math.round(s.contextPct)}%</span>}
                {s.costUsd > 0 && <span className="muted small">${s.costUsd.toFixed(2)}</span>}
                <span className="muted small">{ago(s.updatedAt)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** History: Code sessions next to every chat, tagged Code. */
export function CodeHistoryRows({ q }: { q: string }) {
  const { state } = useCodeState("local");
  if (!state) return null;
  const f = q.trim().toLowerCase();
  const envName = (id: string) => state.envs.find((e) => e.id === id)?.name ?? "";
  const rows = state.sessions.filter((s) => !f || (s.title + " " + envName(s.envId) + " " + (s.branch ?? "") + " code").toLowerCase().includes(f)).sort((a, b) => b.updatedAt - a.updatedAt);
  if (!rows.length) return null;
  return (
    <div className="card code-history">
      <h3>Code sessions</h3>
      <ul className="code-board-list">
        {rows.slice(0, 30).map((s) => (
          <li key={s.id}>
            <button className="code-board-row" onClick={() => openCodeSession(s.id)}>
              <span className="tag code-tag">Code</span>
              <span className="grow ell"><b>{s.title}</b><small className="muted"> · {envName(s.envId)} · {agentName(s.agent)}{s.finished ? ` · ${s.finished}` : ""}</small></span>
              <span className="muted small">{new Date(s.updatedAt).toLocaleDateString()}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
