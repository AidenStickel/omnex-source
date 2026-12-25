// Installs (Launcher look): Move to another drive. Only files Omnex downloaded can move; the backend
// copies them, checks every file, then removes the old copy (src-tauri/src/installs/place.rs installs_move).
import { useEffect, useRef, useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { errorText } from "../../lib/api";
import { driveBase, driveOf, formatBytes, type PlaceCheck, type PlaceInfo } from "../../lib/installPlace";
import { installActions } from "../../lib/voiceLab";
import type { Progress } from "../../lib/server";
import type { Item } from "../../lib/installsLauncher";
import { TextBar } from "./LauncherParts";

export function MoveDialog(props: { item: Item; from: string; onClose: () => void; onMoved: (msg: string) => void }) {
  const { item } = props;
  const [info, setInfo] = useState<PlaceInfo | null>(null);
  const [base, setBase] = useState("");
  const [check, setCheck] = useState<PlaceCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    invoke<PlaceInfo>("installs_place_info", { id: item.id })
      .then((i) => {
        setInfo(i);
        // Start on a different drive than the one it's on now.
        const here = driveOf(props.from, i.drives)?.mount;
        const other = i.drives.find((d) => d.mount !== here);
        setBase(other ? driveBase(other.mount, i.base) : i.base);
      })
      .catch((e) => setError(errorText(e)));
    closeRef.current?.focus();
  }, [item.id, props.from]);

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
  const move = async () => {
    setBusy(true);
    setError(null);
    setProgress({ stage: "start", pct: 0, line: "Starting…" });
    try {
      const ch = new Channel<Progress>();
      ch.onmessage = setProgress;
      props.onMoved(await installActions.move(item.id, base, ch));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const drive = driveOf(check?.folder ?? base, info?.drives ?? []);

  return (
    <div className="modal-backdrop" onClick={() => !busy && props.onClose()}>
      <div className="modal ins-place" role="dialog" aria-modal="true" aria-labelledby="ins-move-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="ins-move-title">Move {item.name} to another drive</h2>
        <p className="muted small">Now in <span className="mono">{props.from}</span></p>
        {info && (
          <div className="ins-drives" role="radiogroup" aria-label="Drive">
            {info.drives.map((d) => (
              <button key={d.mount} type="button" role="radio" aria-checked={drive?.mount === d.mount} className={`ins-drive ${drive?.mount === d.mount ? "on" : ""}`} onClick={() => setBase(driveBase(d.mount, info.base))} disabled={busy}>
                <strong>{d.mount.replace(/\\$/, "")}</strong>
                <span className="muted small">{d.name || (d.removable ? "Removable" : "Drive")}</span>
                <span className="small">{formatBytes(d.free)} free</span>
              </button>
            ))}
          </div>
        )}
        <label className="ins-label" htmlFor="ins-move-folder">Folder</label>
        <div className="row">
          <input id="ins-move-folder" className="input grow mono" value={base} onChange={(e) => setBase(e.target.value)} disabled={busy} spellCheck={false} />
          <button className="btn" onClick={() => void browse()} disabled={busy}>Browse…</button>
        </div>
        {check?.folder && <p className="small">Moves to <span className="mono">{check.folder}</span></p>}
        {check?.error && <div className="alert alert-warn">{check.error}</div>}
        <p className="muted small">Omnex copies the files, checks every one, then removes the old copy.</p>
        {progress && busy && (
          <div className="ins-prog">
            <TextBar pct={progress.pct ?? 0} width={24} />
            <span className="muted small">{progress.line}</span>
          </div>
        )}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button ref={closeRef} className="btn" onClick={props.onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" onClick={() => void move()} disabled={busy || !check?.folder}>{busy ? "Moving…" : "Move"}</button>
        </div>
      </div>
    </div>
  );
}
