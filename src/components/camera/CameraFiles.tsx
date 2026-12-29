// Camera recordings, photos and scans in the camera folder (Camera page → Record, and the Library).
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listing, sizeText, type CamFile } from "../../lib/camera/files";
import { errText } from "./CamParts";
import "../../camera.css";

const KIND: Record<string, string> = { clip: "Clip", photo: "Photo", scan: "Scan", captions: "Captions" };

export function useCameraFiles(tick = 0) {
  const [files, setFiles] = useState<(CamFile & { captions?: string })[]>([]);
  const [folder, setFolder] = useState("");
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try {
      const [f, d] = await Promise.all([invoke<CamFile[]>("camera_files"), invoke<{ path: string }>("camera_folder")]);
      setFiles(listing(f));
      setFolder(d.path);
      setErr("");
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  useEffect(() => void load(), [load, tick]);
  return { files, folder, err, reload: load };
}

export function CameraFiles(props: { tick?: number; max?: number }) {
  const { files, folder, err, reload } = useCameraFiles(props.tick);
  const open = (name?: string, reveal = false) => void invoke("camera_open", { name: name ?? null, reveal }).catch(() => {});
  const shown = files.slice(0, props.max ?? 50);
  return (
    <div>
      <div className="cam-row" style={{ marginBottom: 6 }}>
        <span className="cam-muted" style={{ flex: 1 }} title={folder}>
          {folder ? `Saved in ${folder}` : ""}
        </span>
        <button className="link-btn" onClick={() => open()}>Open folder</button>
        <button className="link-btn" onClick={() => void reload()}>Refresh</button>
      </div>
      {err && <p className="cam-err">{err}</p>}
      {!shown.length && !err && <p className="cam-muted">No recordings, photos or scans yet.</p>}
      <ul className="cam-files">
        {shown.map((f) => (
          <li key={f.path}>
            <span className="k">{KIND[f.kind] ?? f.kind}</span>
            <span className="n" title={f.name}>
              {f.name}
              {f.captions ? " + captions" : ""}
            </span>
            <span className="cam-muted">{sizeText(f.bytes)}</span>
            <button className="link-btn" onClick={() => open(f.name)}>Open</button>
            <button className="link-btn" onClick={() => open(f.name, true)}>Show</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The Library's shelf for camera files: recordings, photos and scans (never synced). */
export function CameraShelf() {
  return (
    <section className="cam-panel" aria-label="Camera recordings" style={{ marginTop: 16 }}>
      <div className="cam-ph">
        <span>Camera recordings, photos and scans</span>
        <span className="r">on this PC only</span>
      </div>
      <div className="cam-pb">
        <CameraFiles max={12} />
      </div>
    </section>
  );
}
