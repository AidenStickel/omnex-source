// Companion page, the Guardian card's "All settings": health limits and the temperature source, the allow-to-close
// list, security (startup items with "Looks fine", new programs, sign-ins, someone at the PC), away (minutes,
// "Guard the PC now") and the Guardian's log. Loaded lazily with the Companion page.
import { useCallback, useEffect, useState } from "react";
import { askYes } from "../../lib/ask";
import { guardianApi } from "../../lib/argus/guardian/api";
import { itemLine } from "../../lib/argus/guardian/security";
import { pcLine } from "../../lib/argus/guardian/summary";
import type { LogEntry, Signins, StartupReport } from "../../lib/argus/guardian/types";
import { Check, Row, Toggle } from "../companion/HomeParts";
import { Sel } from "../companion/p2/P2Parts";
import { Hogs, useGuardian, useHealth } from "./GuardianCard";

const pct = (xs: number[]): [number, string][] => xs.map((x) => [x, `${x}%`]);
const deg = (xs: number[]): [number, string][] => xs.map((x) => [x, `${x}°C`]);
const when = (at: number) => new Date(at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function Security() {
  const [rep, setRep] = useState<StartupReport | null>(null);
  const [si, setSi] = useState<Signins | null>(null);
  const [busy, setBusy] = useState(false);
  const check = useCallback(async () => {
    setBusy(true);
    const [r, s] = await Promise.all([guardianApi.startup().catch(() => null), guardianApi.signins(24).catch(() => null)]);
    setRep(r);
    setSi(s);
    setBusy(false);
  }, []);
  const trust = async (keys: string[], all = false) => {
    await guardianApi.trust(keys, all).catch(() => 0);
    await check();
  };
  return (
    <>
      <button className="btn btn-sm" disabled={busy} onClick={() => void check()}>{busy ? "Checking…" : "Check now"}</button>
      {rep?.note && <p className="muted small">{rep.note}</p>}
      {rep && rep.first && <p className="muted small">Saved your {rep.total} startup items as the baseline. New ones will show here.</p>}
      {rep && !rep.first && !rep.pending.length && <p className="muted small">No new startup items ({rep.total} checked).</p>}
      {rep && rep.pending.length > 0 && (
        <>
          {rep.pending.map((i) => (
            <Row key={i.key} label={itemLine(i).replace(/^New /, "")} sub={i.path || i.command}>
              <button className="btn btn-sm" onClick={() => void trust([i.key])}>Looks fine</button>
            </Row>
          ))}
          {rep.pending.length > 1 && <button className="btn btn-sm" onClick={() => void trust([], true)}>All look fine</button>}
        </>
      )}
      {si && <p className="muted small">{si.access === "ok" ? (si.failed.length ? `${si.failed.length} failed Windows sign-in${si.failed.length === 1 ? "" : "s"} in the last day (the last ${when(si.failed[0].at)}, ${si.failed[0].kind}).` : "No failed Windows sign-ins in the last day.") : si.access === "denied" ? "Failed sign-ins can only be read when Omnex runs as administrator." : "Sign-in checks work on Windows."}</p>}
    </>
  );
}

function Log() {
  const [log, setLog] = useState<LogEntry[]>([]);
  const read = useCallback(() => void guardianApi.log(30).then(setLog).catch(() => {}), []);
  useEffect(read, [read]);
  return (
    <>
      {log.length ? (
        <ul className="g-log small">
          {log.map((e) => <li key={e.id} className={`g-${e.level}`}><span className="muted">{when(e.at)}</span> {e.text}</li>)}
        </ul>
      ) : <p className="muted small">Nothing logged yet.</p>}
      {log.length > 0 && <button className="btn btn-sm" onClick={() => void askYes("Clear the Guardian's log? This can't be undone.").then((y) => y && guardianApi.logClear().then(read))}>Clear log</button>}
    </>
  );
}

function Away() {
  const [msg, setMsg] = useState("");
  const guard = (on: boolean) => void import("../../lib/argus/guardian/watch").then((w) => w.setGuard(on)).then(setMsg).catch(() => {});
  return (
    <span>
      <button className="btn btn-sm" onClick={() => guard(true)}>Guard the PC now</button>
      <button className="btn btn-sm" onClick={() => guard(false)}>Stop guarding</button>
      {msg && <small className="muted" role="status"> {msg}</small>}
    </span>
  );
}

export function GuardianFull() {
  const { cfg, set } = useGuardian();
  const [h, read] = useHealth();
  return (
    <>
      <Row label="Guardian"><Toggle on={cfg.on} onChange={(v) => set("on", v)} label="Guardian" /></Row>
      <h4>Health</h4>
      <p className="small">{h ? pcLine(h) : "Reading the PC…"}</p>
      {h?.tempNote && <p className="muted small">{h.tempNote}</p>}
      {h?.tempSource && <p className="muted small">Temperatures from {h.tempSource}.</p>}
      <Check on={cfg.health} label="Watch temperatures, graphics memory, RAM and disk" onChange={(v) => set("health", v)} />
      <Row label="Graphics memory full at"><Sel label="Graphics memory full at" value={cfg.gpuMemPct} onChange={(v) => set("gpuMemPct", v)} options={pct([80, 85, 90, 95])} /></Row>
      <Row label="Graphics card too hot at"><Sel label="Graphics card too hot at" value={cfg.gpuTempC} onChange={(v) => set("gpuTempC", v)} options={deg([75, 80, 85, 90, 95])} /></Row>
      <Row label="Processor too hot at"><Sel label="Processor too hot at" value={cfg.cpuTempC} onChange={(v) => set("cpuTempC", v)} options={deg([80, 85, 90, 95])} /></Row>
      <Row label="RAM full at"><Sel label="RAM full at" value={cfg.ramPct} onChange={(v) => set("ramPct", v)} options={pct([80, 85, 90, 95])} /></Row>
      <Row label="Low disk space under"><Sel label="Low disk space under" value={cfg.diskFreeGb} onChange={(v) => set("diskFreeGb", v)} options={[[5, "5 GB"], [10, "10 GB"], [20, "20 GB"], [50, "50 GB"]]} /></Row>
      <Row label="A hog holds" sub="Graphics memory, per program"><Sel label="A hog holds" value={cfg.hogMb} onChange={(v) => set("hogMb", v)} options={[[500, "500 MB"], [1000, "1 GB"], [1500, "1.5 GB"], [2000, "2 GB"], [3000, "3 GB"]]} /></Row>
      <h4>Hogs</h4>
      <Hogs h={h} cfg={cfg} set={set} onDone={read} />
      <p className="muted small">Argus closes a program only after you say yes, unless it's on this list. Windows, the home AI and Omnex are never closed.</p>
      {cfg.allowClose.length ? cfg.allowClose.map((n) => (
        <Row key={n} label={n} sub="May close without asking"><button className="btn btn-sm" onClick={() => set("allowClose", cfg.allowClose.filter((x) => x !== n))}>Remove</button></Row>
      )) : <p className="muted small">No programs may be closed without asking.</p>}
      <h4>Gaming</h4>
      <Check on={cfg.gaming} label="While a game runs, warn about heat, full graphics memory and new hogs" onChange={(v) => set("gaming", v)} />
      <h4>Security</h4>
      <Check on={cfg.security} label="Security checks" onChange={(v) => set("security", v)} />
      <Check on={cfg.startup} label="New startup items (Run keys, Startup folder, services, scheduled tasks)" onChange={(v) => set("startup", v)} />
      <Check on={cfg.newPrograms} label="Programs that aren't signed starting for the first time" onChange={(v) => set("newPrograms", v)} />
      <Check on={cfg.signins} label="Failed Windows sign-ins" onChange={(v) => set("signins", v)} />
      <Check on={cfg.watchPresence} label="Someone at the PC while I'm away (camera, on this PC only)" onChange={(v) => set("watchPresence", v)} />
      <Security />
      <h4>Away</h4>
      <Check on={cfg.away} label="Save things while I'm away and brief me when I'm back" onChange={(v) => set("away", v)} />
      <Row label="Away after" sub="No keys or mouse"><Sel label="Away after" value={cfg.awayMins} onChange={(v) => set("awayMins", v)} options={[[5, "5 min"], [10, "10 min"], [15, "15 min"], [30, "30 min"], [60, "1 hour"]]} /></Row>
      <Away />
      <h4>Log</h4>
      <Log />
    </>
  );
}
