// System Health (Pill Tabs phase 2, P2-E): the example's System hub (r2-cs-a.js "system") on top of the Server
// page in Clean Slate: four soft stat tiles, the low-disk line, then Your server, Downloads and Storage panels.
// Everything comes from data Omnex already has; nothing new runs in the background except while it shows.
import { useEffect, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { NAVIGATE } from "../../lib/api";
import type { Hw } from "../../lib/pillHome";
import { stats, type DriveInfo } from "../../lib/stats";
import { barView, formatBytes, graphMax, graphPaths, initials, kindLabel, sections } from "../../lib/downloads";
import { useDownloads } from "../../lib/useDownloads";
import type { Overview, ServerTab } from "../../lib/server";
import { summary } from "../server/Looks";
import { Tag } from "../server/common";
import { driveName, gb, healthTiles, lowDisk } from "./health";
import { SsIcon } from "./icons";

const go = (page: string) => window.dispatchEvent(new window.CustomEvent(NAVIGATE, { detail: page }));
const ROWS: { id: ServerTab; label: string }[] = [
  { id: "sync", label: "Sync server" },
  { id: "tailscale", label: "Tailscale" },
  { id: "backups", label: "Backups" },
];

function Panel(props: { icon: string; title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="card ss-pnl">
      <div className="ss-pnl-h">
        <SsIcon n={props.icon} s={15} />
        <h3>{props.title}</h3>
        <span className="grow" />
        {props.right}
      </div>
      {props.children}
    </section>
  );
}

const Meter = ({ pct, warn }: { pct: number; warn?: boolean }) => (
  <span className={"px-meter" + (warn ? " warn" : "")} aria-hidden>
    <i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
  </span>
);

export function SystemHealth(props: { ov: Overview | null; onServer: (t: ServerTab) => void }) {
  const [hw, setHw] = useState<Hw | null>(null);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const { snap, samples } = useDownloads();
  useEffect(() => {
    const seen = () => document.visibilityState === "visible";
    const loadHw = () => seen() && void invoke<Hw>("hw_now").then(setHw).catch(() => {});
    const loadDrives = () => seen() && void stats.drives().then(setDrives).catch(() => {});
    loadHw();
    loadDrives();
    const a = window.setInterval(loadHw, 5000);
    const b = window.setInterval(loadDrives, 60_000);
    return () => {
      window.clearInterval(a);
      window.clearInterval(b);
    };
  }, []);
  const tiles = healthTiles(hw, drives);
  const low = lowDisk(drives);
  const sec = sections(snap);
  const v = barView(snap);
  const pct = v.pct == null ? null : Math.round(v.pct);
  const now = Date.now();
  const spark = graphPaths(samples, "net", 300, 44, now, graphMax(samples));
  const link = (label: string, onClick: () => void) => <button className="link-btn ss-link" onClick={onClick}>{label}</button>;
  return (
    <section className="ss-health" aria-label="System health">
      <div className="ss-tiles">
        {tiles.length ? tiles.map((t) => (
          <div key={t.key} className={"card ss-tile" + (t.warn ? " warn" : "")}>
            <SsIcon n={t.icon} s={18} />
            <small>{t.label}</small>
            <b>{t.value}</b>
            <Meter pct={t.pct} warn={t.warn} />
            <small>{t.sub}</small>
          </div>
        )) : <div className="card ss-tile ss-wait"><small>This PC</small><b>Reading…</b><small>GPU, memory and disks show here.</small></div>}
      </div>
      {low && (
        <div className="ss-warnline" role="status">
          <SsIcon n="disk" s={15} />
          <span>Disk {low.drive} has {low.free} free. Open Storage to see what is using space.</span>
          <span className="grow" />
          <button className="btn btn-sm btn-primary" onClick={() => go("storage")}>Clean up</button>
        </div>
      )}
      <div className="ss-panels">
        <Panel icon="server" title="Your server" right={link("Open", () => props.onServer("overview"))}>
          {ROWS.map((r) => {
            const s = summary(props.ov, r.id);
            return (
              <div key={r.id} className="ss-row">
                <div><b>{r.label}</b><small>{s.line}</small></div>
                <button className="ss-plain" onClick={() => props.onServer(r.id)} title={`Open ${r.label}`}><Tag tone={s.tone}>{s.tag}</Tag></button>
              </div>
            );
          })}
        </Panel>
        <Panel icon="dl" title="Downloads" right={link("Downloads", () => go("downloads"))}>
          <div className="ss-now">
            {v.busy && <span className={"dl-bar-ico k-" + (v.kind ?? "file")} aria-hidden>{v.kind === "update" ? "◆" : initials(v.name)}</span>}
            <div>
              <b>{v.busy ? v.name : v.note}</b>
              {v.busy && <small>{[v.speed, v.left].filter(Boolean).join(" · ") || "Starting…"}</small>}
              <Meter pct={pct ?? (v.busy ? 100 : 0)} />
            </div>
            {pct != null && <span className="ss-pct">{pct}%</span>}
          </div>
          {samples.length > 1 && spark.line && (
            <svg className="ss-spark" viewBox="0 0 300 44" preserveAspectRatio="none" aria-hidden>
              <path d={spark.area} className="a" />
              <path d={spark.line} className="l" />
            </svg>
          )}
          <div className="ss-grp-t">Up next</div>
          {sec.upNext.length ? sec.upNext.slice(0, 4).map((j) => (
            <div key={j.id} className="ss-q">
              <SsIcon n="dl" s={14} />
              <span>{j.name}</span>
              <span className="grow" />
              <small>{[j.total ? formatBytes(j.total) : "", kindLabel(j.kind)].filter(Boolean).join(" · ")}</small>
            </div>
          )) : <small className="muted">Nothing waiting.</small>}
        </Panel>
        <Panel icon="disk" title="Storage" right={link("Storage", () => go("storage"))}>
          {drives.length ? drives.map((d) => {
            const used = d.totalBytes ? (d.usedBytes / d.totalBytes) * 100 : 0;
            return (
              <div key={d.mountPoint} className="ss-drv">
                <b>{driveName(d)}</b>
                <div>
                  <small>{d.name ? `${d.name} · ` : ""}{gb(d.availableBytes)} free of {gb(d.totalBytes)}</small>
                  <Meter pct={used} warn={d.availableBytes < 20 * 1024 ** 3} />
                </div>
              </div>
            );
          }) : <small className="muted">Reading the drives…</small>}
        </Panel>
      </div>
    </section>
  );
}
