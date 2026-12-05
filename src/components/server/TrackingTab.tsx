// 5.11 Server page → Tracking: CPU, memory and disk of the host and the containers over time, the sync
// server's answer time and uptime, and incidents (they also go to the Inbox). One sample a minute,
// stored in Omnex's metrics history (2 h raw, 8 days per minute, a year per hour).
import { useEffect, useState } from "react";
import { duration, fmtMiB, server, type Point, type TrackingInfo } from "../../lib/server";
import { Card, Line, LineChart, RANGES, Seg, SIco, Switch, Tag, useAction, useServerLoad, type Range } from "./common";
import { SIcon } from "./icons";
import type { SetPrimary } from "../../pages/ServerPage";
import { listen } from "@tauri-apps/api/event";
import { SERVER_SAMPLE } from "../../lib/server";

function useSeries(metric: string, account: string, range: Range, agg = "avg") {
  const [pts, setPts] = useState<Point[]>([]);
  useEffect(() => {
    const [ms, step] = RANGES[range];
    const load = () => void server.series(metric, account, ms, step, agg).then(setPts).catch(() => setPts([]));
    load();
    const t = window.setInterval(load, 60_000);
    return () => window.clearInterval(t);
  }, [metric, account, range, agg]);
  return pts;
}

function useUptime(account: string, ms: number) {
  const [v, setV] = useState<number | null>(null);
  useEffect(() => {
    void server
      .series("server.up", account, ms, ms, "avg")
      .then((p) => setV(p.length ? p[0].value * 100 : null))
      .catch(() => setV(null));
  }, [account, ms]);
  return v;
}

const pct = (v: number | null) => (v == null ? "—" : v >= 99.95 ? "100%" : `${v.toFixed(v >= 99 ? 2 : 1)}%`);

function Chart({ title, metric, account, range, fmt, max, tone }: { title: string; metric: string; account: string; range: Range; fmt: (v: number) => string; max?: number; tone?: "accent" | "teal" }) {
  const pts = useSeries(metric, account, range);
  const last = pts.length ? pts[pts.length - 1].value : null;
  return (
    <Card title={title} icon="pulse" right={<span className="muted small">{last != null ? `Now ${fmt(last)}` : ""}</span>}>
      <LineChart points={pts} rangeMs={RANGES[range][0]} stepMs={RANGES[range][1]} max={max} fmt={fmt} label={`${title} over time`} height={120} tone={tone} />
    </Card>
  );
}

export function TrackingTab({ setPrimary }: { setPrimary: SetPrimary }) {
  const [t, setT] = useState<TrackingInfo | null>(null);
  const [range, setRange] = useState<Range>("24h");
  const [pick, setPick] = useState<string>("");
  const act = useAction();
  const load = (fresh = false) => void server.tracking(fresh).then(setT).catch(() => {});
  useServerLoad(() => load());
  useEffect(() => {
    const un = listen(SERVER_SAMPLE, () => load());
    return () => void un.then((f) => f());
  }, []);
  useEffect(() => {
    setPrimary(
      <button className="btn btn-sm btn-primary" disabled={act.busy === "fresh"} onClick={() => void act.run("fresh", () => server.tracking(true).then(setT))}>
        <SIcon n="restart" s={14} /> {act.busy === "fresh" ? "Sampling…" : "Sample now"}
      </button>,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [act.busy]);
  const up24 = useUptime("sync", 86_400_000);
  const up7 = useUptime("sync", 7 * 86_400_000);
  const dock7 = useUptime("docker", 7 * 86_400_000);
  const s = t?.last ?? null;
  const running = (s?.containers ?? []).filter((c) => c.state === "running").sort((a, b) => b.memBytes - a.memBytes);
  const chosen = pick || running[0]?.name || "";
  const memGb = s && s.memTotal ? s.memTotal / 1e9 : 0;

  return (
    <div className="sv-tab">
      {act.note}
      <div className="sv-g6">
        <div className="sv-htile">
          <div className="sv-ht-h">
            <SIco tone={up24 == null ? "off" : up24 >= 99 ? "ok" : "warn"} />
            <span className="sv-ht-n">Sync uptime · 24 h</span>
          </div>
          <div className="sv-ht-v">{pct(up24)}</div>
          <div className="sv-ht-note">7 days: {pct(up7)}</div>
        </div>
        <div className="sv-htile">
          <div className="sv-ht-h">
            <SIco tone={s?.syncUp === false ? "bad" : s?.latencyMs != null ? "ok" : "off"} />
            <span className="sv-ht-n">Answer time</span>
          </div>
          <div className="sv-ht-v">{s?.latencyMs != null ? `${Math.round(s.latencyMs)} ms` : s?.syncUp === false ? "Down" : "—"}</div>
          <div className="sv-ht-note">{s?.syncUrl ? s.syncUrl.replace(/^https?:\/\//, "") : "No sync server"}</div>
        </div>
        <div className="sv-htile">
          <div className="sv-ht-h">
            <SIco tone="ok" />
            <span className="sv-ht-n">Host up</span>
          </div>
          <div className="sv-ht-v">{s ? duration(s.hostUptimeSecs) : "—"}</div>
          <div className="sv-ht-note">Since this computer started</div>
        </div>
        <div className="sv-htile">
          <div className="sv-ht-h">
            <SIco tone={s?.engine == null ? "off" : s.engine ? "ok" : "bad"} />
            <span className="sv-ht-n">Docker uptime · 7 d</span>
          </div>
          <div className="sv-ht-v">{s?.engine == null ? "—" : pct(dock7)}</div>
          <div className="sv-ht-note">{s?.engine == null ? "Docker isn't installed" : s.engine ? "Engine running" : "Engine stopped"}</div>
        </div>
        <div className="sv-htile">
          <div className="sv-ht-h">
            <SIco tone={s?.tailscale == null ? "off" : s.tailscale ? "ok" : "bad"} />
            <span className="sv-ht-n">Tailscale</span>
          </div>
          <div className="sv-ht-v">{s?.tailscale == null ? "—" : s.tailscale ? "Connected" : "Off"}</div>
          <div className="sv-ht-note">Checked every minute</div>
        </div>
        <div className="sv-htile">
          <div className="sv-ht-h">
            <SIco tone={t?.open.length ? "bad" : "ok"} />
            <span className="sv-ht-n">Open incidents</span>
          </div>
          <div className="sv-ht-v">{t ? t.open.length : "—"}</div>
          <div className="sv-ht-note">{t ? `${t.history.length} resolved` : ""}</div>
        </div>
      </div>

      <div className="sv-toolrow">
        <Seg label="Time range" value={range} onChange={setRange} options={[{ id: "24h", label: "24 h" }, { id: "7d", label: "7 d" }, { id: "30d", label: "30 d" }]} />
        <span className="grow" />
        {t && <Switch on={t.enabled} onChange={(v) => void act.run("toggle", () => server.trackingSet(v).then(() => load()))} label={`Track this computer (a sample every ${t.everySecs} s)`} />}
      </div>

      <div className="sv-g3">
        <Chart title="Host CPU" metric="server.cpu" account="host" range={range} max={100} fmt={(v) => `${Math.round(v)}%`} />
        <Chart title="Host memory" metric="server.mem" account="host" range={range} max={100} fmt={(v) => `${Math.round(v)}%`} tone="teal" />
        <Chart title="Sync server answer time" metric="server.latency" account="sync" range={range} fmt={(v) => `${Math.round(v)} ms`} />
        <Chart title="Containers CPU (all)" metric="server.cpu" account="containers" range={range} fmt={(v) => `${v.toFixed(v < 10 ? 1 : 0)}%`} />
        <Chart title="Containers memory (all)" metric="server.mem" account="containers" range={range} fmt={(v) => (v >= 1024 ? `${(v / 1024).toFixed(1)} GiB` : `${Math.round(v)} MiB`)} tone="teal" />
        {(s?.disks ?? []).slice(0, 1).map((d) => (
          <Chart key={d.mount} title={`Disk ${d.mount}`} metric="server.disk" account={d.mount} range={range} max={100} fmt={(v) => `${Math.round(v)}%`} />
        ))}
      </div>

      <div className="sv-r2">
        <Card
          title="Containers now"
          icon="docker"
          right={
            running.length > 0 && (
              <select className="select sv-select" value={chosen} onChange={(e) => setPick(e.target.value)} aria-label="Container to chart">
                {running.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            )
          }
        >
          {!s ? (
            <p className="muted small">Taking the first sample…</p>
          ) : s.engine !== true ? (
            <p className="muted small">{s.engine == null ? "Docker isn't installed on this computer." : "The Docker engine is stopped."}</p>
          ) : (
            <>
              {chosen && (
                <div className="sv-g2">
                  <div>
                    <div className="sv-mtr-h">CPU · {chosen}</div>
                    <ContainerChart metric="server.cpu" name={chosen} range={range} fmt={(v) => `${v.toFixed(1)}%`} />
                  </div>
                  <div>
                    <div className="sv-mtr-h">Memory · {chosen}</div>
                    <ContainerChart metric="server.mem" name={chosen} range={range} fmt={(v) => `${Math.round(v)} MiB`} tone="teal" />
                  </div>
                </div>
              )}
              <div className="sv-cols">
                {s.containers.map((c) => (
                  <Line
                    key={c.name}
                    lead={<SIco tone={c.state !== "running" ? (c.omnex ? "bad" : "off") : c.health === "unhealthy" ? "warn" : "ok"} s={14} />}
                    label={c.name}
                    right={c.state === "running" ? `${c.cpuPct.toFixed(1)}% · ${fmtMiB(c.memBytes)}` : c.state}
                    onClick={c.state === "running" ? () => setPick(c.name) : undefined}
                  />
                ))}
              </div>
            </>
          )}
          {s && memGb > 0 && (
            <p className="muted small sv-note">
              Host: {Math.round(s.hostCpu)}% CPU · {(s.memUsed / 1e9).toFixed(1)} of {memGb.toFixed(0)} GB memory · sampled {new Date(s.at).toLocaleTimeString()}
            </p>
          )}
        </Card>
        <Card title="Incidents" icon="bell" right={t && t.history.length > 0 && <button className="btn btn-sm sv-ghost" onClick={() => void act.run("clear", () => server.incidentsClear().then(() => load()))}>Clear history</button>}>
          {t && t.open.length === 0 && t.history.length === 0 && <p className="muted small">No incidents. A problem seen in two samples in a row opens one and goes to the Inbox; it closes on its own when it clears.</p>}
          {t?.open.map((i) => (
            <div key={i.key} className="sv-inc">
              <SIco tone="bad" s={16} />
              <div className="col grow">
                <b>{i.title}</b>
                <small className="muted">
                  Since {new Date(i.startedAt).toLocaleString()} · {i.detail}
                </small>
              </div>
              <Tag tone="bad">Open</Tag>
            </div>
          ))}
          {t?.history.slice(0, 12).map((i) => (
            <div key={i.key + i.startedAt} className="sv-inc">
              <SIco tone="ok" s={16} />
              <div className="col grow">
                <b>{i.title}</b>
                <small className="muted">
                  {new Date(i.startedAt).toLocaleString()} · lasted {Math.max(1, Math.round(((i.resolvedAt ?? i.startedAt) - i.startedAt) / 60_000))} min
                </small>
              </div>
              <Tag tone="ok">Resolved</Tag>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

function ContainerChart({ metric, name, range, fmt, tone }: { metric: string; name: string; range: Range; fmt: (v: number) => string; tone?: "accent" | "teal" }) {
  const pts = useSeries(metric, name, range);
  return <LineChart points={pts} rangeMs={RANGES[range][0]} stepMs={RANGES[range][1]} fmt={fmt} label={`${metric === "server.cpu" ? "CPU" : "Memory"} of ${name} over time`} height={110} tone={tone} />;
}
