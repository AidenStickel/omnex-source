// The Code page's live progress card: what the agent is doing now, a bar, the steps so far and the time since the
// turn started; a short "Done in m:ss" summary when the turn ends. The logic is lib/codeProgress.ts.
import { useEffect, useState } from "react";
import { clock, progress, type PEvent } from "../../lib/codeProgress";

const MARK: Record<string, string> = { done: "✓", run: "●", fail: "✕", todo: "○" };

export function RunProgress(props: {
  events: PEvent[];
  live: string;
  thinking: number;
  status: string;
  home: boolean;
  model: string;
  filesChanged?: number;
  adds?: number;
  dels?: number;
}) {
  const running = props.status === "running" || props.status === "starting";
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [running]);
  const p = progress({ ...props, now });
  const done = p.phase === "done" || p.phase === "failed";
  return (
    <div className={"cx-prog" + (done ? " cx-prog-done" : "") + (p.phase === "failed" ? " cx-prog-fail" : "")} role="status" aria-live="polite" aria-label="Progress">
      <div className="cx-prog-hd">
        {!done && <span className="cx-spin" />}
        <b>{p.title}</b>
        <span className="cx-prog-time" title="Time since this step started">{clock(p.elapsedMs)}</span>
      </div>
      <div className={"cx-prog-bar" + (p.pct == null ? " cx-prog-move" : "")} aria-hidden="true">
        <i style={p.pct == null ? undefined : { width: `${p.pct}%` }} />
      </div>
      <small className="cx-m">
        {p.detail}
        {p.pct != null && !done ? ` · ${p.pct}%` : ""}
      </small>
      {p.steps.length > 0 && (
        <ol className="cx-prog-steps">
          {p.steps.slice(-8).map((s, i) => (
            <li key={i} className={"cx-st-" + s.state}>
              <span aria-hidden="true">{MARK[s.state]}</span> {s.label}
            </li>
          ))}
          {p.steps.length > 8 && <li className="cx-m">… and {p.steps.length - 8} earlier</li>}
        </ol>
      )}
    </div>
  );
}
