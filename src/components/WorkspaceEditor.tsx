// 5.7.1: edit the workspace card in the menu: its name, initials and photo. Stored as settings
// (workspace.name / workspace.initials / workspace.photo) so they sync to your other computers.
// Empty values fall back to your Omnex account (name and photo) as before.
import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, errorText } from "../lib/api";
import { fileToDataUrl } from "../lib/account";

export const WORKSPACE_CHANGED = "omnex:workspace-changed";
const KEYS = { name: "workspace.name", initials: "workspace.initials", photo: "workspace.photo" } as const;
export interface WorkspaceLook { name: string; initials: string; photo: string }
const EMPTY: WorkspaceLook = { name: "", initials: "", photo: "" };

/** The saved workspace name, initials and photo (empty strings when not set). */
export function useWorkspaceLook(): WorkspaceLook {
  const [look, setLook] = useState<WorkspaceLook>(EMPTY);
  useEffect(() => {
    const load = () =>
      void api
        .settingsAll()
        .then((s) => setLook({ name: s[KEYS.name] ?? "", initials: s[KEYS.initials] ?? "", photo: s[KEYS.photo] ?? "" }))
        .catch(() => {});
    load();
    window.addEventListener(WORKSPACE_CHANGED, load);
    const un = listen("omnex://settings-changed", load);
    return () => {
      window.removeEventListener(WORKSPACE_CHANGED, load);
      void un.then((f) => f()).catch(() => {});
    };
  }, []);
  return look;
}

/** Shrink a picked image to a 160 px square (center crop) so it stays small enough to sync. */
function squarePhoto(file: File): Promise<string> {
  // 5.12 (CORE-23): a data: URL, because the installed app's CSP blocks blob: images.
  return fileToDataUrl(file).then(
    (url) =>
      new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const side = Math.min(img.naturalWidth, img.naturalHeight);
          const c = document.createElement("canvas");
          c.width = c.height = 160;
          const g = c.getContext("2d");
          if (!g) return reject(new Error("Could not read the image."));
          g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 160, 160);
          resolve(c.toDataURL("image/jpeg", 0.86));
        };
        img.onerror = () => reject(new Error("That file isn't an image Omnex can read."));
        img.src = url;
      }),
  );
}

export function WorkspaceEditor(props: { look: WorkspaceLook; fallbackName: string; fallbackPhoto?: string | null; onClose: () => void }) {
  const [name, setName] = useState(props.look.name);
  const [initials, setInitials] = useState(props.look.initials);
  const [photo, setPhoto] = useState(props.look.photo);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [props]);

  const shownName = name.trim() || props.fallbackName;
  const shownPhoto = photo || props.fallbackPhoto || "";
  const shownInitials = (initials.trim() || shownName.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2) || "O").toUpperCase();

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    try { setPhoto(await squarePhoto(f)); } catch (e) { setErr(errorText(e)); }
  };
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await api.settingsSet(KEYS.name, name.trim().slice(0, 40));
      await api.settingsSet(KEYS.initials, initials.trim().slice(0, 2));
      await api.settingsSet(KEYS.photo, photo);
      window.dispatchEvent(new Event(WORKSPACE_CHANGED));
      props.onClose();
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };

  return (
    <div className="modal-backdrop" onMouseDown={props.onClose}>
      <div className="modal ws-edit" role="dialog" aria-modal="true" aria-labelledby="ws-edit-title" onMouseDown={(e) => e.stopPropagation()}>
        <h2 id="ws-edit-title">Edit workspace</h2>
        <p className="muted small">How your workspace shows at the top of the menu. Synced to your other computers.</p>
        <div className="ws-edit-row">
          <button className="ws-edit-photo" onClick={() => file.current?.click()} title="Choose a photo" aria-label="Choose a photo">
            {shownPhoto ? <img src={shownPhoto} alt="" /> : <span>{shownInitials}</span>}
          </button>
          <div className="ws-edit-photo-actions">
            <button className="btn btn-sm" onClick={() => file.current?.click()}>Choose photo…</button>
            {photo && <button className="btn btn-sm btn-ghost" onClick={() => setPhoto("")}>{props.fallbackPhoto ? "Use account photo" : "Remove photo"}</button>}
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        </div>
        <label className="ws-edit-field">
          <span>Workspace name</span>
          <input ref={first} className="input" value={name} maxLength={40} placeholder={props.fallbackName} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save()} />
        </label>
        <label className="ws-edit-field">
          <span>Initials <small className="muted">shown when there's no photo</small></span>
          <input className="input" value={initials} maxLength={2} placeholder={shownInitials} onChange={(e) => setInitials(e.target.value)} style={{ maxWidth: 90 }} />
        </label>
        {err && <p className="small tone-warn">{err}</p>}
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={() => { setName(""); setInitials(""); setPhoto(""); }} title="Go back to your account name and photo">Reset</button>
          <span className="grow" />
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>Save</button>
        </div>
      </div>
    </div>
  );
}
