// Autonomy: approvals waiting for the owner (answers 14 and 18: removing a feature, Argus's personality / voice /
// look, new cloud services or accounts, new ideas and Mac / phone releases wait here). Approve or Decline writes
// G:\OmnexWork\auto\answers\<id>.json for the worker. Used on the Autonomy page and, lazily, in the Inbox.
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { errorText, NAVIGATE } from "../../lib/api";
import { agoIso, auto, AUTO_EVENT, type AutoReport } from "../../lib/auto/api";

export function ApprovalList(props: { items: AutoReport[]; onAnswered: () => void; compact?: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const answer = async (r: AutoReport, a: "approve" | "decline") => {
    setBusy(r.id);
    setErr(null);
    try {
      await auto.answer(r.id, a);
      props.onAnswered();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  if (!props.items.length) return <p className="muted small auto-empty">Nothing is waiting for your OK.</p>;
  return (
    <div className="auto-approvals">
      {err && <p className="small tone-warn">{err}</p>}
      {props.items.map((r) => (
        <div key={r.id} className="inbox-item urgent auto-ap" data-id={r.id}>
          <span className="grow">
            <b>{r.title}</b>
            <small>Needs your OK · {agoIso(r.at)}{r.version ? ` · v${r.version}` : ""}</small>
            {r.body && !props.compact && (open === r.id
              ? <span className="auto-body">{r.body}</span>
              : <button className="link-btn small" onClick={() => setOpen(r.id)}>Details</button>)}
          </span>
          <button className="btn btn-sm btn-primary" disabled={busy === r.id} onClick={() => void answer(r, "approve")}>Approve</button>
          <button className="btn btn-sm btn-ghost" disabled={busy === r.id} onClick={() => void answer(r, "decline")}>Decline</button>
        </div>
      ))}
    </div>
  );
}

/** The Inbox's card: the worker's open approvals, with a link to the Autonomy page. Hidden when none wait. */
export default function InboxAutoCard() {
  const [items, setItems] = useState<AutoReport[]>([]);
  const load = () => void auto.overview().then((o) => setItems(o.approvals)).catch(() => {});
  useEffect(() => {
    load();
    const un = listen(AUTO_EVENT, load);
    const t = window.setInterval(load, 15_000);
    return () => { void un.then((f) => f()); window.clearInterval(t); };
  }, []);
  if (!items.length) return null;
  return (
    <div className="card inbox-waiting auto-inbox">
      <div className="row">
        <h3 className="grow">The worker needs your OK ({items.length})</h3>
        <button className="link-btn small" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "autonomy" }))}>Autonomy</button>
      </div>
      <ApprovalList items={items} onAnswered={load} compact />
    </div>
  );
}
