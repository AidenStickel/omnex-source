// N183 Proof before done: the check on a session's card — its result, the last 60 lines as proof,
// Check again, and setting or approving the project's check command (only on the PC that runs it).
import { useEffect, useState } from "react";
import { codeCall, type Environment, type Host, type Session } from "../../lib/code";
import { MAX_TRIES, proofLabel } from "../../lib/proof";
import { CRITICS, criticsAllowed } from "../../lib/kits";
import { errorText } from "../../lib/api";
import { Ico } from "./Ico";

interface CheckInfo { command?: string | null; approved: boolean; suggested?: string | null; kind: string }

export function ProofCard(props: { session: Session; env: Environment; host: Host }) {
  const s = props.session;
  const p = s.proof ?? null;
  const local = props.host === "local";
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const [info, setInfo] = useState<CheckInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busyCall, setBusyCall] = useState(false);
  useEffect(() => {
    void codeCall<CheckInfo>({ type: "check", envId: props.env.id }, props.host).then(setInfo).catch(() => {});
  }, [props.env.id, props.env.checkCmd, props.env.checkOk, props.host]);
  const agentBusy = ["running", "starting", "waiting", "queued"].includes(s.status);
  if (s.finished || (agentBusy && !p)) return null;

  const cmd = props.env.checkCmd ?? null;
  const approved = !!cmd && cmd === props.env.checkOk;
  const { label, tone } = proofLabel(p);
  const call = (action: Record<string, unknown>) => {
    setErr(null);
    setBusyCall(true);
    return codeCall<CheckInfo>(action, props.host)
      .then((r) => { if (r && "approved" in r) setInfo(r); })
      .catch((e) => { setErr(errorText(e)); throw e; })
      .finally(() => setBusyCall(false));
  };
  const save = (command: string | null, allow: boolean) => void call({ type: "checkSave", envId: props.env.id, command, allow }).then(() => setEdit(null)).catch(() => {});
  const why = p && (p.state === "none" || p.state === "needsOk") && p.note ? p.note : !cmd ? `No check is set for ${props.env.name}.` : null;

  return (
    <div className="cx-proof">
      <div className="cx-finbar" role="status" aria-label="Proof before done">
        <span>
          <b className={tone === "ok" ? "cx-ok" : tone === "bad" ? "cx-del" : undefined}>
            {tone === "ok" ? <Ico n="check" s={13} /> : p?.state === "running" ? <span className="cx-spin" /> : <Ico n="test" s={13} />} {label}
          </b>
          {cmd && <> <code className="cx-m">{cmd}</code></>}
          {p?.state === "pass" && p.ms > 0 && <span className="cx-m"> · {Math.max(1, Math.round(p.ms / 1000))}s</span>}
          {p && p.tries > 0 && <span className="cx-m"> · sent back {p.tries} of {MAX_TRIES}</span>}
          {why && <span className="cx-m"> · {why}</span>}
        </span>
        <span className="cx-sp" />
        {p && (p.tail.length > 0 || p.reasons.length > 0) && <button className="cx-btn cx-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? "Hide proof" : "Show proof"}</button>}
        {approved && !agentBusy && p?.state !== "running" && s.worktree && <button className="cx-btn cx-sm" disabled={busyCall} onClick={() => void call({ type: "checkNow", id: s.id }).catch(() => {})}>Check again</button>}
        {cmd && !approved && local && <button className="cx-btn cx-sm cx-pri" disabled={busyCall} onClick={() => void call({ type: "checkAllow", envId: props.env.id }).catch(() => {})} title="Runs this command in the session's worktree after the agent stops">Allow this check</button>}
        {local && <button className="cx-btn cx-sm" onClick={() => setEdit(cmd ?? info?.suggested ?? "")}>{cmd ? "Change" : "Set a check"}</button>}
        {/* N198: critics run only after the check passes; each reviews and changes nothing. */}
        {criticsAllowed(p?.state) && !agentBusy && CRITICS.map((c) => <button key={c.id} className="cx-btn cx-sm" disabled={busyCall} title={`Ask the agent to review this session as the ${c.name} critic. It changes nothing.`} onClick={() => void call({ type: "critic", id: s.id, critic: c.id }).catch(() => {})}>{c.name}</button>)}
      </div>
      {edit !== null && (
        <div className="cx-pad cx-cmds">
          <label className="cx-lab cx-sm" htmlFor="cx-check-c">Check command for {props.env.name}</label>
          <input id="cx-check-c" className="cx-in cx-mono" value={edit} placeholder={info?.suggested ?? "npm test"} onChange={(e) => setEdit(e.target.value)} />
          <p className="cx-m cx-sm">
            It runs in the session's worktree after the agent stops. A session counts as done only when it passes; a failure goes back to the agent up to {MAX_TRIES} times.
            {info?.suggested && edit.trim() !== info.suggested && <> Suggested: <button className="cx-link" onClick={() => setEdit(info.suggested ?? "")}>{info.suggested}</button></>}
          </p>
          <div className="cx-ap-b">
            <button className="cx-btn cx-sm" onClick={() => setEdit(null)}>Cancel</button>
            {cmd && <button className="cx-btn cx-sm" onClick={() => save(null, false)}>No check</button>}
            <span className="cx-sp" />
            <button className="cx-btn cx-sm cx-pri" disabled={!edit.trim() || busyCall} onClick={() => save(edit, true)}>Save and allow</button>
          </div>
        </div>
      )}
      {err && <p className="cx-err cx-pad">{err}</p>}
      {open && p && (
        <div className="cx-pad">
          {p.reasons.length > 0 && <ul className="cx-m cx-sm">{p.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
          {p.before && p.after && (p.before.tests > 0 || p.after.tests > 0) && (
            <p className="cx-m cx-sm">Tests {p.before.tests} → {p.after.tests} · assertions {p.before.asserts} → {p.after.asserts}{p.after.skips || p.before.skips ? ` · skipped ${p.before.skips} → ${p.after.skips}` : ""}</p>
          )}
          {p.tail.length > 0 && <pre className="cx-out cx-runlog">{p.tail.join("\n")}</pre>}
        </div>
      )}
    </div>
  );
}
