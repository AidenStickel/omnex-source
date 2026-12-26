// Camera page → Settings, one category per sub-tab (Part 6): General (when the camera may be on, gesture sensitivity,
// GPU priority, Force off), Privacy & cloud (more than one person and opt-in face recognition, where pictures are
// processed), Companion reactions, Storage & models,
// Coming later. Tracking is TrackingPanel (with setups and the self-improver).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { FEATURE_LABEL, FEATURES, WHEN_CHOICES, WHEN_LABEL, WHERE_FEATURES, WHERE_LABEL, type CameraSettings, type Where } from "../../lib/camera/settings";
import type { CameraPlus } from "../../lib/camera/plus";
import type { SetPlus } from "./usePlus";
import { sizeText } from "../../lib/camera/files";
import { Check, errText, Panel, Row, Seg } from "./CamParts";
import { PeopleSettings } from "./PeopleSettings";

export interface SettingsProps {
  s: CameraSettings;
  set: (k: string, v: string | number | boolean) => Promise<void>;
  p: CameraPlus;
  setPlus: SetPlus;
}

export function GeneralSettings({ s, set }: SettingsProps) {
  return (
    <>
      <Panel title="When the camera may be on" right="a clear light shows whenever it is">
        <table className="cam-table">
          <thead>
            <tr>
              <th>Feature</th>
              <th>Camera may be on</th>
            </tr>
          </thead>
          <tbody>
            {FEATURES.map((f) => (
              <tr key={f}>
                <td>{FEATURE_LABEL[f]}</td>
                <td>
                  <select value={s.when[f]} onChange={(e) => void set(`when.${f}`, e.target.value)} aria-label={`${FEATURE_LABEL[f]}: camera may be on`}>
                    {WHEN_CHOICES[f].map((w) => (
                      <option key={w} value={w}>{WHEN_LABEL[w]}</option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="cam-muted">“Whenever Omnex runs” keeps watching while Omnex is minimized to the tray; closing Omnex turns the camera off. Where pictures are processed is under Privacy & cloud.</p>
      </Panel>
      <Panel title="Gestures and speed">
        <Row label="Gesture sensitivity" sub={s.sensitivity < 0.4 ? "Few false triggers: clear, briefly held gestures" : s.sensitivity > 0.7 ? "Quick: reacts to short gestures" : "Balanced"}>
          <input type="range" min={0} max={1} step={0.05} value={s.sensitivity} onChange={(e) => void set("sensitivity", Number(e.target.value))} aria-label="Gesture sensitivity" />
        </Row>
        <p className="cam-muted">Each gesture can have its own sensitivity in the Gestures tab.</p>
        <Row label="When the graphics card is busy">
          <Seg label="GPU priority" value={s.gpu} onChange={(v) => void set("gpu", v)} options={[["voice", "Voice first, camera adapts"], ["camera", "Camera first"]]} />
        </Row>
      </Panel>
      <Panel title="Force camera off">
        <p className="cam-muted">“Force camera off” at the top stops the camera and all tracking (presence, gestures, recording, calls) right now. It stays off, even after a restart, until you press “Turn camera on”.</p>
      </Panel>
    </>
  );
}

export function PrivacySettings({ s, set, p, setPlus }: SettingsProps) {
  const anyCloud = WHERE_FEATURES.some((f) => s.where[f] !== "local");
  return (
    <>
    <PeopleSettings />
    <Panel title="Where pictures are processed" right="local first">
      <table className="cam-table">
        <thead>
          <tr>
            <th>Feature</th>
            <th>Pictures processed</th>
          </tr>
        </thead>
        <tbody>
          {FEATURES.map((f) => (
            <tr key={f}>
              <td>{FEATURE_LABEL[f]}</td>
              <td>
                {WHERE_FEATURES.includes(f) ? (
                  <select value={s.where[f]} onChange={(e) => void set(`where.${f}`, e.target.value as Where)} aria-label={`${FEATURE_LABEL[f]}: where`}>
                    {(Object.keys(WHERE_LABEL) as Where[]).map((w) => (
                      <option key={w} value={w}>{WHERE_LABEL[w]}</option>
                    ))}
                  </select>
                ) : (
                  <span className="cam-muted">On this PC</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="cam-muted">Local is always first. For Sees you, Gestures and Expressions, “Cloud allowed” lets a cloud AI double-check an unsure reading, at most every 30 seconds. Show-and-ask, Scanning and Recording ask the local model first: “Local + cloud when I ask” offers a cloud button, and “Cloud allowed” uses the cloud by itself when the local model can't answer. Camera games always run on this PC. No face recognition unless you set it up under More than one person: otherwise only “a person is there”.</p>
      {anyCloud && (
        <Row label="Cloud model for the camera" sub="Empty = your default chat model (it must be a cloud model)">
          <input className="input" value={p.cloudModel} onChange={(e) => setPlus("cloudModel", e.target.value)} placeholder="provider::model" aria-label="Cloud model for the camera" />
        </Row>
      )}
    </Panel>
    </>
  );
}

export function ReactionSettings({ s, set }: SettingsProps) {
  return (
    <Panel title="How the companion reacts">
      <Check on={s.greet} label="Greet me when I sit down" onChange={(v) => void set("greet", v)} />
      <Check on={s.mirror} label="Mirror me (wave back, smile back)" onChange={(v) => void set("mirror", v)} />
      <Check on={s.noticeHeld} label="Notice when I hold something up" onChange={(v) => void set("noticeHeld", v)} />
      <Row label="Show-and-ask answers">
        <Seg label="Show-and-ask answers" value={s.detail} onChange={(v) => void set("detail", v)} options={[["short", "Short + “Want details?”"], ["full", "Full explanation"]]} />
      </Row>
      <p className="cam-muted">Face reactions (speaking, how often, long moods) are in the Face & body tab.</p>
    </Panel>
  );
}

interface ModelRow {
  id: string;
  name: string;
  purpose: string;
  bytes: number;
  have: boolean;
  folder: string;
  optional?: boolean;
}

export function StorageSettings({ s, p }: SettingsProps) {
  const [models, setModels] = useState<ModelRow[]>([]);
  const [folder, setFolder] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => {
    void invoke<ModelRow[]>("camera_models").then(setModels).catch(() => {});
    void invoke<{ path: string }>("camera_folder").then((f) => setFolder(f.path)).catch(() => {});
  };
  useEffect(load, []);
  const pick = async (reset = false) => {
    try {
      const r = await invoke<string | null>("camera_folder_pick", { reset });
      if (r) setFolder(r);
    } catch (e) {
      setMsg(errText(e));
    }
  };
  const getModels = async () => {
    setBusy(true);
    setMsg("Downloading the vision models (about 26 MB, once)…");
    try {
      const { poseModelFor } = await import("../../lib/camera/plus");
      await (await import("../../lib/camera/vision")).warmUp(s.gpu === "camera" ? "GPU" : "CPU", true, p.poseRun !== "off", true, poseModelFor(p.poseModel, navigator.hardwareConcurrency || 4, false));
      setMsg("The vision models are ready. They run on this PC.");
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
      load();
    }
  };
  return (
    <Panel title="Folder and models">
      <Row label="Recordings and photos" sub={folder}>
        <button className="btn" onClick={() => void pick()}>Change…</button>
        <button className="link-btn" onClick={() => void pick(true)}>Videos\Omnex</button>
      </Row>
      <p className="cam-muted">Never synced. Listed in the Library.</p>
      {models.map((m) => (
        <Row key={m.id} label={m.name} sub={m.purpose}>
          <span className="cam-muted">{m.have ? "Ready" : m.optional ? `Optional, ${sizeText(m.bytes)} when picked` : `${sizeText(m.bytes)} to download`}</span>
        </Row>
      ))}
      <div className="cam-row">
        <button className="btn" disabled={busy} onClick={() => void getModels()}>{models.length && models.every((m) => m.have || m.optional) ? "Check the vision models" : "Get the vision models"}</button>
        {models[0] && <span className="cam-muted" title={models[0].folder}>Saved in {models[0].folder}</span>}
      </div>
      {msg && <p className="cam-muted" role="status">{msg}</p>}
    </Panel>
  );
}

export function ComingLater() {
  return (
    <Panel title="Coming later">
      <p className="cam-muted"><b>Phone as a camera:</b> the Omnex phone app's link sends photos to chat but can't stream video yet; live phone camera support needs that stream first.</p>
      <p className="cam-muted"><b>Omnex as a camera in Discord or Zoom:</b> Windows needs a camera driver for that, and Omnex doesn't install one. Use Scan & record → Call → Studio view with OBS: add a Window Capture of Omnex and press Start Virtual Camera.</p>
    </Panel>
  );
}
