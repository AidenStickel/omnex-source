// 5.11 Server page → Overview (design 1): health tiles, host resources over time, alerts, and the
// containers / tailnet devices / backups cards.
import { useEffect, useState } from "react";
import { ago, fmtBytes, fmtMiB, server, type BackupsInfo, type DockerInfo, type Overview, type Point, type ServeStatus, type ServerTab, type TrackingInfo, type TsStatus } from "../../lib/server";
import { Card, Line, LineChart, Meter, Prop, RANGES, Seg, SIco, StreamLog, Tag, Tile, useAction, useServerLoad, type Range, type Tone } from "./common";
import { SIcon } from "./icons";
import type { SetPrimary } from "../../pages/ServerPage";

const FIX_LABEL: Record<string, string> = { docker: "Start Docker", serve: "Share it again", tailscale_up: "Connect Tailscale" };

function HealthTile(p: { icon: string; name: string; value: string; tone: Tone; tag: string; note: string; onClick: () => void }) {
  return (
    <button className="sv-htile" onClick={p.onClick}>
      <div className="sv-ht-h">
        <Tile n={p.icon} tone={p.tone === "warn" ? "warn" : p.tone === "bad" ? "bad" : undefined} />
        <span className="sv-ht-n">{p.name}</span>
      </div>
      <div className="sv-ht-v">{p.value}</div>
      <div className="sv-ht-f">
        <Tag tone={p.tone}>{p.tag}</Tag>
      </div>
      <div className="sv-ht-note">{p.note}</div>
    </button>
  );
}

function useSeries(metric: string, account: string, range: Range) {
  const [pts, setPts] = useState<Point[]>([]);
  useEffect(() => {
    const [ms, step] = RANGES[range];
    const load = () => void server.series(metric, account, ms, step).then(setPts).catch(() => setPts([]));
    load();
    const t = window.setInterval(load, 60_000);
    return () => window.clearInterval(t);
  }, [metric, account, range]);
  return pts;
}

export function OverviewTab({ ov, go, setPrimary, onReload }: { ov: Overview | null; go: (t: ServerTab) => void; setPrimary: SetPrimary; onReload: () => void }) {
  const [range, setRange] = useState<Range>("24h");
  const [trk, setTrk] = useState<TrackingInfo | null>(null);
  const [ts, setTs] = useState<TsStatus | null>(null);
  const [serve, setServe] = useState<ServeStatus | null>(null);
  const [bk, setBk] = useState<BackupsInfo | null>(null);
  const [dk, setDk] = useState<DockerInfo | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const act = useAction();
  useServerLoad(() => {
    void server.tracking().then(setTrk).catch(() => {});
    void server.ts().then((s) => {
      setTs(s);
      if (s.connected) void server.serve().then(setServe).catch(() => {});
    });
    void server.backups().then(setBk).catch(() => {});
    void server.dockerInfo().then(setDk).catch(() => {});
  }, 60_000);
  const cpu = useSeries("server.cpu", "host", range);
  const mem = useSeries("server.mem", "host", range);

  const backupNow = () => {
    setLines([]);
    void act.run("backup", () => server.backupNow((l) => setLines((x) => [...x, l])).then(onReload), "Backup finished.");
  };
  const hosts = !!ov?.hosts;
  useEffect(() => {
    setPrimary(
      hosts && bk?.dir ? (
        <button className="btn btn-sm btn-primary" disabled={act.busy === "backup" || !bk.canRun} onClick={backupNow}>
          <SIcon n="backup" s={14} /> {act.busy === "backup" ? "Backing up…" : "Back up now"}
        </button>
      ) : (
        <button className="btn btn-sm btn-primary" onClick={onReload}>
          <SIcon n="restart" s={14} /> Check now
        </button>
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hosts, bk?.dir, bk?.canRun, act.busy]);

  if (!ov) return <div className="sv-empty muted">Checking your server…</div>;
  const s = ov.sync;
  const d = ov.docker;
  const t = ov.tailscale;
  const snap = trk?.last ?? null;

  const syncTone: Tone = !s.url ? "off" : s.reachable ? (s.latencyMs != null && s.latencyMs > 1500 ? "warn" : "ok") : "bad";
  const dTone: Tone = !d.installed || (!d.engineRunning && !ov.hosts) ? "off" : !d.engineRunning || d.stopped.length ? "bad" : d.unhealthy.length ? "warn" : "ok";
  const tTone: Tone = !t.installed ? (s.tailnet ? "bad" : "off") : t.connected ? (t.health.length ? "warn" : "ok") : "bad";
  const lTone: Tone = !ov.link.host ? "off" : ov.link.running ? "ok" : "warn";
  const age = ov.backups.lastAt ? Date.now() - ov.backups.lastAt : null;
  const bTone: Tone = !ov.hosts ? "off" : age == null || age > 48 * 3_600_000 ? "warn" : "ok";
  const nBad = ov.alerts.filter((a) => a.level === "bad").length;
  const nWarn = ov.alerts.filter((a) => a.level === "warn").length;
  const aTone: Tone = nBad ? "bad" : nWarn ? "warn" : "ok";

  const memTotalGb = snap && snap.memTotal ? snap.memTotal / 1e9 : 0;
  const disk = snap?.disks[snap.disks.length - 1] ?? null;
  const df = (k: string) => dk?.disk.find((x) => x.kind === k)?.size;
  const top = [...(snap?.containers ?? [])].filter((c) => c.state === "running" || c.omnex).sort((a, b) => b.memBytes - a.memBytes).slice(0, 6);
  const peers = ts ? [...(ts.me ? [{ ...ts.me, me: true }] : []), ...ts.peers.map((p) => ({ ...p, me: false }))].slice(0, 5) : [];
  const funnel = serve?.entries.find((e) => e.funnel);
  const osIcon = (os: string) => (/android|ios/i.test(os) ? "phone" : /mac/i.test(os) ? "mac" : "pc");

  return (
    <div className="sv-tab">
      <div className="sv-g6">
        <HealthTile icon="cloud" name="Sync server" tone={syncTone} value={!s.url ? "Not set up" : s.reachable ? `${Math.round(s.latencyMs ?? 0)} ms` : "Down"} tag={!s.url ? "Off" : s.reachable ? "Reachable" : "Not reachable"} note={s.url ? `From this PC · ${s.url.replace(/^https?:\/\//, "")}` : "Connect one in Sync server"} onClick={() => go("sync")} />
        <HealthTile
          icon="docker"
          name="Containers"
          tone={dTone}
          value={!d.installed ? "No Docker" : d.engineRunning ? `${d.running} / ${d.containers}` : "Stopped"}
          tag={!d.installed ? "Not installed" : !d.engineRunning ? "Engine stopped" : d.stopped.length ? `${d.stopped.length} stopped` : d.unhealthy.length ? `${d.unhealthy.length} unhealthy` : "Healthy"}
          note={d.project ? `In ${d.project === "supabase" ? "Omnex self-host" : d.project}` : d.installed ? "Docker on this computer" : "Install it in Docker"}
          onClick={() => go("docker")}
        />
        <HealthTile icon="tailscale" name="Tailscale" tone={tTone} value={!t.installed ? "—" : t.connected ? `${t.peersOnline + 1} / ${t.peers + 1}` : "Off"} tag={!t.installed ? "Not installed" : t.connected ? "Connected" : t.state === "NeedsLogin" ? "Signed out" : "Disconnected"} note={t.connected ? "Devices online" : "Private network for your devices"} onClick={() => go("tailscale")} />
        <HealthTile icon="phone" name="Phone link host" tone={lTone} value={!ov.link.host ? "Off" : ov.link.running ? "On" : "Stopped"} tag={!ov.link.host ? "Not this PC" : ov.link.running ? "On" : "Off"} note={ov.link.serverPc ? `Server PC: ${ov.link.serverPc}` : ov.link.running ? `Port ${ov.link.port}` : "Phones use the sync server"} onClick={() => go("devices")} />
        <HealthTile
          icon="backup"
          name="Last backup"
          tone={bTone}
          value={!ov.hosts ? "—" : ov.backups.lastAt ? new Date(ov.backups.lastAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "None"}
          tag={!ov.hosts ? "Server PC only" : !ov.backups.lastAt ? "None yet" : bTone === "ok" ? "Done" : "Old"}
          note={ov.hosts ? `${ov.backups.lastAt ? ago(ov.backups.lastAt) : "Back up now"}${bk?.schedule.nextRun ? ` · next ${bk.schedule.nextRun}` : ov.backups.scheduled ? "" : " · nightly off"}` : "Not this computer"}
          onClick={() => go("backups")}
        />
        <HealthTile icon="bell" name="Alerts" tone={aTone} value={String(nBad + nWarn)} tag={nBad ? `${nBad} problem${nBad === 1 ? "" : "s"}` : nWarn ? `${nWarn} warning${nWarn === 1 ? "" : "s"}` : "All clear"} note={`${ov.alerts.length - nBad - nWarn} tip${ov.alerts.length - nBad - nWarn === 1 ? "" : "s"} · ${ov.incidents.length} open incident${ov.incidents.length === 1 ? "" : "s"}`} onClick={() => go("tracking")} />
      </div>

      <div className="sv-r2">
        <Card title="Host resources" icon="pulse" right={<Seg label="Time range" value={range} onChange={setRange} options={[{ id: "24h", label: "24 h" }, { id: "7d", label: "7 d" }, { id: "30d", label: "30 d" }]} />}>
          <div className="sv-g3m">
            <div className="sv-mtr">
              <div className="sv-mtr-h">CPU</div>
              <div className="sv-mtr-v">
                {snap ? Math.round(snap.hostCpu) : "—"}
                <small>% now</small>
              </div>
              <LineChart points={cpu} rangeMs={RANGES[range][0]} stepMs={RANGES[range][1]} max={100} fmt={(v) => `${Math.round(v)}%`} label="CPU use over time" />
            </div>
            <div className="sv-mtr">
              <div className="sv-mtr-h">Memory</div>
              <div className="sv-mtr-v">
                {snap ? (snap.memUsed / 1e9).toFixed(1) : "—"}
                <small>GB of {memTotalGb ? memTotalGb.toFixed(0) : "?"} GB</small>
              </div>
              <LineChart points={mem.map((p) => ({ ts: p.ts, value: (p.value / 100) * memTotalGb }))} rangeMs={RANGES[range][0]} stepMs={RANGES[range][1]} max={memTotalGb || undefined} fmt={(v) => `${v.toFixed(0)} GB`} label="Memory use over time" tone="teal" />
            </div>
            <div className="sv-mtr">
              <div className="sv-mtr-h">Disk {disk ? disk.mount : ""}</div>
              <div className="sv-mtr-v">
                {disk ? `${Math.round(disk.usedPct)}%` : "—"}
                <small>{disk ? `used · ${fmtBytes(disk.freeBytes)} free` : ""}</small>
              </div>
              <Meter pct={disk?.usedPct ?? 0} tone={(disk?.usedPct ?? 0) >= 90 ? "bad" : (disk?.usedPct ?? 0) >= 80 ? "warn" : "accent"} className="sv-disk" />
              <div className="sv-dsk">
                <Line label="Docker images" right={df("Images") ?? "—"} />
                <Line label="Docker volumes" right={df("Local Volumes") ?? "—"} />
                <Line label="Server backups" right={bk?.dir ? fmtBytes(bk.totalBytes) : "—"} />
                {snap && snap.disks.length > 1 && <Line label={`Disk ${snap.disks[0].mount}`} right={`${Math.round(snap.disks[0].usedPct)}% used`} />}
              </div>
            </div>
          </div>
        </Card>
        <Card title="Alerts" icon="bell" badge={ov.alerts.length ? <Tag tone={aTone === "ok" ? "accent" : aTone}>{ov.alerts.length}</Tag> : undefined}>
          <div className="sv-alerts">
            {ov.alerts.length === 0 && (
              <div className="sv-alert a-ok">
                <SIco tone="ok" s={17} />
                <div className="col grow">
                  <b>Everything looks good</b>
                  <p>Checked {new Date(ov.at).toLocaleTimeString()}. Tracking checks again every minute and sends problems to the Inbox.</p>
                </div>
              </div>
            )}
            {ov.alerts.map((a, i) => (
              <div key={i} className={`sv-alert a-${a.level}`}>
                <SIco tone={a.level === "bad" ? "bad" : a.level === "warn" ? "warn" : "accent"} s={17} />
                <div className="col grow">
                  <b>{a.title}</b>
                  <p>{a.detail}</p>
                  <div className="row">
                    {a.fix && (
                      <button className="btn btn-sm sv-ghost" disabled={!!act.busy} onClick={() => void act.run(a.fix!, () => server.fix(a.fix!).then(onReload), "Repaired.")}>
                        {act.busy === a.fix ? "Repairing…" : FIX_LABEL[a.fix] ?? "Repair"}
                      </button>
                    )}
                    <button className="btn btn-sm sv-ghost" onClick={() => go(a.tab)}>
                      Open
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          {act.note}
          {lines.length > 0 && <StreamLog title="Backup" lines={lines} onClose={() => setLines([])} />}
        </Card>
      </div>

      <div className="sv-g3">
        <Card title="Containers" icon="docker" more={{ label: `All ${snap?.containers.length ?? d.containers}`, onClick: () => go("docker") }}>
          {!d.installed ? (
            <p className="muted small">Docker isn't installed on this computer.</p>
          ) : !d.engineRunning ? (
            <p className="muted small">The Docker engine is stopped.</p>
          ) : top.length === 0 ? (
            <p className="muted small">No containers yet.</p>
          ) : (
            top.map((c) => {
              const tone: Tone = c.state !== "running" ? "bad" : c.health === "unhealthy" ? "warn" : "ok";
              return <Line key={c.name} lead={<SIco tone={tone} s={14} />} label={c.name} right={c.state === "running" ? `${c.cpuPct.toFixed(1)}% · ${fmtMiB(c.memBytes)}` : c.state} tone={tone === "ok" ? undefined : tone} />;
            })
          )}
        </Card>
        <Card title="Tailnet devices" icon="tailscale" more={{ label: "Tailscale", onClick: () => go("tailscale") }}>
          {!ts?.installed ? (
            <p className="muted small">Tailscale isn't installed on this computer.</p>
          ) : !ts.connected ? (
            <p className="muted small">Tailscale is {ts.backendState === "NeedsLogin" ? "signed out" : "not connected"}.</p>
          ) : (
            peers.map((p) => (
              <Line
                key={p.id || p.name}
                icon={osIcon(p.os)}
                label={
                  <>
                    {p.name}
                    {p.me && <small> (this PC)</small>} <small className="mono">{p.ips[0]}</small>
                  </>
                }
                right={p.online || p.me ? "Online" : p.lastSeen ? ago(Date.parse(p.lastSeen)) : "Offline"}
                tone={p.online || p.me ? "ok" : undefined}
              />
            ))
          )}
          {serve && (
            <>
              <div className="sv-subh">Serve and Funnel</div>
              <Line icon="lock" label="Serve · sync server" right={serve.syncShared ? "On" : "Off"} tone={serve.syncShared ? "ok" : ov.hosts ? "bad" : undefined} />
              <Line icon="globe" label="Funnel · port 8443" right={funnel ? "On" : "Off"} tone={serve.unsafeFunnel ? "bad" : undefined} />
            </>
          )}
        </Card>
        <Card title="Backups" icon="backup" badge={ov.hosts ? <Tag tone={bTone}>{bTone === "ok" ? "Done" : ov.backups.lastAt ? "Old" : "None"}</Tag> : undefined}>
          {!ov.hosts ? (
            <p className="muted small">Server backups run on the computer that hosts the sync server.</p>
          ) : !bk?.dir ? (
            <p className="muted small">Omnex couldn't find the selfhost folder yet. Choose it in Backups.</p>
          ) : (
            <>
              <Prop k="Last backup">{bk.lastAt ? `${new Date(bk.lastAt).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })} · ${fmtBytes(bk.items[0].dbBytes + (bk.items[0].filesBytes ?? 0))}` : "None yet"}</Prop>
              <Prop k="Next">{bk.schedule.nextRun ?? (bk.schedule.on ? "Tonight" : "Not scheduled")}</Prop>
              <Prop k="Kept">
                {bk.items.length} backups · {fmtBytes(bk.totalBytes)}
              </Prop>
              <Prop k="Schedule">{bk.schedule.on ? "Every night at 2:30 AM" : "Off"}</Prop>
              <Prop k="Folder">
                <span className="mono">{bk.dir}\backups</span>
              </Prop>
            </>
          )}
          {ov.hosts && bk?.dir && (
            <div className="row sv-cfoot">
              <button className="btn btn-sm sv-ghost" onClick={() => go("backups")}>
                <SIcon n="restart" s={14} /> Restore…
              </button>
              <button className="btn btn-sm sv-ghost" onClick={() => void server.backupOpen()}>
                <SIcon n="folder" s={14} /> Open folder
              </button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
