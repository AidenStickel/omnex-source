// One-press local AI setup (spec docs/superpowers/specs/2026-12-27-one-press-local-ai.md): reads this PC, shows the
// best model per feature with strengths, weaknesses and how it fits, then installs and sets everything up on a yes.
// Lazy: the Local AI Center loads this only when the button is pressed (or the voice asks).
import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { errorText } from "../../lib/api";
import { announceChange } from "../../lib/modelSlotsApi";
import { ONEPRESS_EVENT, onePress } from "../../lib/onepress/api";
import type { FeatureKey, Run, ScanAnswer, Settings } from "../../lib/onepress/types";
import { budgetChoices, choicesFor, gb, hasWork, overBudget, summary, toggle } from "../../lib/onepress/view";
import { History, ItemRow, RunView, SettingsBox, SpecsCard } from "./OnePressParts";

export default function OnePressPanel({ onClose, autoScan = true, from = "button" }: { onClose: () => void; autoScan?: boolean; from?: string }) {
  const [data, setData] = useState<ScanAnswer | null>(null);
  const [scanning, setScanning] = useState(false);
  const [off, setOff] = useState<FeatureKey[]>([]);
  const [budgetGb, setBudgetGb] = useState<number | null>(null);
  const [drive, setDrive] = useState<string | null>(null);
  const [del, setDel] = useState<string[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [history, setHistory] = useState<Run[]>([]);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const started = useRef(false);

  const scan = useCallback(async (online: boolean) => {
    setScanning(true);
    setError("");
    try {
      const d = await onePress.scan(online, choicesFor(off, budgetGb, drive, [], null));
      setData(d);
      if (d.run) setRun(d.run);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setScanning(false);
    }
  }, [off, budgetGb, drive]);

  // The first press scans straight away (that's the button's promise); a running setup shows its progress.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void onePress.status().then((s) => { if (s.run) setRun(s.run); }).catch(() => {});
    void onePress.history().then(setHistory).catch(() => {});
    if (autoScan) void scan(true);
  }, [autoScan, scan]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    void listen<Run>(ONEPRESS_EVENT, (e) => {
      setRun(e.payload);
      if (e.payload.status !== "running") {
        announceChange();
        void onePress.history().then(setHistory).catch(() => {});
      }
    }).then((u) => { stop = u; });
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { stop?.(); window.clearInterval(t); };
  }, []);

  const replan = async (nextOff: FeatureKey[], nextBudget: number | null, nextDrive: string | null) => {
    setOff(nextOff); setBudgetGb(nextBudget); setDrive(nextDrive);
    try {
      setData(await onePress.plan(choicesFor(nextOff, nextBudget, nextDrive, del, data?.plan ?? null)));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const install = async () => {
    if (!data) return;
    setError("");
    try {
      await onePress.install(choicesFor(off, budgetGb, drive, del, data.plan), from);
      const s = await onePress.status();
      if (s.run) setRun(s.run);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const saveSettings = async (s: Settings) => {
    try {
      const saved = await onePress.settings(s);
      setData((d) => (d ? { ...d, settings: saved } : d));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const answerUpgrade = async (yes: boolean) => {
    try {
      await onePress.upgrade(yes);
      setData((d) => (d ? { ...d, monthly: { ...d.monthly, pending: [] } } : d));
      if (yes) {
        const s = await onePress.status();
        if (s.run) setRun(s.run);
      }
    } catch (e) {
      setError(errorText(e));
    }
  };

  const busy = run?.status === "running";
  const plan = data?.plan;
  const freeOnDrive = data?.specs.drives.find((d) => d.mount === (drive ?? plan?.drive))?.freeMb ?? 0;

  return <section className="card onepress-panel" aria-label="Best models for this PC">
    <div className="row"><h2 className="grow">Best models for this PC</h2>
      <button className="btn" disabled={scanning || busy} onClick={() => void scan(true)}>Scan again</button>
      <button className="btn" onClick={onClose} aria-label="Close">Close</button></div>
    {scanning && <p role="status" className="mono small">[####----------------] Reading this PC and checking Ollama and Hugging Face for newer models…</p>}
    {error && <div className="alert alert-error" role="alert">{error}</div>}
    {data && data.monthly.pending.length > 0 && <div className="alert alert-warn" role="alert">
      <strong>Better models are available</strong>
      <ul className="small">{data.monthly.pending.map((u) => <li key={u.to + (u.feature ?? "")}>{u.text}</li>)}</ul>
      <div className="row"><button className="btn btn-primary" disabled={busy} onClick={() => void answerUpgrade(true)}>Upgrade</button><button className="btn" onClick={() => void answerUpgrade(false)}>Not now</button></div>
    </div>}
    {run && (busy || run.doneAt > 0) && <RunView run={run} now={now} />}
    {data && plan && <>
      <SpecsCard specs={data.specs} />
      <p className="muted small">{data.online.status === "skipped" ? "Offline: using the built-in list" : data.online.status === "failed" ? "The online check didn't answer: using the built-in list" : `Checked Ollama and Hugging Face${data.online.found.length ? `: ${data.online.found.length} newer model${data.online.found.length === 1 ? "" : "s"} found` : ": nothing newer"}`} (built-in list v{data.curatedVersion}, {data.curatedUpdated}). {plan.card}.</p>
      {data.online.notes.map((n) => <p className="muted small" key={n}>{n}</p>)}
      <section className="card"><h3>The plan</h3>
        <p className="small">{summary(plan)}</p>
        {plan.items.map((i) => <ItemRow key={i.feature} item={i} disabled={busy} onToggle={() => void replan(toggle(off, i.feature), budgetGb, drive)} />)}
      </section>
      <section className="card"><h3>Where files go</h3>
        <div className="row wrap">
          <label>Drive for new files<select value={drive ?? plan.drive} disabled={busy} onChange={(e) => void replan(off, budgetGb, e.target.value)}>
            {data.specs.drives.map((d) => <option key={d.mount} value={d.mount}>{d.mount} ({gb(d.freeMb)} free)</option>)}
          </select></label>
          <label>Size budget<select value={budgetGb ?? ""} disabled={busy} onChange={(e) => void replan(off, e.target.value ? Number(e.target.value) : null, drive)}>
            <option value="">{gb(plan.budgetMb)} (default)</option>
            {budgetChoices(freeOnDrive).map((g) => <option key={g} value={g}>{g} GB</option>)}
          </select></label>
        </div>
        <ul className="small">{plan.dests.filter((d) => d.needMb > 0 || d.key === "ollama").map((d) => <li key={d.key}>{d.what}: {d.folder} · {d.needMb ? `${gb(d.needMb)} of ${gb(d.freeMb)} free` : `${gb(d.freeMb)} free`}{d.ok ? "" : " · not enough room"}</li>)}</ul>
        {plan.notes.map((n) => <div className="alert alert-warn" key={n}>{n}</div>)}
      </section>
      {plan.deletable.length > 0 && <section className="card"><h3>Old models</h3>
        <p className="muted small">These stop being used. Nothing is deleted unless you tick it.</p>
        {plan.deletable.map((d) => <label className="row" key={d.tag}><input type="checkbox" disabled={busy} checked={del.includes(d.tag)} onChange={() => setDel((x) => (x.includes(d.tag) ? x.filter((t) => t !== d.tag) : [...x, d.tag]))} /> Delete {d.tag} (frees {gb(d.sizeMb)}; was the {d.was.toLowerCase()})</label>)}
      </section>}
      <div className="row">
        <button className="btn btn-primary" disabled={busy || scanning || !hasWork(plan) || overBudget(plan)} onClick={() => void install()}>{busy ? "Setting up…" : "Install and set up"}</button>
        <span className="muted small">{!hasWork(plan) ? "Everything already uses the best fit." : overBudget(plan) ? "Raise the budget, pick another drive or untick something." : "Fully automatic: downloads, settings, then a real speed and logic test."}</span>
      </div>
      <SettingsBox settings={data.settings} drives={data.specs.drives} onSave={(s) => void saveSettings(s)} />
    </>}
    <History runs={history} />
  </section>;
}
