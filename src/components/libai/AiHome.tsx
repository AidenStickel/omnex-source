// AI hub (Pill Tabs phase 2, P2-D; example: docs/overhaul-looks/preview/r2-cs-a.js "ai"): the Local AI Center opens
// with the one-press "Best models for this PC" soft hero (this PC, the five steps, what the last run set up), then
// "Your models" (job, speed and logic from the last test) beside "Who answers" and the cloud AIs.
import { useEffect, useState } from "react";
import { api, center, NAVIGATE, type ProviderStatus, type ProviderUsage } from "../../lib/api";
import { MULTI_KEYS } from "../../lib/multi";
import { onePress } from "../../lib/onepress/api";
import type { Run } from "../../lib/onepress/types";
import { cloudRows, FEATURE_LABEL, FLOW, flowAt, localShare, modelRows } from "../../lib/aiHome";
import { whenLabel } from "../../lib/libHome";
import { LaIcon, Meter, Panel } from "./ui";

type ModelIn = Parameters<typeof modelRows>[0][number];
type Hardware = { cpu: string; cores: number; totalRam: number } | null;

const STEP: Record<string, string> = { done: "Installed", swapped: "Swapped", skipped: "Skipped", failed: "Failed", working: "Working", waiting: "Waiting" };
const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));

export function AiHome(props: { models: ModelIn[]; hardware: Hardware; onOnePress: (from: string) => void; onTune: () => void }) {
  const [run, setRun] = useState<Run | null>(null);
  const [meter, setMeter] = useState<ProviderUsage[]>([]);
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [localFirst, setLocalFirst] = useState<boolean | null>(null);

  useEffect(() => {
    void onePress.status().then((s) => s.run ?? onePress.history().then((h) => h[0] ?? null)).then(setRun).catch(() => {});
    void center.usageMeter().then((u) => setMeter(Array.isArray(u) ? u : [])).catch(() => {});
    void api.providerStatusList().then(setProviders).catch(() => {});
    void api.settingsAll().then((s) => setLocalFirst(s[MULTI_KEYS.localFirst] === "1")).catch(() => {});
  }, []);

  const pickLocal = (on: boolean) => {
    setLocalFirst(on);
    void api.settingsSet(MULTI_KEYS.localFirst, on ? "1" : "0").catch(() => setLocalFirst(!on));
  };
  const at = flowAt(run);
  const set = (run?.steps ?? []).filter((s) => s.feature).slice(0, 3);
  const rows = modelRows(props.models, run);
  const share = localShare(meter);
  const clouds = cloudRows(providers, meter).slice(0, 3);
  const hw = props.hardware;
  const specs: [string, string, string][] = [
    ...(hw ? ([["cpu", "CPU", hw.cpu.replace(/\s+\d+-Core Processor$/i, "")], ["ram", "RAM", `${Math.round(hw.totalRam / 1024 ** 3)} GB`]] as [string, string, string][]) : []),
    ["disk", "Models", `${props.models.length} on this PC`],
    ...(run?.doneAt ? ([["clock", "Last setup", whenLabel(run.doneAt)]] as [string, string, string][]) : []),
  ];

  return (
    <div className="la-ai">
      <section className="px-soft la-best" aria-label="Best models for this PC">
        <div className="la-bl">
          <small className="la-kick">One press · local AI</small>
          <h3>Best models for this PC</h3>
          <p>One press checks this PC, picks the smartest and fastest models that fit, tests them and sets up every local AI feature.</p>
          <div className="la-specs">{specs.map(([ic, k, v]) => <span key={k}><LaIcon n={ic} s={14} /><small>{k}</small><b>{v}</b></span>)}</div>
          <div className="la-acts">
            <button className="btn btn-primary" onClick={() => props.onOnePress("button")}><LaIcon n="sparkle" s={14} /> Find the best models for this PC</button>
            <button className="btn" onClick={() => props.onOnePress("button")} title="Pick the drive for new models and how much room they may use">Drive and budget</button>
          </div>
          <small className="muted">Checks once a month and asks before it changes anything.{run?.doneAt ? ` Last setup ${whenLabel(run.doneAt)}.` : ""}</small>
        </div>
        <div className="la-br">
          <div className="la-flow" aria-label={`${at} of ${FLOW.length} steps done`}>
            {FLOW.map((s, i) => <span key={s} className={i < at ? "done" : i === at && run?.status === "running" ? "now" : ""}><i>{i < at ? <LaIcon n="check" s={11} /> : i + 1}</i>{s}</span>)}
          </div>
          {set.map((s) => (
            <div className="la-bm" key={s.feature! + s.model}>
              <LaIcon n="cpu" s={18} />
              <span><b>{s.model}</b><small>{FEATURE_LABEL[s.feature!]}{s.line ? ` · ${s.line}` : ""}</small></span>
              <span className={"chip" + (s.status === "done" ? " la-ok" : "")}>{STEP[s.status] ?? s.status}</span>
            </div>
          ))}
          {!set.length && <p className="muted small">{run ? "The last setup didn't change any model." : "Not set up yet. One press reads this PC, shows the plan and waits for your yes before it downloads anything."}</p>}
        </div>
      </section>
      <div className="la-ai2">
        <Panel title="Your models" icon="cpu" right={<button className="la-lnk" onClick={props.onTune}>Test and tune</button>}>
          <div className="la-mt" role="table" aria-label="Your models">
            <div className="la-mr la-th" role="row"><span role="columnheader">Model</span><span role="columnheader">Job</span><span role="columnheader">Speed</span><span role="columnheader">Logic</span></div>
            {rows.slice(0, 6).map((r) => (
              <div className="la-mr" role="row" key={r.id}>
                <LaIcon n="cpu" s={18} />
                <span><b>{r.name}</b><small>{r.where}</small></span>
                <span>{r.job}</span>
                <span>{r.speed}</span>
                <span>{r.logic}</span>
                <span className={"chip" + (r.loaded ? " la-ok" : "")}>{r.loaded ? "Loaded" : "On disk"}</span>
              </div>
            ))}
            {!rows.length && <p className="px-empty-t">No local models yet. Press "Find the best models for this PC", or get one in Get models.</p>}
          </div>
        </Panel>
        <div className="la-col">
          <Panel title="Who answers" icon="auto">
            <div className="la-who">
              <div className="la-big"><b>{share === null ? "—" : `${share}%`}</b><span>on this PC this month</span></div>
              <div className="seg" role="radiogroup" aria-label="Who answers">
                <button role="radio" aria-checked={localFirst === true} className={localFirst ? "on" : ""} onClick={() => pickLocal(true)} title="Prefer local models. Cloud models only after you confirm, or when a router rule names them.">Local first</button>
                <button role="radio" aria-checked={localFirst === false} className={localFirst === false ? "on" : ""} onClick={() => pickLocal(false)} title="Use whichever AI you pick, local or cloud">Any AI</button>
              </div>
            </div>
          </Panel>
          <Panel title="Cloud AI" icon="cloud" right={<button className="la-lnk" onClick={() => go("connections")}>Connections</button>}>
            {clouds.map((c) => (
              <div className="la-cld" key={c.id}>
                <LaIcon n="cloud" s={18} />
                <span><b>{c.name}</b><small>{c.line}</small><Meter pct={c.pct} label={`${c.name}: ${c.pct}% of cloud use this month`} /></span>
                <b>{c.pct}%</b>
              </div>
            ))}
            {!clouds.length && <p className="px-empty-t">No cloud AI connected. Everything stays on this PC.</p>}
          </Panel>
        </div>
      </div>
    </div>
  );
}
