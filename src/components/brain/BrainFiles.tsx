// Brain file (encrypted export/import with a password the owner picks) and fine-tune status/export.
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../../lib/api";
import { passwordProblem, restoredText, type FinetuneStatus, type Overview, type Restored } from "../../lib/brain";

export function BrainFiles({ offer }: { offer: Overview["finetune"] }) {
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [status, setStatus] = useState<FinetuneStatus | null>(null);
  const [dest, setDest] = useState<"cloud" | "local">("cloud");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const run = async (f: () => Promise<void>) => {
    setBusy(true); setErr(""); setNote("");
    try { await f(); } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  const exportFile = () => run(async () => {
    const r = await invoke<{ path?: string; cancelled?: boolean }>("brain_file", { action: "export", password: pw });
    if (r.path) { setNote(`Saved to ${r.path}. Keep the password: without it the file can't be opened.`); setPw(""); setAgain(""); }
  });
  const importFile = () => run(async () => {
    const r = await invoke<Restored & { cancelled?: boolean }>("brain_file", { action: "import", password: pw });
    if (!r.cancelled) { setNote(restoredText(r)); setPw(""); setAgain(""); }
  });
  const check = () => run(async () => { setStatus(await invoke<FinetuneStatus>("brain_finetune", { action: "status", dest })); });
  const exportData = () => run(async () => {
    const r = await invoke<{ folder?: string; pairs?: number }>("brain_finetune", { action: "export", dest });
    if (r.folder) setNote(`${r.pairs} training pairs and a README with the next steps are in ${r.folder}.`);
  });
  const exportProblem = passwordProblem(pw, again);
  const importProblem = passwordProblem(pw);
  return (
    <div className="stack">
      <h3>Brain file</h3>
      <p className="muted small">An encrypted file with everything in the brain, for a new install or another model setup. It stays on this PC unless you move it; the brain is never synced to the Mac.</p>
      <div className="row wrap">
        <input className="input" type="password" aria-label="Brain file password" placeholder="Password (8+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
        <input className="input" type="password" aria-label="Repeat the password" placeholder="Repeat it (for Export)" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
        <button className="btn" disabled={busy || !!exportProblem} title={exportProblem ?? ""} onClick={() => void exportFile()}>Export</button>
        <button className="btn" disabled={busy || !!importProblem} title={importProblem ?? ""} onClick={() => void importFile()}>Import</button>
      </div>
      {pw && exportProblem && <p className="muted small">{exportProblem}</p>}

      <h3>Fine-tune</h3>
      <p className="small">
        {offer.pairs} training pairs from chats you gave a thumbs up, voice commands that worked and your voice fixes.{" "}
        {offer.offer ? <b>Omnex has been used long enough: a fine-tune of your home model is worth trying.</b> : `Omnex offers a fine-tune after ${offer.minPairs} pairs and ${offer.minDays} days of use.`}
      </p>
      <div className="row wrap">
        <label className="row small">Data for <select aria-label="Training place" value={dest} onChange={(e) => setDest(e.target.value as "cloud" | "local")}>
          <option value="cloud">a cloud GPU (leaves out offline-only projects)</option>
          <option value="local">this PC only</option>
        </select></label>
        <button className="btn" disabled={busy} onClick={() => void check()}>Check this PC</button>
        <button className="btn" disabled={busy || offer.pairs === 0} onClick={() => void exportData()}>Export training data</button>
      </div>
      {status && <div className="small">
        <p>{status.hardware.gpu || "Graphics card unknown"}{status.hardware.vramMb ? `, ${(status.hardware.vramMb / 1024).toFixed(0)} GB` : ""} · {(status.hardware.ramMb / 1024).toFixed(0)} GB RAM. {status.feasibility.verdict}</p>
        <ol>{status.feasibility.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        <p className="muted">Left out: {Object.entries(status.skipped).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(", ") || "nothing"}. Never EverBetter work, temporary chats or anything the privacy firewall flags.</p>
      </div>}
      {note && <div className="alert alert-ok" role="status">{note}</div>}
      {err && <div className="alert alert-error" role="alert">{err}</div>}
    </div>
  );
}
