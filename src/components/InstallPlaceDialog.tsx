// Install dialog: choose the drive or folder an app goes to. Apps with a winget id in Omnex's own
// list are installed by Omnex (winget --location); Docker and Tailscale use the Server installer;
// everything else opens the maker's page with the folder ready to copy.
import { useEffect, useRef, useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import type { InstallInfo } from "../lib/installCatalog";
import { driveBase, driveOf, formatBytes, formatSize, installMode, spaceWarning, whereItWent, type PlaceCheck, type PlaceInfo } from "../lib/installPlace";
import { server, type Progress } from "../lib/server";
import { downloadNote } from "../lib/voiceLab";

export function InstallPlaceDialog(props: {
  item: InstallInfo;
  onClose: () => void;
  /** Opens the maker's official page. */
  onOpenPage: (id: string) => void;
  /** Re-checks this computer and returns where the app is now (null when unknown). */
  onVerify: (id: string) => Promise<string | null>;
  onOpenServer: () => void;
  /** Launcher look: Omnex's own installs go to the downloads queue instead of running in the dialog. */
  onQueue?: (base: string, remember: boolean, stoppable: boolean) => void;
}) {
  const { item } = props;
  const [info, setInfo] = useState<PlaceInfo | null>(null);
  const [base, setBase] = useState("");
  const [check, setCheck] = useState<PlaceCheck | null>(null);
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const mode = installMode(item.id, info);

  useEffect(() => {
    invoke<PlaceInfo>("installs_place_info", { id: item.id })
      .then((i) => {
        setInfo(i);
        setBase(i.base);
      })
      .catch((e) => setError(errorText(e)));
    closeRef.current?.focus();
  }, [item.id]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !busy && props.onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [busy, props]);

  useEffect(() => {
    if (!base.trim()) return setCheck(null);
    const t = window.setTimeout(() => {
      invoke<PlaceCheck>("installs_place_check", { id: item.id, base })
        .then(setCheck)
        .catch((e) => setCheck({ folder: null, error: errorText(e), free: null }));
    }, 250);
    return () => window.clearTimeout(t);
  }, [base, item.id]);

  const browse = async () => {
    try {
      const picked = await invoke<string | null>("installs_pick_folder");
      if (picked) setBase(picked);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(check?.folder ?? base);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy. Select the folder and press Ctrl+C.");
    }
  };
  const save = async () => {
    if (remember) await invoke("installs_place_save", { base });
  };

  const install = async () => {
    if (!check?.folder) return;
    if (mode === "omnex" && props.onQueue) return props.onQueue(base, remember, !!info?.downloadFrom);
    setBusy(true);
    setError(null);
    setResult(null);
    setProgress({ stage: "start", pct: 0, line: "Starting…" });
    try {
      if (mode === "omnex") {
        const ch = new Channel<Progress>();
        ch.onmessage = setProgress;
        await invoke<string>("installs_install", { id: item.id, base, remember, onProgress: ch });
      } else {
        await save();
        await server.install(item.id as "docker" | "tailscale", setProgress, base);
      }
      const found = await props.onVerify(item.id);
      setResult(whereItWent(check.folder, found));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const openPage = async () => {
    try {
      await save();
    } catch (e) {
      return setError(errorText(e));
    }
    props.onOpenPage(item.id);
  };

  const drive = check?.folder ? driveOf(check.folder, info?.drives ?? []) : driveOf(base, info?.drives ?? []);
  const warn = spaceWarning(check?.free ?? drive?.free ?? null, info?.sizeMb ?? null);
  const blocked = !check?.folder || busy;
  const licenseHint = item.id === "docker" && error?.includes("license");

  return (
    <div className="modal-backdrop" onClick={() => !busy && props.onClose()}>
      <div className="modal ins-place" role="dialog" aria-modal="true" aria-labelledby="ins-place-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="ins-place-title">Where should {item.name} go?</h2>
        {!info && !error && <p className="muted">Checking this computer's drives…</p>}
        {info && (
          <>
            <div className="ins-drives" role="radiogroup" aria-label="Drive">
              {info.drives.map((d) => (
                <button
                  key={d.mount}
                  type="button"
                  role="radio"
                  aria-checked={drive?.mount === d.mount}
                  className={`ins-drive ${drive?.mount === d.mount ? "on" : ""}`}
                  onClick={() => setBase(driveBase(d.mount, info.base))}
                  disabled={busy}
                >
                  <strong>{d.mount.replace(/\\$/, "")}</strong>
                  <span className="muted small">{d.name || (d.removable ? "Removable" : "Drive")}</span>
                  <span className="small">{formatBytes(d.free)} free of {formatBytes(d.total)}</span>
                </button>
              ))}
            </div>
            <label className="ins-label" htmlFor="ins-place-folder">Folder</label>
            <div className="row">
              <input id="ins-place-folder" className="input grow mono" value={base} onChange={(e) => setBase(e.target.value)} disabled={busy} spellCheck={false} />
              <button className="btn" onClick={() => void browse()} disabled={busy}>Browse…</button>
              {mode === "page" && <button className="btn" onClick={() => void copyPath()} disabled={!check?.folder}>{copied ? "Copied" : "Copy path"}</button>}
            </div>
            {check?.folder && <p className="small">Installs to <span className="mono">{check.folder}</span></p>}
            {check?.error && <div className="alert alert-warn">{check.error}</div>}
            <p className="muted small">
              {info.sizeMb ? `Needs ${formatSize(info.sizeMb)}. ` : ""}
              {drive ? `${drive.mount.replace(/\\$/, "")} has ${formatBytes(drive.free)} free.` : ""}
            </p>
            {warn && !check?.error && <div className="alert alert-warn">{warn}</div>}
            <label className="row small">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} disabled={busy} />
              Remember this folder for future installs on this computer{info.remembered ? " (replaces the one you saved)" : ""}
            </label>
            {info.downloadFrom ? (
              <p className="muted small">{downloadNote(info.downloadFrom)}</p>
            ) : mode === "page" ? (
              <p className="muted small">Omnex opens {item.name}'s official page. Pick this folder when its installer asks where to install.</p>
            ) : (
              <p className="muted small">
                {navigator.userAgent.includes("Mac")
                  ? "Omnex installs it with Homebrew, which uses its own folder on a Mac."
                  : `Omnex installs it with winget${info.wingetId ? ` (${info.wingetId})` : ""} into this folder. Installing accepts the app's license, and Windows may ask for permission. This app may still install to its own folder; Omnex checks afterwards and tells you where it went.`}
              </p>
            )}
            {progress && (busy || !result) && (
              <div className="ins-place-progress" aria-live="polite">
                <div className="install-bar" aria-hidden><i style={{ width: `${progress.pct ?? (busy ? 15 : 0)}%` }} /></div>
                <span className="muted small mono wrap">{progress.line}</span>
              </div>
            )}
            {result && <div className={`alert ${result.ok ? "alert-ok" : "alert-warn"}`} role="status">{result.text}</div>}
          </>
        )}
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
            {licenseHint && <> <button className="link-btn" onClick={props.onOpenServer}>Open Server → Docker</button></>}
          </div>
        )}
        <div className="modal-actions">
          <button ref={closeRef} className="btn" onClick={props.onClose} disabled={busy}>{result ? "Done" : "Cancel"}</button>
          {info && !result && (mode === "page" ? (
            <button className="btn btn-primary" onClick={() => void openPage()} disabled={!check?.folder}>Open the maker's page ↗</button>
          ) : (
            <button className="btn btn-primary" onClick={() => void install()} disabled={blocked || !!warn}>{busy ? "Installing…" : `Install ${item.name}`}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
