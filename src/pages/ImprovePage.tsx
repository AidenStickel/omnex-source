// 5.15 (N190): Improve. One button that keeps making your home AI and Omnex better until you press Stop.
// Rust runs the loop and keeps the log (improve.rs): each round tries one small change on a test copy, tests it
// against what is in use, and keeps it only when the tests prove it better. Home AI changes go live alone;
// Omnex code waits for your OK. Every change shows its proof, and Undo puts the old value back.
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { errorText } from "../lib/api";
import { VoiceDrafts } from "../components/voice/VoiceDrafts";
import { areaLine, fixedText, gainText, proofText, sourceLink, STATE_LABEL, undoBlocker, type Change, type ImproveStatus } from "../lib/improve";
import { HubActions } from "../components/pills/PillShell";
import "../pills-libai.css";

/** Same limit as Rust's `code::MAX_WAITING`: the Omnex code area rests while this many changes wait. */
const MAX_WAITING = 3;
const BrainSkillsRows = lazy(() => import("../components/argus/BrainSkillsRows").then((m) => ({ default: m.BrainSkillsRows })));

const BADGE: Record<string, string> = { live: "badge ok", waiting: "badge warn", testing: "badge", dropped: "badge", undone: "badge" };

function when(ms: number) {
  return ms ? new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
}

function day(ms: number) {
  return new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
}

function BeforeAfter(props: { c: Change }) {
  return (
    <details className="small">
      <summary>See the change</summary>
      <p className="muted small" style={{ margin: "6px 0 2px" }}>Before</p>
      <pre className="mono small" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{props.c.before || "(empty)"}</pre>
      <p className="muted small" style={{ margin: "6px 0 2px" }}>After</p>
      <pre className="mono small" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{props.c.after || "(empty)"}</pre>
    </details>
  );
}

export function ImprovePage() {
  const [st, setSt] = useState<ImproveStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [reserve, setReserve] = useState("");

  const load = useCallback(
    (first = false) =>
      invoke<ImproveStatus>("improve_status")
        .then((s) => {
          setSt(s);
          if (first) setReserve(String(s.reserve));
        })
        .catch((e) => setError(errorText(e))),
    [],
  );
  useEffect(() => void load(true), [load]);
  const running = st?.running ?? false;
  useEffect(() => {
    const t = setInterval(() => void load(), running ? 2000 : 10000);
    return () => clearInterval(t);
  }, [running, load]);

  const act = async (key: string, cmd: string, args?: Record<string, unknown>) => {
    setError("");
    setBusy(key);
    try {
      await invoke(cmd, args);
    } catch (e) {
      setError(errorText(e));
    }
    setBusy("");
    await load();
  };

  const areas = st?.areas ?? [];
  const connected = areas.some((a) => a.connected);
  const changes = (st?.changes ?? []).filter((c) => c.state !== "waiting");

  return (
    <div className="page improve-page">
      <div className="row">
        <h1 className="grow">Improve</h1>
        <HubActions>
          <button className={`btn ${running ? "" : "btn-primary"}`} disabled={!st || busy === "run"} onClick={() => void act("run", running ? "improve_stop" : "improve_start")}>
            {running ? "Stop" : "Start improving"}
          </button>
        </HubActions>
      </div>
      <p className="muted">
        Omnex tries one small change at a time, tests it against what you use now, and keeps it only when the tests prove it better. Home AI changes go live by
        themselves. Omnex code waits for your OK. It keeps going until you press Stop, also after Omnex restarts.
      </p>
      <p className="small" aria-live="polite">
        {running ? (
          <>
            <b>Working on:</b> {st?.working || "Starting…"} <span className="muted">· running since {when(st?.since ?? 0)}, {st?.rounds ?? 0} rounds</span>
          </>
        ) : (
          <span className="muted">Stopped.</span>
        )}
        <span className="muted"> · {(st?.tests ?? 0).toLocaleString()} tests so far</span>
      </p>
      {error && <p className="error small" role="alert">{error}</p>}

      <div className="kpis" role="list" aria-label="Areas">
        {areas.map((a) => (
          <div key={a.id} className="kpi" role="listitem">
            <label className="row kpi-label" style={{ gap: 6 }}>
              <input
                type="checkbox"
                checked={a.on}
                disabled={busy === a.id}
                onChange={(e) => void act(a.id, "improve_area_set", { area: a.id, on: e.target.checked })}
              />
              {a.label}
            </label>
            <span className="kpi-value">{!a.connected ? "Not yet" : a.on ? "On" : "Off"}</span>
            <span className="kpi-note">{areaLine(a)}</span>
            {gainText(a.gain) && (
              <span className="kpi-note" title="Measured on the same graded questions, against the settings before Improve">
                Measured: {gainText(a.gain)}
              </span>
            )}
          </div>
        ))}
      </div>
      {st && !connected && (
        <p className="muted small">
          No area is ready yet. Speed and settings starts when the llama.cpp server runs on this computer. What it knows starts when the graded benchmark (AI &
          Setup) finds a question your home model gets wrong. Omnex code starts once Omnex Next is set up on the Build itself page (and Build itself is off). The model
          connects in a later update. Until then the button runs, waits and keeps its log.
        </p>
      )}

      <VoiceDrafts />

      {(st?.waiting.length ?? 0) > 0 && (
        <div className="card">
          <h3>Waiting for you</h3>
          <p className="muted small">
            Each change was written in Omnex Next with a failing test first, passed the build, the tests, clippy and a second AI&apos;s review, and fits on your own
            work. Nothing is pushed or published. At most {MAX_WAITING} wait at once.
          </p>
          {st!.waiting.map((c) => (
            <div key={c.id} style={{ padding: "8px 0", borderTop: "1px solid var(--border)" }}>
              <div className="row">
                <b className="grow">{c.title}</b>
                <button
                  className="btn btn-sm btn-primary"
                  disabled={busy === c.id}
                  title="Copies the change to the omnex-kept branch for your Omnex. You merge that branch when you like."
                  onClick={() => void act(c.id, "improve_change_decide", { id: c.id, ok: true })}
                >
                  Approve
                </button>
                <button className="btn btn-sm" disabled={busy === c.id} title="Takes the change back out of Omnex Next" onClick={() => void act(c.id, "improve_change_decide", { id: c.id, ok: false })}>
                  Reject
                </button>
              </div>
              <p className="small" style={{ margin: "4px 0" }}>{proofText(c.proof)}</p>
              {c.why && <p className="muted small" style={{ margin: "4px 0" }}>{c.why}</p>}
              <BeforeAfter c={c} />
            </div>
          ))}
        </div>
      )}

      {(st?.fixed?.length ?? 0) > 0 && (
        <div className="card">
          <h3>Fixed by what it learned</h3>
          {st!.fixed!.map((f) => {
            const link = sourceLink(f.source);
            return (
              <div key={f.changeId + f.question} style={{ padding: "8px 0", borderTop: "1px solid var(--border)" }}>
                <b>{f.question}</b>
                <p className="small" style={{ margin: "4px 0" }}>
                  {fixedText(f, day)} on {f.model}.{" "}
                  {link ? (
                    <>
                      Source:{" "}
                      <a
                        href={link}
                        rel="noreferrer"
                        onClick={(e) => {
                          e.preventDefault();
                          void openUrl(link).catch(() => {});
                        }}
                      >
                        {link}
                      </a>
                    </>
                  ) : (
                    <>Source: {f.source}</>
                  )}
                </p>
              </div>
            );
          })}
        </div>
      )}

      <div className="card">
        <h3>What changed</h3>
        {changes.length === 0 ? (
          <p className="muted small">Nothing yet. Each change appears here with its test results, and Undo for changes in use.</p>
        ) : (
          changes.map((c) => {
            const blocker = undoBlocker(changes, c);
            return (
              <div key={c.id} style={{ padding: "8px 0", borderTop: "1px solid var(--border)" }}>
                <div className="row">
                  <span className={BADGE[c.state] ?? "badge"}>{STATE_LABEL[c.state] ?? c.state}</span>
                  <b className="grow">{c.title}</b>
                  <span className="muted small">{when(c.createdAt)}</span>
                  {c.state === "live" && (
                    <button className="btn btn-sm" disabled={!!blocker || busy === c.id} title={blocker || "Put the old value back"} onClick={() => void act(c.id, "improve_change_undo", { id: c.id })}>
                      Undo
                    </button>
                  )}
                </div>
                <p className="small" style={{ margin: "4px 0" }}>{proofText(c.proof)}</p>
                {c.why && <p className="muted small" style={{ margin: "4px 0" }}>{c.why}</p>}
                <BeforeAfter c={c} />
              </div>
            );
          })
        )}
      </div>

      <div className="card">
        <h3>Limits</h3>
        <div className="row" style={{ gap: 8 }}>
          <label className="row small" style={{ gap: 6 }}>
            Keep
            <input className="input" type="number" min={0} max={100} style={{ width: 70 }} aria-label="Percent of the cloud plan kept for you" value={reserve} onChange={(e) => setReserve(e.target.value)} />
            % of my cloud plan for my own work
          </label>
          <button className="btn btn-sm" disabled={busy === "reserve" || reserve.trim() === "" || Number.isNaN(Number(reserve)) || reserve === String(st?.reserve ?? "")} onClick={() => void act("reserve", "improve_reserve_set", { percent: Number(reserve) })}>
            Save
          </button>
        </div>
        <p className="muted small">When the cloud plan reaches this line, Improve moves to the home AI. Private material always stays on the home AI.</p>
      </div>
      <Suspense fallback={null}><BrainSkillsRows /></Suspense>
    </div>
  );
}
