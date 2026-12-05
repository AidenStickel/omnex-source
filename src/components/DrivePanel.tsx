// 5.9: Google Drive in Projects. Link Drive files to a project; Omnex reads them into the project's
// knowledge and keeps them in sync (every 30 minutes, or Sync now). Setup is in Settings → Google Drive.
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { errorText, NAVIGATE } from "../lib/api";

interface Status { configured: boolean; signedIn: boolean; email: string | null }
interface DriveFile { id: string; name: string; mimeType: string; modifiedTime: string; size?: string | null }
interface Link { fileId: string; name: string; mimeType: string; modifiedTime: string; docId: string; syncedAt: number; error?: string }

const kind = (m: string) =>
  m.includes("google-apps.document") ? "Google Doc" : m.includes("spreadsheet") ? "Sheet" : m.includes("presentation") ? "Slides" : m === "application/pdf" ? "PDF" : m.split("/").pop() ?? m;

export function DrivePanel(props: { projectId: string; onChanged: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const [q, setQ] = useState("");
  const [files, setFiles] = useState<DriveFile[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    invoke<Status>("gdrive_status").then(setStatus).catch(() => {});
    invoke<Link[]>("gdrive_links", { projectId: props.projectId }).then(setLinks).catch(() => {});
  }, [props.projectId]);
  useEffect(load, [load]);
  const search = () => {
    setBusy(true);
    invoke<DriveFile[]>("gdrive_list", { query: q || null }).then(setFiles).catch((e) => setMsg(errorText(e))).finally(() => setBusy(false));
  };
  const run = (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMsg(null);
    fn().then(() => { setMsg(done); load(); props.onChanged(); }).catch((e) => setMsg(errorText(e))).finally(() => setBusy(false));
  };
  if (!status) return null;
  return (
    <div className="card drive-panel">
      <h3>Google Drive</h3>
      {!status.configured ? (
        <p className="muted small">
          Link Google Docs, Sheets, Slides, PDFs and Office files from your Drive; Omnex keeps them in sync.{" "}
          <button className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "settings" }))}>Set up Google Drive in Settings</button>.
        </p>
      ) : !status.signedIn ? (
        <div className="row">
          <p className="muted small grow">Google's sign-in page opens in your browser (Google doesn't allow it inside apps). Omnex asks for read-only access.</p>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => invoke("gdrive_sign_in"), "Google Drive connected.")}>Sign in to Google Drive</button>
        </div>
      ) : (
        <>
          <p className="muted small">
            Signed in as {status.email ?? "your Google account"} (read-only). Linked files are read into this project's documents and re-read when they change in Drive.
          </p>
          {links.length > 0 && (
            <ul className="drive-links">
              {links.map((l) => (
                <li key={l.fileId} className="row">
                  <span className="grow">☁ <b>{l.name}</b> <span className="muted small">{kind(l.mimeType)} · synced {new Date(l.syncedAt).toLocaleString()}</span>{l.error && <span className="small danger-text" title={l.error}> · last refresh failed</span>}</span>
                  <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => run(() => invoke("gdrive_unlink", { projectId: props.projectId, fileId: l.fileId }), `Removed ${l.name}.`)}>Remove</button>
                </li>
              ))}
            </ul>
          )}
          <div className="row wrap">
            <input className="input grow" placeholder="Search your Drive by name" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} />
            <button className="btn btn-sm" disabled={busy} onClick={search}>Search</button>
            {links.length > 0 && <button className="btn btn-sm" disabled={busy} onClick={() => run(() => invoke<number>("gdrive_sync", { projectId: props.projectId }).then((n) => setMsg(`${n} file(s) updated.`)), "Synced.")}>Sync now</button>}
          </div>
          {files && (
            <>
              <ul className="drive-files">
                {files.length === 0 && <li className="muted small">No files found.</li>}
                {files.map((f) => {
                  const linked = links.some((l) => l.fileId === f.id);
                  return (
                    <li key={f.id}>
                      <label className="row">
                        <input type="checkbox" disabled={linked} checked={linked || picked.has(f.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(f.id); else n.delete(f.id); return n; })} />
                        <span className="grow">{f.name}</span>
                        <span className="muted small">{kind(f.mimeType)} · {new Date(f.modifiedTime).toLocaleDateString()}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <button className="btn btn-primary btn-sm" disabled={busy || picked.size === 0} onClick={() => run(() => invoke("gdrive_link", { projectId: props.projectId, files: files.filter((f) => picked.has(f.id)) }).then(() => setPicked(new Set())), "Added to this project.")}>
                {busy ? "Reading…" : `Add ${picked.size || ""} to this project`}
              </button>
            </>
          )}
        </>
      )}
      {msg && <p className="small muted">{msg}</p>}
    </div>
  );
}

/** Settings → Google Drive: the owner's own OAuth client (5 minutes, free). */
export function DriveSettings() {
  const [status, setStatus] = useState<Status | null>(null);
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => void invoke<Status>("gdrive_status").then(setStatus).catch(() => {});
  useEffect(load, []);
  return (
    <div className="card">
      <h3>Google Drive</h3>
      <p className="muted small">Lets projects read files from your Google Drive (read-only). Google needs a free sign-in client that you create once:</p>
      <ol className="small">
        <li>Open <button className="link-btn" onClick={() => void openUrl("https://console.cloud.google.com/projectcreate")}>Google Cloud Console</button> and create a project (any name).</li>
        <li>Turn on the <button className="link-btn" onClick={() => void openUrl("https://console.cloud.google.com/apis/library/drive.googleapis.com")}>Google Drive API</button>.</li>
        <li>In <button className="link-btn" onClick={() => void openUrl("https://console.cloud.google.com/auth/branding")}>Google Auth Platform</button>, set up the consent screen (External), and add your own Google address under Audience → Test users.</li>
        <li>Under <button className="link-btn" onClick={() => void openUrl("https://console.cloud.google.com/auth/clients")}>Clients</button>, create a client of type <b>Desktop app</b>, then paste its client ID and secret here.</li>
      </ol>
      <div className="row wrap">
        <input className="input grow" placeholder={status?.configured ? "Client ID saved (paste to replace)" : "Client ID (…apps.googleusercontent.com)"} value={id} onChange={(e) => setId(e.target.value)} />
        <input className="input" type="password" placeholder="Client secret" value={secret} onChange={(e) => setSecret(e.target.value)} />
        <button className="btn btn-sm" disabled={!id || !secret} onClick={() => void invoke("gdrive_config_set", { clientId: id, clientSecret: secret }).then(() => { setId(""); setSecret(""); setMsg("Saved. Now sign in from a project's Knowledge tab, or here."); load(); }).catch((e) => setMsg(errorText(e)))}>Save</button>
      </div>
      {status?.configured && (
        <div className="row">
          <span className="grow small">{status.signedIn ? `Signed in as ${status.email ?? "your Google account"}.` : "Not signed in."}</span>
          {status.signedIn ? (
            <button className="btn btn-sm" onClick={() => void invoke("gdrive_sign_out").then(load)}>Sign out</button>
          ) : (
            <button className="btn btn-sm btn-primary" onClick={() => void invoke("gdrive_sign_in").then(() => { setMsg("Google Drive connected."); load(); }).catch((e) => setMsg(errorText(e)))}>Sign in</button>
          )}
        </div>
      )}
      {msg && <p className="small muted">{msg}</p>}
    </div>
  );
}
