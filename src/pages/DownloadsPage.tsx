// Downloads page (Concept 1 "Steam Strip"): the speed band (last ten minutes, network and disk), the
// download running now, Up next (drag or ↑ to reorder), Failed and paused, and Finished. One download
// runs at a time; the rest wait their turn. Plain logic: lib/downloads.ts. Live list: lib/useDownloads.ts.
import "../downloadsPage.css";
import "../pills-sysset.css";
import { useState } from "react";
import { askYes } from "../lib/ask";
import {
  clock, dots, estimate, formatBytes, formatDuration, formatSpeed, graphMax, graphPaths, initials, kindLabel, LIMITS,
  percentOf, sections, sourceLabel, summaryLine, took, totalToday, verified, type DlJob, type DlKind, type Sample,
} from "../lib/downloads";
import { toast } from "../lib/shellEvents";
import { dlClear, dlControl, dlForget, dlOpenFolder, dlPauseAll, dlResume, dlSettings, useDownloads } from "../lib/useDownloads";

const W = 800;
const H = 120;
const fail = (e: unknown) => toast("Downloads", String(e));

function Icon({ j, big }: { j: DlJob; big?: boolean }) {
  return <span className={"dlp-ico k-" + j.kind + (big ? " big" : "")} aria-hidden>{j.kind === "update" ? "◆" : initials(j.name)}</span>;
}

function Tag({ kind }: { kind: DlKind }) {
  return <span className={"dlp-tag k-" + kind}>{kindLabel(kind)}</span>;
}

function Stat({ label, value, keyClass }: { label: string; value: string; keyClass?: string }) {
  const [n, unit] = value ? [value.replace(/ [A-Za-z/]+$/, ""), value.match(/ ([A-Za-z/]+)$/)?.[1] ?? ""] : ["–", ""];
  return (
    <div className="dlp-stat">
      <span>{keyClass && <i className={"dlp-key " + keyClass} />}{label}</span>
      <b>{n}<small>{unit}</small></b>
    </div>
  );
}

function SpeedBand({ samples, net, peak, disk, today }: { samples: Sample[]; net: number; peak: number; disk: number; today: number }) {
  const now = samples.length ? samples[samples.length - 1].at : Date.now();
  const max = graphMax(samples);
  const n = graphPaths(samples, "net", W, H, now, max);
  const d = graphPaths(samples, "disk", W, H, now, max);
  return (
    <div className="dlp-card dlp-band">
      <div className="dlp-graph">
        <span className="yl" style={{ top: 6 }}>{formatBytes(max)}/s</span>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Download speed, last ten minutes">
          <defs>
            <linearGradient id="dlp-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#5b8def" stopOpacity=".55" />
              <stop offset="1" stopColor="#5b8def" stopOpacity=".05" />
            </linearGradient>
          </defs>
          {n.area && <path d={n.area} fill="url(#dlp-fill)" />}
          {n.line && <path d={n.line} fill="none" stroke="#7fb0ff" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
          {d.line && <path d={d.line} fill="none" stroke="var(--ok)" strokeWidth="1.5" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />}
        </svg>
        {!samples.some((s) => s.net > 0) && <span className="dlp-graph-empty">The speed shows here while something downloads.</span>}
        <span className="xl" style={{ left: 8 }}>10 min ago</span>
        <span className="xl" style={{ right: 8 }}>now</span>
      </div>
      <div className="dlp-stats">
        <Stat label="Network" value={formatSpeed(net)} keyClass="net" />
        <Stat label="Peak" value={formatSpeed(peak)} />
        <Stat label="Total today" value={formatBytes(today)} />
        <Stat label="Disk usage" value={formatSpeed(disk)} keyClass="disk" />
        <div className="dlp-legend"><span><i className="dlp-key net" />Network</span><span><i className="dlp-key disk" />Disk</span></div>
      </div>
    </div>
  );
}

function Current({ j }: { j: DlJob }) {
  const pct = percentOf(j);
  const left = formatDuration(j.eta);
  return (
    <div className="dlp-hero">
      <Icon j={j} big />
      <div className="mid">
        <div className="t">
          <b>{j.name}</b>
          <Tag kind={j.kind} />
          <span className="dlp-state">{j.phase ? dots(j.phase) : `Downloading${pct != null ? ` ${Math.round(pct)}%` : ""}`}</span>
        </div>
        <div className="meta">{sourceLabel(j.source)}{j.dest ? ` → ${j.dest}` : ""}</div>
        <span className="dlp-line big"><i className={pct == null ? "unknown" : ""} style={{ width: `${pct ?? 100}%` }} /></span>
        <div className="nums">
          <b>{formatBytes(j.done) || "0 B"}</b>{j.total ? <span>of {formatBytes(j.total)}</span> : null}
          {j.speed >= 1 && <><span>·</span><b>{formatSpeed(j.speed)}</b></>}
          {left && <><span>·</span><span>{left} left</span></>}
          {j.startedAt && <><span>·</span><span>started {clock(j.startedAt)} from {sourceLabel(j.source)}</span></>}
        </div>
      </div>
      <div className="right">
        {j.phase ? (
          <span className="dlp-dim" title="The download is finished; Omnex is getting it ready">{dots(j.phase)}</span>
        ) : j.pausable ? (
          <button className="btn btn-sm" onClick={() => void dlControl(j.id, "pause").catch(fail)}>❚❚ Pause</button>
        ) : (
          <span className="dlp-dim" title="Another program moves these bytes">Can't pause</span>
        )}
        {j.cancellable && (
          <button className="dlp-ib bd" aria-label={`Cancel ${j.name}`} title="Cancel" onClick={() => void askYes(`Cancel ${j.name}?`).then(async (y) => { if (y) await dlControl(j.id, "cancel"); }).catch(fail)}>✕</button>
        )}
      </div>
    </div>
  );
}

function UpNext({ list, speed }: { list: DlJob[]; speed: number }) {
  const [drag, setDrag] = useState<string | null>(null);
  const drop = async (to: string) => {
    const from = list.findIndex((j) => j.id === drag);
    const at = list.findIndex((j) => j.id === to);
    setDrag(null);
    if (from < 0 || at < 0 || from === at) return;
    const id = list[from].id;
    for (let k = 0; k < Math.abs(at - from); k++) await dlControl(id, at < from ? "up" : "down").catch(fail);
  };
  if (!list.length) return <div className="dlp-empty">Nothing waiting. New downloads line up here and start one at a time.</div>;
  return (
    <div className="dlp-rows">
      {list.map((j) => {
        const est = estimate(j, speed);
        return (
          <div
            key={j.id}
            className={"dlp-r" + (drag === j.id ? " drag" : "")}
            draggable
            onDragStart={() => setDrag(j.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => void drop(j.id)}
            onDragEnd={() => setDrag(null)}
          >
            <span className="grip" aria-hidden title="Drag to reorder">≡</span>
            <Icon j={j} />
            <span className="nm"><b>{j.name}</b><small>{sourceLabel(j.source)}{j.dest ? ` → ${j.dest}` : ""}</small></span>
            <Tag kind={j.kind} />
            <span className="c w1">{formatBytes(j.total)}</span>
            <span className="c w2">{est != null ? `≈ ${formatDuration(est)}` : ""}</span>
            <button className="dlp-ib" title="Move to the top" aria-label={`Move ${j.name} to the top`} onClick={() => void dlControl(j.id, "top").catch(fail)}>↑</button>
            {j.cancellable && <button className="dlp-ib" title="Remove from the queue" aria-label={`Remove ${j.name}`} onClick={() => void dlControl(j.id, "cancel").catch(fail)}>✕</button>}
          </div>
        );
      })}
    </div>
  );
}

function why(j: DlJob): string {
  const pct = percentOf(j);
  const at = pct != null && pct < 100 ? ` at ${Math.round(pct)}%` : "";
  const size = j.total ? ` · ${formatBytes(j.done)} of ${formatBytes(j.total)}` : "";
  if (j.state === "paused") return `Paused${at}${size}`;
  return `${j.error ?? "It stopped."}${at ? ` (${at.trim()})` : ""}`;
}

function FailedPaused({ list }: { list: DlJob[] }) {
  if (!list.length) return <div className="dlp-empty">Nothing failed or paused.</div>;
  return (
    <div className="dlp-rows">
      {list.map((j) => (
        <div key={j.id} className="dlp-r tall">
          <Icon j={j} />
          <span className="nm"><b>{j.name}</b><small className={j.state === "failed" ? "bad" : ""}>{why(j)}</small></span>
          {(j.state === "paused" || j.retry) && (
            <button className="btn btn-sm" onClick={() => void dlResume(j).catch(fail)}>{j.state === "paused" ? "▷ Resume" : "↻ Retry"}</button>
          )}
          <button
            className="dlp-ib"
            title={j.endedAt == null ? "Cancel" : "Remove from the list"}
            aria-label={`Remove ${j.name}`}
            onClick={() => void (j.endedAt == null ? dlControl(j.id, "cancel") : dlForget(j.id)).catch(fail)}
          >✕</button>
        </div>
      ))}
    </div>
  );
}

function Finished({ list, all }: { list: DlJob[]; all: boolean }) {
  if (!list.length) return <div className="dlp-empty">Finished downloads show here.</div>;
  return (
    <div className="dlp-rows">
      {(all ? list : list.slice(0, 6)).map((j) => (
        <div key={j.id} className="dlp-r tall">
          <Icon j={j} />
          <span className="nm"><b>{j.name}</b><small>{[formatBytes(j.total ?? j.done), took(j), clock(j.endedAt)].filter(Boolean).join(" · ")}</small></span>
          {verified(j) && <span className="dlp-ok">✓ Verified</span>}
          {j.dest && <button className="dlp-ib" title="Open folder" aria-label={`Open the folder of ${j.name}`} onClick={() => void dlOpenFolder(j.id).catch(fail)}>▭</button>}
        </div>
      ))}
    </div>
  );
}

export function DownloadsPage() {
  const { snap, samples } = useDownloads();
  const [all, setAll] = useState(false);
  const now = Date.now();
  const sec = sections(snap);
  const s = snap.settings;
  const pausable = snap.active.filter((j) => j.pausable);
  const allPaused = pausable.length > 0 && pausable.every((j) => j.state === "paused");
  const upBytes = sec.upNext.reduce((n, j) => n + (j.total ?? 0), 0);
  const upTime = sec.upNext.reduce((n, j) => n + (estimate(j, snap.net) ?? 0), 0);
  const retryable = sec.failedPaused.filter((j) => j.state === "failed" && j.retry);
  const today = sec.finished.filter((j) => (j.endedAt ?? 0) > new Date(now).setHours(0, 0, 0, 0));
  return (
    <div className="page dlp">
      <div className="dlp-head">
        <div className="grow">
          <h1 className="ss-dup">Downloads</h1>
          <p>{summaryLine(snap, now)}</p>
        </div>
        <div className="dlp-acts">
          <label className="dlp-select" title="Speed limit (where Omnex downloads the bytes itself)">
            <span aria-hidden>◔</span>
            <select value={s.limitMbps} onChange={(e) => void dlSettings({ ...s, limitMbps: Number(e.target.value) }).catch(fail)} aria-label="Speed limit">
              {LIMITS.map((l) => <option key={l.mbps} value={l.mbps}>{l.label}</option>)}
              {!LIMITS.some((l) => l.mbps === s.limitMbps) && <option value={s.limitMbps}>{s.limitMbps} MB/s</option>}
            </select>
          </label>
          <label className="dlp-switch">
            <input type="checkbox" role="switch" checked={s.pauseInGame} onChange={(e) => void dlSettings({ ...s, pauseInGame: e.target.checked }).catch(fail)} />
            <i aria-hidden />
            Pause during Game mode
          </label>
          <button className="btn btn-sm" disabled={!pausable.length} onClick={() => void dlPauseAll(!allPaused).catch(fail)}>{allPaused ? "▶ Resume all" : "❚❚ Pause all"}</button>
        </div>
      </div>

      <SpeedBand samples={samples} net={snap.net} peak={snap.peak} disk={snap.disk} today={totalToday(snap, now)} />

      <div className="dlp-body">
        {sec.current ? (
          <Current j={sec.current} />
        ) : (
          <div className="dlp-hero idle">
            <span className="dlp-ico big" aria-hidden>⤓</span>
            <div className="mid">
              <div className="t"><b>{snap.held ? "Waiting for Game mode to end" : sec.upNext.length || sec.failedPaused.some((j) => j.endedAt == null) ? "Nothing running right now" : "Nothing downloading"}</b></div>
              <div className="meta">Apps from Installs, AI models, Omnex updates and Library books show here while they download.</div>
            </div>
          </div>
        )}

        <section>
          <h2 className="dlp-sec">
            Up next <small>{sec.upNext.length ? [`${sec.upNext.length} waiting`, upBytes ? formatBytes(upBytes) : "", upTime ? `about ${formatDuration(upTime)}` : "", "drag to reorder"].filter(Boolean).join(" · ") : ""}</small>
            <span className="sp" />
            <span className="dlp-note">One download at a time{s.limitMbps ? ` · capped at ${s.limitMbps} MB/s` : ""}</span>
          </h2>
          <UpNext list={sec.upNext} speed={snap.net} />
        </section>

        <div className="dlp-two">
          <section>
            <h2 className="dlp-sec">
              Failed and paused <small>{sec.failedPaused.length || ""}</small>
              <span className="sp" />
              {retryable.length > 1 && <button className="dlp-link" onClick={() => retryable.forEach((j) => void dlResume(j).catch(fail))}>Retry all</button>}
            </h2>
            <FailedPaused list={sec.failedPaused} />
          </section>
          <section>
            <h2 className="dlp-sec">
              Finished <small>{today.length ? `${today.length} today · ${formatBytes(today.reduce((n, j) => n + (j.total ?? j.done), 0))}` : ""}</small>
              <span className="sp" />
              {sec.finished.length > 6 && <button className="dlp-link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${sec.finished.length}`}</button>}
              {sec.finished.length > 0 && <button className="dlp-link" onClick={() => void askYes("Clear the Finished list? The files stay where they are.").then(async (y) => { if (y) await dlClear("finished"); }).catch(fail)}>Clear list</button>}
            </h2>
            <Finished list={sec.finished} all={all} />
          </section>
        </div>
      </div>
    </div>
  );
}
