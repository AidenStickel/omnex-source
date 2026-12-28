// Autonomy: the snapshots in G:\OmnexBackups (answer 5: before every update and daily, newest 30 kept) with
// Rollback (answer 6: never automatic; the owner confirms here, then scripts\auto\rollback-omnex.ps1 runs detached)
// and Back up now (scripts\auto\backup-omnex.ps1 -Reason manual). A missing script disables its button.
import { useState } from "react";
import { errorText } from "../../lib/api";
import { agoIso, auto, reasonLabel, sizeText, type AutoBackup, type AutoOverview } from "../../lib/auto/api";

export function AutoBackups(props: { ov: AutoOverview; onChanged: () => void }) {
  const { ov } = props;
  const [ask, setAsk] = useState<AutoBackup | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const run = async (what: "backup" | "rollback", b: AutoBackup | null) => {
    setBusy(true);
    setMsg(null);
    try {
      await auto.run(what, b?.name ?? null);
      setMsg(what === "backup" ? "Backing up now. A report shows here when it finishes." : `Rolling back to ${b?.version ? `v${b.version}` : b?.name}. Omnex may close.`);
      setAsk(null);
      props.onChanged();
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const list = all ? ov.backups : ov.backups.slice(0, 8);
  return (
    <section className="card ss-pnl auto-pnl" aria-label="Backups">
      <div className="ss-pnl-h">
        <h3>Backups</h3>
        <small className="muted">{ov.backupsDir}</small>
        <span className="grow" />
        <button className="btn btn-sm" disabled={busy || !ov.scripts.backup} title={ov.scripts.backup ? "Back up Omnex to G: now" : "scripts\\auto\\backup-omnex.ps1 wasn't found"} onClick={() => void run("backup", null)}>Back up now</button>
      </div>
      {msg && <p className="small auto-msg">{msg}</p>}
      {ask && (
        <div className="auto-confirm" role="alertdialog" aria-label="Roll back Omnex?">
          <b>Roll back Omnex to {ask.version ? `v${ask.version}` : ask.name}?</b>
          <small>From {ask.at ? new Date(ask.at).toLocaleString() : ask.name} ({reasonLabel(ask.reason)}). Omnex may close while this snapshot is put back.</small>
          <span className="row">
            <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => void run("rollback", ask)}>Yes, roll back</button>
            <button className="btn btn-sm btn-ghost" onClick={() => setAsk(null)}>Cancel</button>
          </span>
        </div>
      )}
      {!ov.backups.length && <p className="muted small auto-empty">No backups yet. The pipeline makes one before every update and once a day.</p>}
      {list.map((b) => (
        <div key={b.name} className="auto-row">
          <span className="grow">
            <b>{b.version ? `v${b.version}` : b.name}</b>
            <small>{[reasonLabel(b.reason), agoIso(b.at) || b.name.slice(0, 15), sizeText(b.sizeBytes), b.commit ? b.commit.slice(0, 7) : ""].filter(Boolean).join(" · ")}</small>
          </span>
          <button className="btn btn-sm btn-ghost" disabled={busy || !b.hasManifest || !ov.scripts.rollback}
            title={!b.hasManifest ? "This backup has no manifest.json" : ov.scripts.rollback ? "Put this version back" : "scripts\\auto\\rollback-omnex.ps1 wasn't found"}
            onClick={() => setAsk(b)}>Rollback</button>
        </div>
      ))}
      {ov.backups.length > 8 && <button className="link-btn small" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${ov.backups.length}`}</button>}
    </section>
  );
}
