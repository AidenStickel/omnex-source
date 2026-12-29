// New PC setup (2026-12-26): one scan of everything Omnex needs or can use on this computer, in the
// recommended order, each Ready / Missing / Optional / Not running with one action; a pick for this PC's
// hardware; and Copy my setup. Logic: src/lib/pcSetup.ts (tested in tests/ui/pcSetup.test.mjs). Shared
// redesign parts only (page, st-hero, card, btn, badge, alert, modal), so every look keeps working.
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { errorText, NAVIGATE } from "../lib/api";
import {
  checklist, exportSetup, GROUPS, missingHere, nextSteps, parseSetup, recommendedBundle, STATE_WORD, summary, tierOf, TIERS,
  type Facts, type Hardware, type Row, type RowState, type SetupFile, type Status,
} from "../lib/pcSetup";
import { bundleRequest, INSTALLS_BUNDLE_KEY } from "../lib/setupHints";
import { INSTALLS_OPEN_KEY } from "../lib/voice/events";
import { useSettings } from "../lib/settings";
import "../pcsetup.css";

const SetupWizard = lazy(() => import("../components/SetupWizard"));
const PLATFORM: Facts["platform"] = navigator.userAgent.includes("Mac") ? "mac" : "windows";
const TONE: Record<RowState, string> = { ready: "tone-ok", missing: "tone-bad", optional: "tone-muted", off: "tone-warn", checking: "tone-muted" };

type Scan = { hardware: Hardware & { cores: number }; running: { label: string; port: number; models: string[] }[] };
type CamModel = { id: string; have: boolean; optional?: boolean };
type Svc = { key: string; running: boolean };
type Progress = { stage: string; pct: number | null; line: string };

const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));

export function PcSetupPage() {
  const { settings, set } = useSettings();
  const [facts, setFacts] = useState<Facts>({ platform: PLATFORM });
  const [cams, setCams] = useState<CamModel[]>([]);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [line, setLine] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wizard, setWizard] = useState(false);
  const [share, setShare] = useState(false);

  const scan = useCallback(async () => {
    setScanning(true);
    setError(null);
    setFacts({ platform: PLATFORM });
    // Each check is independent: one that fails shows as "can't tell" instead of stopping the scan.
    const [st, wz, cm, sv] = await Promise.allSettled([
      invoke<(Status & { id: string })[]>("installs_status"),
      invoke<Scan>("wizard_scan", { folder: null }),
      invoke<CamModel[]>("camera_models"),
      invoke<Svc[]>("running_services"),
    ]);
    // Optional models (face recognition, the bigger body models) download only when picked.
    const cam = cm.status === "fulfilled" ? cm.value.filter((c) => !c.optional) : [];
    setCams(cam);
    setFacts({
      platform: PLATFORM,
      status: st.status === "fulfilled" ? Object.fromEntries(st.value.map((s) => [s.id, s])) : {},
      hardware: wz.status === "fulfilled" ? wz.value.hardware : null,
      engines: wz.status === "fulfilled" ? wz.value.running : [],
      camera: cm.status === "fulfilled" ? { have: cam.filter((c) => c.have).length, total: cam.length } : null,
      speechRunning: sv.status === "fulfilled" ? sv.value.some((s) => s.key === "whisper-server" && s.running) : null,
    });
    if (st.status === "rejected") setError(`Couldn't check the installs: ${errorText(st.reason)}`);
    setScanning(false);
  }, []);
  useEffect(() => void scan(), [scan]);

  const rows = useMemo(() => checklist(facts), [facts]);
  const sum = summary(rows);
  const tier = tierOf(facts.hardware);
  const pick = TIERS[tier];
  const next = nextSteps(rows);

  const run = async (r: Row) => {
    const a = r.action;
    setNotice(null);
    setError(null);
    try {
      if (a.kind === "install" && a.target) {
        sessionStorage.setItem(INSTALLS_OPEN_KEY, a.target);
        return go("installs");
      }
      if (a.kind === "page" && a.target) return go(a.target);
      if (a.kind === "site" && a.target) return void (await invoke("installs_open", { id: a.target }));
      if (a.kind === "wizard") return setWizard(true);
      setBusy(r.part.id);
      if (a.kind === "npm" && a.target) {
        const ch = new Channel<Progress>();
        ch.onmessage = (p) => setLine((m) => ({ ...m, [r.part.id]: p.line }));
        await invoke("installs_install", { id: a.target, base: "", remember: false, onProgress: ch });
        setNotice(`${r.part.name} is installed.`);
      } else if (a.kind === "speech") {
        setNotice(await invoke<string>("speech_server_start"));
      } else if (a.kind === "camera") {
        for (const m of cams.filter((c) => !c.have)) {
          setLine((x) => ({ ...x, [r.part.id]: `Downloading ${m.id}…` }));
          await invoke("camera_model", { id: m.id });
        }
        setNotice("The camera models are downloaded and checked.");
      }
      await scan();
    } catch (e) {
      setError(`${r.part.name}: ${errorText(e)}`);
    } finally {
      setBusy(null);
      setLine((m) => ({ ...m, [r.part.id]: "" }));
    }
  };

  const installSet = () => {
    const b = recommendedBundle(tier);
    sessionStorage.setItem(INSTALLS_BUNDLE_KEY, bundleRequest(b.id, b.untick));
    go("installs");
  };

  const h = facts.hardware;
  const card = h === undefined ? "Checking…" : !h ? "Couldn't read" : h.unified ? `${h.gpu ?? "Apple silicon"} (shares RAM)` : h.gpu ? `${h.gpu}${h.vramMb ? `, ${(h.vramMb / 1024).toFixed(0)} GB` : ""}` : "None found";

  return (
    <div className="page pcs-page">
      <h1 className="ss-dup">New PC setup</h1>
      <p className="muted">Everything Omnex needs or can use on this computer, in the order to set it up. One scan checks it all; nothing installs until you press a button.</p>

      <section className="st-hero pcs-hero">
        <div className="st-hero-main">
          <span className="badge st-hero-chip">Recommended for this PC: {pick.title}</span>
          <h2 className="st-hero-title">{sum.pct}% of the recommended setup is ready</h2>
          <p className="st-hero-text muted">{pick.about} Home AI model: <b>{pick.model}</b> (the setup wizard picks the exact one).</p>
          <div className="row st-hero-actions">
            <button className="btn btn-primary" onClick={installSet} disabled={scanning}>Install the recommended set</button>
            <button className="btn" onClick={() => void scan()} disabled={scanning}>{scanning ? "Scanning…" : "Scan again"}</button>
            <button className="btn" onClick={() => setShare(true)}>Copy my setup</button>
          </div>
        </div>
        <div className="st-stats">
          <div className="st-stat"><span className="muted small">Graphics card</span><strong title={card}>{card}</strong></div>
          <div className="st-stat"><span className="muted small">RAM</span><strong>{h ? `${Math.round(h.ramBytes / 1024 ** 3)} GB` : "—"}</strong></div>
          <div className="st-stat"><span className="muted small">Ready</span><strong className="tone-ok">{sum.ready}</strong></div>
          <div className="st-stat"><span className="muted small">Missing</span><strong className={sum.missing ? "tone-bad" : ""}>{sum.missing}</strong></div>
        </div>
      </section>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {notice && <div className="alert alert-ok" role="status">{notice}</div>}
      {!scanning && next.length > 0 && (
        <div className="card pcs-next">
          <h3>Next steps</h3>
          <ol>{next.map((r) => <li key={r.part.id}><b>{r.part.name}</b> <span className="muted small">{STATE_WORD[r.state]}</span> {r.action.kind !== "none" && <button className="link-btn" onClick={() => void run(r)} disabled={!!busy}>{r.action.label}</button>}</li>)}</ol>
        </div>
      )}

      {GROUPS.map((g) => {
        const list = rows.filter((r) => r.part.group === g.id);
        if (!list.length) return null;
        return (
          <section key={g.id} className="card pcs-group">
            <div className="pcs-group-h"><h3>{g.title}</h3><span className="muted small">{g.about}</span></div>
            {list.map((r) => (
              <div key={r.part.id} className="pcs-row" data-state={r.state}>
                <span className={`badge pcs-state ${TONE[r.state]}`}>{STATE_WORD[r.state]}</span>
                <div className="pcs-text">
                  <b>{r.part.name}</b>{r.part.level === "required" && <span className="muted small"> · required</span>}{r.part.hostOnly && <span className="muted small"> · server PC only</span>}
                  <span className="muted small">{line[r.part.id] || r.part.why}</span>
                </div>
                {r.action.kind !== "none" && (
                  <button className={`btn btn-sm ${r.state === "missing" ? "btn-primary" : ""}`} onClick={() => void run(r)} disabled={!!busy || scanning}>
                    {busy === r.part.id ? "Working…" : r.action.label}
                  </button>
                )}
              </div>
            ))}
          </section>
        );
      })}
      <p className="muted small">Installs go through the Installs page and the Downloads bar; Omnex checks each download's size and SHA-256. Command-line agents install with npm from Omnex's own list. Graphics drivers open the maker's page.</p>

      {wizard && <Suspense fallback={null}><SetupWizard onClose={() => { setWizard(false); void scan(); }} /></Suspense>}
      {share && <ShareDialog rows={rows} settings={settings as unknown as Record<string, unknown>} onApply={(k, v) => set(k as never, v as never)} onRun={(r) => { setShare(false); void run(r); }} onClose={() => setShare(false)} />}
    </div>
  );
}

/** Copy my setup: export on the old PC, paste on the new one. Items and look settings only; never secrets. */
function ShareDialog(props: { rows: Row[]; settings: Record<string, unknown>; onApply: (k: string, v: unknown) => Promise<void>; onRun: (r: Row) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<SetupFile | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const made = useMemo(() => JSON.stringify(exportSetup(props.rows, props.settings, new Date(), PLATFORM), null, 2), [props.rows, props.settings]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(made);
      setMsg("Copied. Paste it into New PC setup → Copy my setup on the other PC.");
    } catch {
      setMsg("Couldn't copy. Select the text below and press Ctrl+C.");
    }
  };
  const read = () => {
    const r = parseSetup(text);
    if (r.ok) {
      setFile(r.file);
      setMsg(null);
    } else {
      setFile(null);
      setMsg(r.error);
    }
  };
  const apply = async () => {
    if (!file) return;
    for (const [k, v] of Object.entries(file.settings)) await props.onApply(k, v);
    setMsg(`Applied ${Object.keys(file.settings).length} look settings.`);
  };
  const missing = file ? missingHere(file, props.rows) : [];
  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <div className="modal pcs-share" role="dialog" aria-modal="true" aria-labelledby="pcs-share-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="pcs-share-t">Copy my setup</h2>
        <p className="muted small">Which apps and models are installed, plus your look and menu settings. It never includes keys, tokens, passwords, emails, server addresses or folders.</p>
        <h3>From this PC</h3>
        <textarea className="input mono pcs-json" readOnly value={made} aria-label="This PC's setup" />
        <div className="row"><button className="btn btn-primary" onClick={() => void copy()}>Copy</button></div>
        <h3>From your other PC</h3>
        <textarea className="input mono pcs-json" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the setup text from your other PC" aria-label="Paste a setup" />
        <div className="row"><button className="btn" onClick={read} disabled={!text.trim()}>Compare</button>{file && Object.keys(file.settings).length > 0 && <button className="btn" onClick={() => void apply()}>Apply its look settings</button>}</div>
        {msg && <div className="alert alert-warn" role="status">{msg}</div>}
        {file && (missing.length ? (
          <ul className="pcs-missing">{missing.map((r) => <li key={r.part.id}><b>{r.part.name}</b> {r.action.kind !== "none" && <button className="link-btn" onClick={() => props.onRun(r)}>{r.action.label}</button>}</li>)}</ul>
        ) : <p className="small tone-ok">This PC already has everything the other PC had.</p>)}
        <div className="modal-actions"><button className="btn" onClick={props.onClose}>Done</button></div>
      </div>
    </div>
  );
}
