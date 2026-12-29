// 5.11 Server page: the five looks (docs/server-page-looks). Each one arranges the same sections
// (Overview, Docker, Tailscale, Sync server, Phone and PCs, Backups, Tracking) differently:
// 1 Tabbed Console, 2 Section Rail, 3 One Page, 4 Status Wall, 5 Service Explorer.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
import { RELEASES_URL } from "../../lib/updater";
import { ago, duration, fmtBytes, fmtMiB, server, type BackupsInfo, type ComposeProject, type Container, type DockerInfo, type Inspect, type Overview, type PingResult, type Point, type ServerTab, type Stat, type TrackingInfo, type TsNode, type TsStatus } from "../../lib/server";
import type { LookProps, SetPrimary } from "../../pages/ServerPage";
import { Card, Copy, IconBtn, Line, LineChart, Meter, Prop, SIco, Tag, Tile, useAction, useSeries, useServerLoad, type Tone } from "./common";
import { SIcon } from "./icons";
import { HubActions } from "../pills/PillShell";
import { OverviewTab } from "./OverviewTab";
import { DetailsCard, DockerTab, LogsCard, shortImage, tone as ctTone, upFor, type DockerView } from "./DockerTab";
import { TailscaleTab } from "./TailscaleTab";
import { SyncTab } from "./SyncTab";
import { DevicesTab } from "./DevicesTab";
import { BackupsTab } from "./BackupsTab";
import { TrackingTab } from "./TrackingTab";
import type { FleetStatus } from "../FleetPrompt";

const KIT_URL = `${RELEASES_URL}/latest/download/Omnex-Server-Kit.zip`;
export const SECTIONS: { id: ServerTab; label: string; icon: string }[] = [
  { id: "overview", label: "Overview", icon: "overview" },
  { id: "docker", label: "Docker", icon: "docker" },
  { id: "tailscale", label: "Tailscale", icon: "tailscale" },
  { id: "sync", label: "Sync server", icon: "cloud" },
  { id: "devices", label: "Phone and PCs", icon: "phone" },
  { id: "backups", label: "Backups", icon: "backup" },
  { id: "tracking", label: "Tracking", icon: "usage" },
];
const label = (id: ServerTab) => SECTIONS.find((s) => s.id === id)!.label;
const iconOf = (id: ServerTab) => SECTIONS.find((s) => s.id === id)!.icon;

// ---------------------------------------------------------------- shared pieces

/** One section, the same in every look. */
export function Section(props: { id: ServerTab; setPrimary: SetPrimary; look: LookProps; docker?: { view?: DockerView; cards?: boolean; hub?: boolean } }) {
  const { id, setPrimary, look } = props;
  switch (id) {
    case "overview":
      return <OverviewTab ov={look.ov} go={look.setTab} setPrimary={setPrimary} onReload={look.reload} />;
    case "docker":
      return <DockerTab setPrimary={setPrimary} view={props.docker?.view} cards={props.docker?.cards} hub={props.docker?.hub} />;
    case "tailscale":
      return <TailscaleTab setPrimary={setPrimary} />;
    case "sync":
      return <SyncTab setPrimary={setPrimary} />;
    case "devices":
      return <DevicesTab version={look.version} setPrimary={setPrimary} />;
    case "backups":
      return <BackupsTab setPrimary={setPrimary} />;
    case "tracking":
      return <TrackingTab setPrimary={setPrimary} />;
  }
}

function useTick(ms = 5000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => set((x) => x + 1), ms);
    return () => window.clearInterval(t);
  }, [ms]);
}

const checked = (ov: Overview | null) => {
  if (!ov) return "checking…";
  const s = Math.max(0, Math.round((Date.now() - ov.at) / 1000));
  return `checked ${s < 60 ? `${s} s` : `${Math.round(s / 60)} min`} ago`;
};
const host = (ov: Overview | null) => ov?.tailscale.name || "This computer";
const role = (ov: Overview | null) => (!ov ? "" : ov.hosts ? "self-hosted sync server" : ov.sync.url ? "uses your sync server" : "no sync server yet");

function WarnTag({ ov, onClick }: { ov: Overview | null; onClick?: () => void }) {
  if (!ov) return null;
  const n = ov.alerts.filter((a) => a.level !== "info").length;
  if (!n) return null;
  const bad = ov.alerts.some((a) => a.level === "bad");
  return (
    <button className="sv-tagbtn" onClick={onClick}>
      <Tag tone={bad ? "bad" : "warn"}>
        {n} {bad ? "problem" : "warning"}
        {n === 1 ? "" : "s"}
      </Tag>
    </button>
  );
}

/** Per-section status: tone, short tag and a one-line summary. */
export function summary(ov: Overview | null, id: ServerTab): { tone: Tone; tag: string; line: string } {
  if (!ov) return { tone: "busy", tag: "Checking", line: "Checking…" };
  const d = ov.docker;
  const t = ov.tailscale;
  const s = ov.sync;
  switch (id) {
    case "overview": {
      const bad = ov.alerts.filter((a) => a.level === "bad").length;
      const warn = ov.alerts.filter((a) => a.level === "warn").length;
      return { tone: bad ? "bad" : warn ? "warn" : "ok", tag: bad ? `${bad} problem${bad === 1 ? "" : "s"}` : warn ? `${warn} warning${warn === 1 ? "" : "s"}` : "All good", line: `${host(ov)} · ${role(ov)}` };
    }
    case "docker":
      if (!d.installed) return { tone: "off", tag: "Not installed", line: "Install Docker Desktop from here" };
      if (!d.engineRunning) return { tone: ov.hosts ? "bad" : "off", tag: "Engine stopped", line: "Start the engine to run the sync server" };
      return {
        tone: d.stopped.length ? "bad" : d.unhealthy.length ? "warn" : "ok",
        tag: d.stopped.length ? `${d.stopped.length} stopped` : d.unhealthy.length ? `${d.unhealthy.length} unhealthy` : "Healthy",
        line: `${d.running} of ${d.containers} running${d.project ? ` · Omnex self-host` : ""}${d.unhealthy.length ? ` · ${d.unhealthy.join(", ")} unhealthy` : ""}`,
      };
    case "tailscale":
      if (!t.installed) return { tone: s.tailnet ? "bad" : "off", tag: "Not installed", line: "Install and sign in from here" };
      if (!t.connected) return { tone: "bad", tag: t.state === "NeedsLogin" ? "Signed out" : "Disconnected", line: `Tailscale is ${t.state || "off"}` };
      return { tone: t.health.length || t.unsafeFunnel ? "warn" : "ok", tag: "Connected", line: `${t.peersOnline + 1} of ${t.peers + 1} devices online · Serve ${t.serveOn ? "on" : "off"}` };
    case "sync":
      if (!s.url) return { tone: "off", tag: "Not set up", line: "Connect this computer to your server" };
      return { tone: s.reachable ? "ok" : "bad", tag: s.reachable ? "Reachable" : "Not reachable", line: `${s.url.replace(/^https?:\/\//, "")}${s.latencyMs != null ? ` · ${Math.round(s.latencyMs)} ms` : ""}` };
    case "devices":
      return {
        tone: !ov.link.host ? "off" : ov.link.running ? "ok" : "warn",
        tag: ov.link.host ? (ov.link.running ? "On" : "Off") : "Not this PC",
        line: ov.link.host ? `Phone host on this PC${ov.link.running ? ` · live link on port ${ov.link.port}` : ""}` : ov.link.serverPc ? `Server PC: ${ov.link.serverPc}` : "Phones use the sync server",
      };
    case "backups": {
      if (!ov.hosts) return { tone: "off", tag: "Server PC", line: "Server backups run on the server computer" };
      const age = ov.backups.lastAt ? Date.now() - ov.backups.lastAt : null;
      return { tone: age == null || age > 48 * 3_600_000 ? "warn" : "ok", tag: age == null ? "None yet" : age > 48 * 3_600_000 ? "Old" : "Done", line: `${ov.backups.lastAt ? `Last ${ago(ov.backups.lastAt)}` : "No backups yet"} · ${ov.backups.count} kept · nightly ${ov.backups.scheduled ? "on" : "off"}` };
    }
    case "tracking":
      return { tone: ov.incidents.length ? "bad" : "ok", tag: ov.incidents.length ? `${ov.incidents.length} open` : "Normal", line: `${ov.incidents.length} open incident${ov.incidents.length === 1 ? "" : "s"} · a sample every minute` };
  }
}

/** The page-level action for looks 3 and 4: back up the server (on the server PC) or check again. */
function PagePrimary({ ov, reload }: { ov: Overview | null; reload: () => void }) {
  const act = useAction();
  const can = !!ov?.hosts && ov.backups.found;
  return (
    <>
      {act.note && <span className="sv-head-note">{act.note}</span>}
      {can ? (
        <button className="btn btn-sm btn-primary" disabled={act.busy === "backup"} onClick={() => void act.run("backup", () => server.backupNow(() => {}).then(reload), "Backup finished.")}>
          <SIcon n="backup" s={14} /> {act.busy === "backup" ? "Backing up…" : "Back up now"}
        </button>
      ) : (
        <button className="btn btn-sm btn-primary" onClick={reload}>
          <SIcon n="restart" s={14} /> Check now
        </button>
      )}
    </>
  );
}

function TopBar({ ov, sub, right, onWarn }: { ov: Overview | null; sub: string; right: ReactNode; onWarn?: () => void }) {
  return (
    <header className="sv-top">
      <span className="sv-top-ico ss-dup">
        <SIcon n="server" s={17} />
      </span>
      <h1 className="ss-dup">Server</h1>
      <span className="sv-top-sub">{sub}</span>
      <span className="grow" />
      {/* Clean Slate: the buttons move to the hub's title row (the hub title replaces "Server"). */}
      <HubActions>
        <WarnTag ov={ov} onClick={onWarn} />
        {right}
      </HubActions>
    </header>
  );
}

function MiniSpark({ points, tone = "accent" }: { points: Point[]; tone?: "accent" | "teal" }) {
  if (points.length < 2) return <span className="sv-spark-empty" />;
  const vals = points.map((p) => p.value);
  const max = Math.max(...vals, 1e-9);
  const min = Math.min(...vals);
  const d = vals.map((v, i) => `${i ? "L" : "M"}${((i / (vals.length - 1)) * 100).toFixed(1)},${(22 - ((v - min) / (max - min || 1)) * 20).toFixed(1)}`).join("");
  return (
    <svg className={"sv-spark t-" + tone} viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden>
      <path d={d} />
    </svg>
  );
}

// ---------------------------------------------------------------- 1. Tabbed Console

export function TabsLook(p: LookProps) {
  const [primary, setPrimary] = useState<ReactNode>(null);
  useTick();
  const ov = p.ov;
  const go = (t: ServerTab) => {
    setPrimary(null);
    p.setTab(t);
  };
  const counts: Partial<Record<ServerTab, ReactNode>> = ov
    ? {
        docker: ov.docker.engineRunning ? (
          <>
            <em>{ov.docker.containers}</em>
            {(ov.docker.unhealthy.length > 0 || ov.docker.stopped.length > 0) && (
              <span className="c-warn" aria-label="needs attention">
                <SIcon n="warnc" s={12} w={2} />
              </span>
            )}
          </>
        ) : null,
        tailscale: ov.tailscale.connected ? <em>{`${ov.tailscale.peersOnline + 1}/${ov.tailscale.peers + 1}`}</em> : null,
        tracking: ov.incidents.length ? <em className="c-warn">{ov.incidents.length}</em> : null,
      }
    : {};
  return (
    <>
      <TopBar
        ov={ov}
        sub={`${host(ov)} · ${role(ov)} · ${checked(ov)}`}
        onWarn={() => go("overview")}
        right={
          <>
            <button className="btn btn-sm sv-ghost" onClick={() => go("sync")}>
              <SIcon n="book" s={14} /> Server guide
            </button>
            {primary}
          </>
        }
      />
      <nav className="sv-tabs" role="tablist" aria-label="Server">
        {SECTIONS.map((t) => (
          <button key={t.id} role="tab" aria-selected={p.tab === t.id} className={p.tab === t.id ? "on" : ""} onClick={() => go(t.id)}>
            <SIcon n={t.icon} s={14} />
            {t.label}
            {counts[t.id]}
          </button>
        ))}
      </nav>
      <div className="sv-body" key={p.tab}>
        <Section id={p.tab} setPrimary={setPrimary} look={p} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- 2. Section Rail

const DOCKER_SUBS: { id: DockerView | "hub"; label: string }[] = [
  { id: "containers", label: "Containers" },
  { id: "images", label: "Images" },
  { id: "volumes", label: "Volumes" },
  { id: "compose", label: "Compose stack" },
  { id: "hub", label: "Docker Hub" },
];
const TS_SUBS = [
  { id: "sv-ts-device", label: "This device" },
  { id: "sv-ts-devices", label: "Devices" },
  { id: "sv-ts-serve", label: "Serve and Funnel" },
  { id: "sv-ts-account", label: "Routing and account" },
];

export function RailLook(p: LookProps) {
  const [primary, setPrimary] = useState<ReactNode>(null);
  const [dsub, setDsub] = useState<DockerView | "hub">("containers");
  const [anchor, setAnchor] = useState<string | null>(null);
  const [up, setUp] = useState<number | null>(null);
  useTick();
  useEffect(() => void server.tracking().then((t) => setUp(t.last?.hostUptimeSecs ?? null)).catch(() => {}), []);
  useEffect(() => {
    if (anchor) window.setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }, [anchor]);
  const ov = p.ov;
  const go = (t: ServerTab) => {
    setPrimary(null);
    setAnchor(null);
    p.setTab(t);
  };
  const item = (id: ServerTab, right?: ReactNode) => (
    <button key={id} className={"sv-snav-i" + (p.tab === id ? " on" : "")} onClick={() => go(id)}>
      <SIcon n={iconOf(id)} s={15} />
      <span>{label(id)}</span>
      {right != null && <em>{right}</em>}
    </button>
  );
  const sum = summary(ov, p.tab);
  const title = p.tab === "docker" ? (DOCKER_SUBS.find((s) => s.id === dsub)?.label ?? "Docker") : label(p.tab);
  const d = ov?.docker;
  return (
    <div className="sv-rail">
      <nav className="sv-snav" aria-label="Server sections">
        <div className="sv-snav-h">
          <Tile n="server" s={36} i={18} />
          <div className="col">
            <b>Server</b>
            <small className="muted">
              {host(ov)}
              {up != null ? ` · up ${duration(up)}` : ""}
            </small>
          </div>
        </div>
        <div className="sv-snav-st">
          <WarnTag ov={ov} onClick={() => go("overview")} />
          <small className="muted">{checked(ov).replace(/^c/, "C")}</small>
        </div>
        {item("overview")}
        <div className="sv-cap">Services</div>
        {item(
          "docker",
          d?.engineRunning ? (
            <>
              {(d.unhealthy.length > 0 || d.stopped.length > 0) && <SIcon n="warnc" s={12} w={2} className="c-warn" />}
              {d.containers}
            </>
          ) : undefined,
        )}
        {p.tab === "docker" &&
          DOCKER_SUBS.map((s) => (
            <button key={s.id} className={"sv-snav-i sub" + (dsub === s.id ? " on" : "")} onClick={() => setDsub(s.id)}>
              <span>{s.label}</span>
            </button>
          ))}
        {item("tailscale", ov?.tailscale.connected ? `${ov.tailscale.peersOnline + 1}/${ov.tailscale.peers + 1}` : undefined)}
        {p.tab === "tailscale" &&
          TS_SUBS.map((s) => (
            <button key={s.id} className={"sv-snav-i sub" + (anchor === s.id ? " on" : "")} onClick={() => setAnchor(s.id)}>
              <span>{s.label}</span>
            </button>
          ))}
        {item("sync", ov ? <SIco tone={summary(ov, "sync").tone} s={13} /> : undefined)}
        {item("devices", ov?.link.running ? "on" : undefined)}
        <div className="sv-cap">Care</div>
        {item("backups", ov?.backups.lastAt ? new Date(ov.backups.lastAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : undefined)}
        {item("tracking", ov?.incidents.length ? `${ov.incidents.length} open` : undefined)}
        <div className="grow" />
        <div className="sv-snav-f">
          <button className="sv-snav-i" onClick={() => go("sync")}>
            <SIcon n="book" s={15} />
            <span>Server guide</span>
          </button>
          <button className="sv-snav-i" onClick={() => void openUrl(KIT_URL)}>
            <SIcon n="kit" s={15} />
            <span>Download server kit</span>
          </button>
        </div>
      </nav>
      <main className="sv-rail-main">
        <div className="sv-bighead">
          <div className="col grow">
            <h1>{title}</h1>
            <small className="muted">{sum.line}</small>
          </div>
          {primary}
        </div>
        <div key={p.tab}>
          <Section id={p.tab} setPrimary={setPrimary} look={p} docker={{ view: dsub === "hub" ? "containers" : dsub, cards: true, hub: dsub === "hub" }} />
        </div>
      </main>
    </div>
  );
}

// ---------------------------------------------------------------- 3. One Page

const OPEN_KEY = "omnex.serverOpen";

export function OnePageLook(p: LookProps) {
  const [open, setOpenState] = useState<ServerTab[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(OPEN_KEY) || "null");
      if (Array.isArray(v)) return v;
    } catch {
      /* default */
    }
    return ["tracking"];
  });
  const [prims, setPrims] = useState<Partial<Record<ServerTab, ReactNode>>>({});
  const firstJump = useRef(true);
  const [trk, setTrk] = useState<TrackingInfo | null>(null);
  const act = useAction();
  useTick();
  useServerLoad(() => void server.tracking().then(setTrk).catch(() => {}), 60_000);
  const cpu = useSeries("server.cpu", "host", "24h");
  const mem = useSeries("server.mem", "host", "24h");
  const lat = useSeries("server.latency", "sync", "24h");
  const setOpen = (v: ServerTab[]) => {
    setOpenState(v);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(v));
    } catch {
      /* ignore */
    }
  };
  const rows = SECTIONS.filter((s) => s.id !== "overview");
  const jump = (id: ServerTab) => {
    if (id === "overview") return document.getElementById("sv-one-top")?.scrollIntoView({ behavior: "smooth" });
    if (!open.includes(id)) setOpen([...open, id]);
    window.setTimeout(() => document.getElementById(`sv-one-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  useEffect(() => {
    if (firstJump.current) { firstJump.current = false; return; }
    if (p.tab !== "overview") jump(p.tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.tab]);
  const ov = p.ov;
  const all = open.length >= rows.length;
  const first = ov?.alerts[0];
  const s = trk?.last ?? null;
  const disk = s?.disks[s.disks.length - 1];
  const warnN = ov ? ov.alerts.filter((a) => a.level !== "info").length : 0;
  return (
    <>
      <TopBar
        ov={ov}
        sub={`${host(ov)} · everything on one page · ${checked(ov)}`}
        right={
          <>
            <button className="btn btn-sm sv-ghost" onClick={() => setOpen(all ? [] : rows.map((r) => r.id))}>
              <SIcon n="chevR" s={13} className={all ? "sv-rot-up" : "sv-rot-down"} /> {all ? "Collapse all" : "Expand all"}
            </button>
            <PagePrimary ov={ov} reload={p.reload} />
          </>
        }
      />
      <div className="sv-chips" role="navigation" aria-label="Jump to a section">
        {SECTIONS.map((c) => (
          <button key={c.id} className="sv-jchip" onClick={() => jump(c.id)}>
            <SIco tone={summary(ov, c.id).tone === "busy" ? "off" : summary(ov, c.id).tone} s={13} /> {c.label}
          </button>
        ))}
        <span className="grow" />
        <span className="muted small">Jump to a section</span>
      </div>
      <div className="sv-one" id="sv-one-top">
        <div className={"sv-banner" + (warnN ? " warn" : "")}>
          <SIco tone={!ov ? "busy" : warnN ? (ov.alerts.some((a) => a.level === "bad") ? "bad" : "warn") : "ok"} s={26} />
          <div className="col grow">
            <b className="sv-banner-t">{!ov ? "Checking your server…" : warnN ? `${host(ov)} is running, with ${warnN} warning${warnN === 1 ? "" : "s"}` : `${host(ov)} is healthy`}</b>
            <small className="muted">{first ? `${first.title}. ${first.detail}` : ov ? "Everything else is healthy." : ""}</small>
            {first && (
              <div className="row sv-banner-acts">
                {first.fix && (
                  <button className="btn btn-sm sv-ghost" disabled={!!act.busy} onClick={() => void act.run("fix", () => server.fix(first.fix!).then(p.reload), "Repaired.")}>
                    Repair
                  </button>
                )}
                <button className="btn btn-sm sv-ghost" onClick={() => jump(first.tab)}>
                  Open {label(first.tab)}
                </button>
                {act.note}
              </div>
            )}
          </div>
          <div className="sv-banner-m">
            <div>
              <small className="muted">CPU</small>
              <b>{s ? `${Math.round(s.hostCpu)}%` : "—"}</b>
              <MiniSpark points={cpu} />
            </div>
            <div>
              <small className="muted">Memory</small>
              <b>{s ? `${(s.memUsed / 1e9).toFixed(1)} GB` : "—"}</b>
              <MiniSpark points={mem} tone="teal" />
            </div>
            <div>
              <small className="muted">Disk</small>
              <b>{disk ? `${Math.round(disk.usedPct)}%` : "—"}</b>
              <Meter pct={disk?.usedPct ?? 0} tone="accent" className="sv-banner-meter" />
            </div>
            <div>
              <small className="muted">Sync latency</small>
              <b>{ov?.sync.latencyMs != null ? `${Math.round(ov.sync.latencyMs)} ms` : "—"}</b>
              <MiniSpark points={lat} />
            </div>
          </div>
        </div>
        {rows.map((r) => {
          const isOpen = open.includes(r.id);
          const sm = summary(ov, r.id);
          return (
            <section key={r.id} id={`sv-one-${r.id}`} className={"sv-fold" + (isOpen ? " open" : "")}>
              <div className="sv-fold-h">
                <button className="sv-fold-btn" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? open.filter((x) => x !== r.id) : [...open, r.id])}>
                  <SIcon n="chevR" s={14} className={"sv-chev" + (isOpen ? " open" : "")} />
                  <Tile n={r.icon} s={32} i={16} />
                  <b>{r.label}</b>
                  <span className="muted sv-fold-line">{sm.line}</span>
                </button>
                <Tag tone={sm.tone}>{sm.tag}</Tag>
                {isOpen ? prims[r.id] : (
                  <button className="btn btn-sm sv-ghost" onClick={() => setOpen([...open, r.id])}>
                    Open
                  </button>
                )}
              </div>
              {isOpen && (
                <div className="sv-fold-b">
                  <Section id={r.id} setPrimary={(n) => setPrims((x) => ({ ...x, [r.id]: n }))} look={p} />
                </div>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- 4. Status Wall

function WallTile(props: { icon: string; title: string; badge?: ReactNode; right?: ReactNode; onOpen: () => void; children: ReactNode }) {
  return (
    <section className="card sv-card sv-wtile" role="button" tabIndex={0} onClick={props.onOpen} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && props.onOpen()}>
      <div className="sv-card-h">
        <SIcon n={props.icon} s={15} className="sv-card-ico" />
        <h3>{props.title}</h3>
        {props.badge}
        <span className="grow" />
        {props.right && <span className="muted small">{props.right}</span>}
        <SIcon n="chevR" s={13} className="sv-dim" />
      </div>
      {props.children}
    </section>
  );
}

function Big({ v, unit, sub }: { v: ReactNode; unit?: string; sub?: string }) {
  return (
    <div className="sv-big">
      <b>
        {v}
        {unit && <small>{unit}</small>}
      </b>
      {sub && <span className="muted small">{sub}</span>}
    </div>
  );
}

export function WallLook(p: LookProps) {
  const [panel, setPanel] = useState<{ id: ServerTab; title: string } | null>(null);
  const firstPanel = useRef(true);
  const [prim, setPrim] = useState<ReactNode>(null);
  const [trk, setTrk] = useState<TrackingInfo | null>(null);
  const [ts, setTs] = useState<TsStatus | null>(null);
  const [bk, setBk] = useState<BackupsInfo | null>(null);
  const [dk, setDk] = useState<DockerInfo | null>(null);
  const [cts, setCts] = useState<Container[]>([]);
  const [fleet, setFleet] = useState<FleetStatus | null>(null);
  const [up30, setUp30] = useState<number | null>(null);
  useTick();
  useServerLoad(() => {
    void server.tracking().then(setTrk).catch(() => {});
    void server.ts().then(setTs).catch(() => {});
    void server.backups().then(setBk).catch(() => {});
    void server.dockerInfo().then((d) => {
      setDk(d);
      if (d.engineRunning) void server.containers().then(setCts).catch(() => {});
    });
    void invoke<FleetStatus>("fleet_status").then(setFleet).catch(() => {});
    void server.series("server.up", "sync", 30 * 86_400_000, 30 * 86_400_000).then((x) => setUp30(x.length ? x[0].value * 100 : null)).catch(() => {});
  }, 30_000);
  const cpu = useSeries("server.cpu", "host", "24h");
  const mem = useSeries("server.mem", "host", "24h");
  const lat = useSeries("server.latency", "sync", "24h");
  useEffect(() => {
    if (!panel) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setPanel(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [panel]);
  useEffect(() => {
    if (firstPanel.current) { firstPanel.current = false; return; }
    if (p.tab !== "overview") setPanel({ id: p.tab, title: label(p.tab) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.tab]);
  const ov = p.ov;
  const s = trk?.last ?? null;
  const open = (id: ServerTab, title: string) => {
    setPrim(null);
    setPanel({ id, title });
  };
  const memGb = s && s.memTotal ? s.memTotal / 1e9 : 0;
  const disk = s?.disks[s.disks.length - 1];
  const df = (k: string) => dk?.disk.find((x) => x.kind === k)?.size ?? "—";
  const sm = (id: ServerTab) => summary(ov, id);
  const nOpen = ov?.alerts.filter((a) => a.level !== "info").length ?? 0;
  const peers = ts ? [...(ts.me ? [{ ...ts.me, me: true }] : []), ...ts.peers.map((x) => ({ ...x, me: false }))].slice(0, 4) : [];
  const osIcon = (os: string) => (/android|ios/i.test(os) ? "phone" : /mac/i.test(os) ? "mac" : "pc");
  return (
    <>
      <TopBar
        ov={ov}
        sub={`${host(ov)} · live · updated ${checked(ov).replace("checked ", "")}`}
        right={
          <>
            <button className="btn btn-sm sv-ghost" onClick={() => open("sync", "Sync server")}>
              <SIcon n="book" s={14} /> Server guide
            </button>
            <PagePrimary ov={ov} reload={p.reload} />
          </>
        }
      />
      <div className="sv-wall">
        <WallTile icon="cloud" title="Sync server" badge={<Tag tone={sm("sync").tone}>{sm("sync").tag}</Tag>} onOpen={() => open("sync", "Sync server")}>
          <Big v={ov?.sync.latencyMs != null ? Math.round(ov.sync.latencyMs) : "—"} unit={ov?.sync.latencyMs != null ? "ms" : undefined} sub="From this PC" />
          <LineChart points={lat} rangeMs={86_400_000} stepMs={15 * 60_000} fmt={(v) => `${Math.round(v)} ms`} label="Sync server answer time, last 24 hours" height={92} />
          <span className="muted small mono sv-ell">{ov?.sync.url.replace(/^https?:\/\//, "") || "No sync server set up"}</span>
        </WallTile>
        <WallTile icon="docker" title="Docker" badge={<Tag tone={sm("docker").tone}>{sm("docker").tag}</Tag>} onOpen={() => open("docker", "Docker")}>
          <Big v={ov?.docker.engineRunning ? `${ov.docker.running} / ${ov.docker.containers}` : ov?.docker.installed ? "Stopped" : "—"} unit={ov?.docker.engineRunning ? "running" : undefined} sub={ov?.docker.project ? "Omnex self-host · engine running" : ov?.docker.installed ? "Docker on this computer" : "Not installed"} />
          <div className="sv-dots" aria-label="Container health">
            {cts.slice(0, 24).map((c) => (
              <i key={c.id} className={"t-" + ctTone(c)} title={`${c.name}: ${c.health ?? c.state}`} />
            ))}
          </div>
          {cts.filter((c) => ctTone(c) !== "ok" && c.project === ov?.docker.project).slice(0, 1).map((c) => <Line key={c.id} lead={<SIco tone="warn" s={14} />} label={c.name} right={c.health ?? c.state} tone="warn" />)}
          <Line icon="layers" label="Images" right={df("Images")} />
          <Line icon="database" label="Volumes" right={df("Local Volumes")} />
        </WallTile>
        <WallTile icon="tailscale" title="Tailscale" badge={<Tag tone={sm("tailscale").tone}>{sm("tailscale").tag}</Tag>} onOpen={() => open("tailscale", "Tailscale")}>
          <Big v={ov?.tailscale.connected ? `${ov.tailscale.peersOnline + 1} / ${ov.tailscale.peers + 1}` : "—"} unit={ov?.tailscale.connected ? "online" : undefined} sub={ts?.tailnet ? `${ts.tailnet}${ts.exitNode ? ` · exit node ${ts.exitNode}` : " · no exit node"}` : "Private network for your devices"} />
          {peers.map((d) => <Line key={d.id || d.name} icon={osIcon(d.os)} label={d.name} right={d.me ? "This device" : d.online ? "Online" : d.lastSeen ? ago(Date.parse(d.lastSeen)) : "Offline"} tone={d.online && !d.me ? "ok" : undefined} />)}
          {ov?.tailscale.serveOn != null && <Line icon="lock" label="Serve · sync server" right={ov.tailscale.serveOn ? "On" : "Off"} tone={ov.tailscale.serveOn ? "ok" : "bad"} />}
        </WallTile>
        <WallTile icon="phone" title="Phone link and PCs" badge={<Tag tone={sm("devices").tone}>{sm("devices").tag}</Tag>} onOpen={() => open("devices", "Phone and PCs")}>
          <Big v={fleet ? fleet.devices.length : "—"} unit="devices" sub={ov?.link.host ? `Live link host on ${host(ov)}` : ov?.link.serverPc ? `Server PC: ${ov.link.serverPc}` : "On your Omnex account"} />
          {(fleet?.devices ?? []).slice(0, 4).map((d) => (
            <Line key={d.id} icon={d.platform === "android" ? "phone" : d.platform === "mac" ? "mac" : "pc"} label={d.name} right={d.me ? "This device" : Date.now() - d.at < 15 * 60_000 ? "Active now" : ago(d.at)} tone={!d.me && Date.now() - d.at < 15 * 60_000 ? "ok" : undefined} />
          ))}
        </WallTile>
        <WallTile icon="pulse" title="CPU" right="24 h" onOpen={() => open("tracking", "Tracking")}>
          <Big v={s ? Math.round(s.hostCpu) : "—"} unit="%" sub={cpu.length ? `Average ${Math.round(cpu.reduce((t, x) => t + x.value, 0) / cpu.length)}% · peak ${Math.round(Math.max(...cpu.map((x) => x.value)))}%` : "No history yet"} />
          <LineChart points={cpu} rangeMs={86_400_000} stepMs={15 * 60_000} max={100} fmt={(v) => `${Math.round(v)}%`} label="CPU, last 24 hours" height={110} />
        </WallTile>
        <WallTile icon="layers" title="Memory" right="24 h" onOpen={() => open("tracking", "Tracking")}>
          <Big v={s ? (s.memUsed / 1e9).toFixed(1) : "—"} unit={memGb ? `GB of ${memGb.toFixed(0)} GB` : undefined} sub={s ? `Containers use ${fmtMiB(s.containers.reduce((t, c) => t + c.memBytes, 0))}` : ""} />
          <LineChart points={mem.map((x) => ({ ts: x.ts, value: (x.value / 100) * memGb }))} rangeMs={86_400_000} stepMs={15 * 60_000} max={memGb || undefined} fmt={(v) => `${v.toFixed(0)} GB`} label="Memory, last 24 hours" height={110} tone="teal" />
        </WallTile>
        <WallTile icon="database" title="Disk" right={disk?.mount} onOpen={() => open("tracking", "Tracking")}>
          <Big v={disk ? Math.round(disk.usedPct) : "—"} unit="%" sub={disk ? `${fmtBytes(disk.freeBytes)} free` : ""} />
          <Meter pct={disk?.usedPct ?? 0} tone={(disk?.usedPct ?? 0) >= 90 ? "bad" : "accent"} className="sv-disk" />
          <Line icon="layers" label="Docker images" right={df("Images")} />
          <Line icon="database" label="Docker volumes" right={df("Local Volumes")} />
          <Line icon="backup" label="Backups" right={bk?.dir ? fmtBytes(bk.totalBytes) : "—"} />
        </WallTile>
        <WallTile icon="clock" title="Uptime" right="30 days" onOpen={() => open("tracking", "Tracking")}>
          <Big v={s ? duration(s.hostUptimeSecs) : "—"} sub={`Sync server up ${up30 == null ? "—" : `${up30.toFixed(up30 >= 99 ? 2 : 1)}%`} this month · ${ov?.incidents.length ?? 0} open incident${ov?.incidents.length === 1 ? "" : "s"}`} />
        </WallTile>
        <WallTile icon="backup" title="Backups" badge={<Tag tone={sm("backups").tone}>{sm("backups").tag}</Tag>} onOpen={() => open("backups", "Backups")}>
          <Big v={bk?.lastAt ? new Date(bk.lastAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "—"} sub={bk?.lastAt ? `${ago(bk.lastAt)} · ${fmtBytes(bk.items[0].dbBytes + (bk.items[0].filesBytes ?? 0))}` : ov?.hosts ? "No backups yet" : "Runs on the server PC"} />
          <span className="grow" />
          <Line icon="clock" label="Next" right={bk?.schedule.nextRun ?? (bk?.schedule.on ? "Tonight" : "Off")} />
          <Line icon="layers" label="Kept" right={bk ? `${bk.items.length} · ${fmtBytes(bk.totalBytes)}` : "—"} />
          <Line icon="folder" label="Folder" right={bk?.dir ? <span className="mono">…\{bk.dir.split(/[\\/]/).slice(-1)[0]}\backups</span> : "—"} />
        </WallTile>
        <WallTile icon="bell" title="Alerts" badge={nOpen ? <Tag tone={ov?.alerts.some((a) => a.level === "bad") ? "bad" : "warn"}>{nOpen} open</Tag> : <Tag tone="ok">All clear</Tag>} onOpen={() => open("overview", "Overview")}>
          <Big v={ov ? ov.alerts.length : "—"} unit="open" />
          <span className="grow" />
          {(ov?.alerts ?? []).slice(0, 3).map((a, i) => <Line key={i} lead={<SIco tone={a.level === "bad" ? "bad" : a.level === "warn" ? "warn" : "accent"} s={14} />} label={a.title} />)}
        </WallTile>
        <WallTile icon="warnc" title="Incidents" right="This month" onOpen={() => open("tracking", "Tracking")}>
          <Big v={trk ? trk.open.length : "—"} unit="open" sub={trk ? `${trk.history.length} resolved` : ""} />
          <span className="grow" />
          {[...(trk?.open ?? []), ...(trk?.history ?? [])].slice(0, 3).map((i) => <Line key={i.key + i.startedAt} lead={<SIco tone={i.resolvedAt ? "ok" : "bad"} s={14} />} label={i.title} right={new Date(i.startedAt).toLocaleDateString([], { month: "short", day: "numeric" })} />)}
        </WallTile>
        <WallTile icon="kit" title="Setup" right="Self-host" onOpen={() => open("sync", "Sync server")}>
          <Big v={`Omnex ${p.version}`} sub={ov?.hosts ? "This computer runs your sync server" : "Connected to your sync server"} />
          <span className="grow" />
          <Line icon="book" label="Private server guide" right={<SIcon n="chevR" s={13} />} />
          <Line icon="download" label="Server kit" right={<SIcon n="chevR" s={13} />} />
          <Line icon="route" label="Change server" right={<SIcon n="chevR" s={13} />} />
        </WallTile>
      </div>
      {panel && (
        <div className="sv-drawer-back" onClick={() => setPanel(null)}>
          <aside className="sv-drawer" role="dialog" aria-label={panel.title} onClick={(e) => e.stopPropagation()}>
            <div className="sv-drawer-h">
              <Tile n={iconOf(panel.id)} s={30} i={16} />
              <h2>{panel.title}</h2>
              <span className="grow" />
              {prim}
              <IconBtn icon="badc" title="Close" onClick={() => setPanel(null)} />
            </div>
            <div className="sv-drawer-b" key={panel.id}>
              <Section id={panel.id} setPrimary={setPrim} look={{ ...p, setTab: (t) => open(t, label(t)) }} />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- 5. Service Explorer

type Sel = { kind: "section"; id: ServerTab; dview?: DockerView } | { kind: "container"; name: string } | { kind: "device"; id: string };

export function ExplorerLook(p: LookProps) {
  const [sel, setSel] = useState<Sel>({ kind: "section", id: p.tab });
  const [prim, setPrim] = useState<ReactNode>(null);
  const [cts, setCts] = useState<Container[]>([]);
  const [stats, setStats] = useState<Stat[]>([]);
  const [projects, setProjects] = useState<ComposeProject[]>([]);
  const [ts, setTs] = useState<TsStatus | null>(null);
  const [q, setQ] = useState("");
  const [fold, setFold] = useState<Record<string, boolean>>({});
  useTick();
  const loadDocker = () => {
    void server.containers().then(setCts).catch(() => setCts([]));
    void server.compose().then(setProjects).catch(() => setProjects([]));
  };
  useServerLoad(() => {
    loadDocker();
    void server.ts().then(setTs).catch(() => {});
  }, 15_000);
  useEffect(() => {
    if (!p.ov?.docker.engineRunning) return;
    const tick = () => void server.stats().then(setStats).catch(() => {});
    tick();
    const t = window.setInterval(tick, 10_000);
    return () => window.clearInterval(t);
  }, [p.ov?.docker.engineRunning]);
  useEffect(() => setSel({ kind: "section", id: p.tab }), [p.tab]);
  const ov = p.ov;
  const choose = (s: Sel) => {
    setPrim(null);
    setSel(s);
  };
  const omnex = projects.find((x) => x.omnex) ?? null;
  const inStack = cts.filter((c) => c.project === omnex?.name);
  const others = cts.filter((c) => c.project !== omnex?.name);
  const stat = (n: string) => stats.find((x) => x.name === n);
  const ql = q.trim().toLowerCase();
  const match = (t: string) => !ql || t.toLowerCase().includes(ql);
  const isSel = (s: Sel) => JSON.stringify(s) === JSON.stringify(sel);
  const node = (s: Sel, icon: ReactNode, text: string, right?: ReactNode, opts: { depth?: number; fold?: string; tone?: Tone } = {}) =>
    match(text) || opts.fold ? (
      <div key={JSON.stringify(s) + text} className={"sv-tnode d" + (opts.depth ?? 0) + (isSel(s) ? " on" : "")}>
        {opts.fold ? (
          <button className="sv-tfold" aria-label={fold[opts.fold] ? "Expand" : "Collapse"} onClick={() => setFold((f) => ({ ...f, [opts.fold!]: !f[opts.fold!] }))}>
            <SIcon n="chevR" s={12} className={"sv-chev" + (fold[opts.fold] ? "" : " open")} />
          </button>
        ) : (
          <span className="sv-tfold" />
        )}
        <button className="sv-tlabel" onClick={() => choose(s)}>
          {icon}
          <span className="sv-ell grow">{text}</span>
          {right != null && <em className={opts.tone ? `c-${opts.tone}` : undefined}>{right}</em>}
        </button>
      </div>
    ) : null;
  const sec = (id: ServerTab, right?: ReactNode, opts: { depth?: number; fold?: string; tone?: Tone; text?: string } = {}) => node({ kind: "section", id }, <SIcon n={iconOf(id)} s={14} />, opts.text ?? label(id), right, opts);
  const ctNode = (c: Container, depth: number) => {
    const t = ctTone(c);
    const st = stat(c.name);
    return node({ kind: "container", name: c.name }, <SIco tone={t} s={13} />, c.name, c.state === "running" ? (st ? `${st.cpuPct.toFixed(1)}%` : "") : c.state, { depth, tone: t === "warn" || t === "bad" ? "warn" : undefined });
  };
  const devices: (TsNode & { me?: boolean })[] = ts ? [...(ts.me ? [{ ...ts.me, me: true }] : []), ...ts.peers] : [];
  const osIcon = (os: string) => (/android|ios/i.test(os) ? "phone" : /mac/i.test(os) ? "mac" : "pc");
  const selCt = sel.kind === "container" ? cts.find((c) => c.name === sel.name) : undefined;
  const selDev = sel.kind === "device" ? devices.find((d) => (d.id || d.name) === sel.id) : undefined;
  const warnN = ov?.alerts.filter((a) => a.level !== "info").length ?? 0;
  return (
    <div className="sv-explorer">
      <nav className="sv-tree" aria-label="Server, services, containers and devices">
        <div className="sv-tree-h">
          <div className="col grow">
            <b>Server</b>
            <small className="muted">
              {host(ov)} · {ov?.tailscale.connected ? `${ov.tailscale.peersOnline + 1} devices online` : role(ov)}
            </small>
          </div>
          <IconBtn icon="restart" title="Refresh" onClick={() => { p.reload(); loadDocker(); }} />
        </div>
        <label className="sv-search sv-tree-search">
          <SIcon n="search" s={14} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a service, container or device" aria-label="Find a service, container or device" />
        </label>
        <div className="sv-cap">This server</div>
        {node({ kind: "section", id: "overview" }, <SIcon n="pc" s={14} />, host(ov), warnN ? `${warnN} warning${warnN === 1 ? "" : "s"}` : "All good", { tone: warnN ? "warn" : undefined })}
        <div className="sv-cap">Services</div>
        {sec("sync", ov?.sync.latencyMs != null ? `${Math.round(ov.sync.latencyMs)} ms` : ov?.sync.url ? "Down" : "Not set up", { tone: ov?.sync.reachable === false ? "bad" : undefined })}
        {sec("docker", ov?.docker.engineRunning ? "Running" : ov?.docker.installed ? "Stopped" : "Not installed", { fold: "docker", text: "Docker Engine", tone: ov?.docker.installed && !ov.docker.engineRunning ? "bad" : undefined })}
        {!fold.docker && omnex && node({ kind: "section", id: "docker", dview: "containers" }, <SIcon n="stack" s={14} />, "Omnex self-host", `${omnex.running}/${omnex.total}`, { depth: 1, fold: "stack" })}
        {!fold.docker && omnex && !fold.stack && inStack.map((c) => ctNode(c, 2))}
        {!fold.docker && others.length > 0 && node({ kind: "section", id: "docker", dview: "containers" }, <SIcon n="layers" s={14} />, "Other containers", String(others.length), { depth: 1, fold: "others" })}
        {!fold.docker && !fold.others && others.map((c) => ctNode(c, 2))}
        {sec("tailscale", ov?.tailscale.connected ? "Connected" : ov?.tailscale.installed ? "Off" : "Not installed", { fold: "ts", tone: ov?.tailscale.installed && !ov.tailscale.connected ? "bad" : undefined })}
        {!fold.ts && devices.map((d) => node({ kind: "device", id: d.id || d.name }, <SIcon n={osIcon(d.os)} s={14} />, d.name, d.me ? "This device" : d.online ? "Online" : "Offline", { depth: 1, tone: d.online && !d.me ? "ok" : undefined }))}
        {sec("devices", ov?.link.running ? `On · ${ov.link.port}` : ov?.link.host ? "Off" : "Not this PC", { text: "Phone link and PCs" })}
        <div className="sv-cap">Care</div>
        {sec("backups", ov?.backups.lastAt ? new Date(ov.backups.lastAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ov?.hosts ? "None" : "—")}
        {sec("tracking", ov?.incidents.length ? `${ov.incidents.length} open` : "Normal", { tone: ov?.incidents.length ? "bad" : undefined })}
      </nav>
      <main className="sv-detail">
        {sel.kind === "container" && selCt ? (
          <ContainerDetail key={selCt.name} c={selCt} stat={stat(selCt.name)} project={selCt.project === omnex?.name ? "Omnex self-host" : selCt.project} onChanged={loadDocker} />
        ) : sel.kind === "device" && selDev ? (
          <DeviceDetail key={selDev.id} d={selDev} />
        ) : sel.kind === "section" ? (
          <>
            <div className="sv-dhead">
              <Tile n={sel.id === "overview" ? "pc" : iconOf(sel.id)} s={44} i={22} tone="accent" />
              <div className="col grow">
                <h1>{sel.id === "overview" ? host(ov) : sel.id === "docker" && sel.dview ? "Omnex self-host" : sel.id === "docker" ? "Docker Engine" : label(sel.id)}</h1>
                <small className="muted">{summary(ov, sel.id).line}</small>
              </div>
              <Tag tone={summary(ov, sel.id).tone}>{summary(ov, sel.id).tag}</Tag>
              {prim}
            </div>
            <div key={JSON.stringify(sel)}>
              <Section id={sel.id} setPrimary={setPrim} look={{ ...p, setTab: (t) => choose({ kind: "section", id: t }) }} docker={{ view: sel.dview }} />
            </div>
          </>
        ) : (
          <div className="sv-empty muted">That item is gone. Pick another one on the left.</div>
        )}
      </main>
    </div>
  );
}

function useLive(metric: string, account: string) {
  const [pts, setPts] = useState<Point[]>([]);
  useEffect(() => {
    const load = () => void server.series(metric, account, 2 * 3_600_000, 2 * 60_000).then(setPts).catch(() => setPts([]));
    load();
    const t = window.setInterval(load, 30_000);
    return () => window.clearInterval(t);
  }, [metric, account]);
  return pts;
}

function ContainerDetail({ c, stat, project, onChanged }: { c: Container; stat?: Stat; project: string | null; onChanged: () => void }) {
  const [tab, setTab] = useState<"overview" | "logs" | "inspect">("overview");
  const [ins, setIns] = useState<Inspect | null>(null);
  const act = useAction();
  const cpu = useLive("server.cpu", c.name);
  const mem = useLive("server.mem", c.name);
  useEffect(() => void server.inspect(c.name).then(setIns).catch(() => setIns(null)), [c.name, c.status]);
  const running = c.state === "running";
  const t = ctTone(c);
  const done = () => onChanged();
  const ports = c.ports.join(", ");
  return (
    <>
      <div className="sv-dhead">
        <Tile n="layers" s={44} i={22} tone="accent" />
        <div className="col grow">
          <h1 className="row">
            {c.name} <Tag tone={running ? (t === "warn" ? "warn" : "ok") : "off"} icon={running ? "play" : "stop"}>{c.state.charAt(0).toUpperCase() + c.state.slice(1)}</Tag>
          </h1>
          <small className="muted">
            {shortImage(c.image)}
            {project ? ` · ${project}` : ""}
            {ports ? ` · ${ports}` : ""}
          </small>
        </div>
        {running ? (
          <button className="btn btn-sm sv-ghost" disabled={!!act.busy} onClick={() => void act.run("stop", () => server.containerAction(c.name, "stop").then(done), `${c.name} stopped.`)}>
            <SIcon n="stop" s={14} /> Stop
          </button>
        ) : (
          <button className="btn btn-sm sv-ghost" disabled={!!act.busy} onClick={() => void act.run("start", () => server.containerAction(c.name, "start").then(done), `${c.name} started.`)}>
            <SIcon n="play" s={14} /> Start
          </button>
        )}
        <button className="btn btn-sm btn-primary" disabled={!!act.busy || !running} onClick={() => void act.run("restart", () => server.containerAction(c.name, "restart").then(done), `${c.name} restarted.`)}>
          <SIcon n="restart" s={14} /> {act.busy === "restart" ? "Restarting…" : "Restart"}
        </button>
      </div>
      <nav className="sv-tabs sv-dtabs" role="tablist" aria-label="Container">
        {(["overview", "logs", "inspect"] as const).map((x) => (
          <button key={x} role="tab" aria-selected={tab === x} className={tab === x ? "on" : ""} onClick={() => setTab(x)}>
            {x === "overview" ? "Overview" : x === "logs" ? "Logs" : "Inspect"}
          </button>
        ))}
      </nav>
      <div className="sv-tab">
        {act.note}
        {tab === "overview" && (
          <>
            <div className="card sv-card sv-props3">
              <div>
                <small className="muted">Status</small>
                <span className={t === "warn" ? "c-warn" : undefined}>{c.status}</span>
              </div>
              <div>
                <small className="muted">Health</small>
                <span className={c.health === "unhealthy" ? "c-warn" : undefined}>{c.health ? c.health.charAt(0).toUpperCase() + c.health.slice(1) : "No health check"}</span>
              </div>
              <div>
                <small className="muted">Image</small>
                <span className="mono sv-ell">{c.image}</span>
              </div>
              <div>
                <small className="muted">Ports</small>
                <span>{c.ports.length ? c.ports.map((x) => <span key={x} className="sv-port mono">{x}</span>) : "—"}</span>
              </div>
              <div>
                <small className="muted">Storage</small>
                <span className="sv-ell">{ins ? `${ins.mounts.length} mount${ins.mounts.length === 1 ? "" : "s"}` : "—"}</span>
              </div>
              <div>
                <small className="muted">Up</small>
                <span>
                  {upFor(c)}
                  {ins?.restartCount ? ` · ${ins.restartCount} restarts` : ""}
                </span>
              </div>
            </div>
            <div className="sv-g2">
              <Card title="CPU · live" icon="pulse" right={<span className="small">{stat && running ? `${stat.cpuPct.toFixed(1)}%` : "—"}</span>}>
                <LineChart points={cpu} rangeMs={2 * 3_600_000} stepMs={2 * 60_000} fmt={(v) => `${v.toFixed(1)}%`} label={`CPU of ${c.name}, last 2 hours`} height={120} />
              </Card>
              <Card title="Memory · live" icon="layers" right={<span className="small">{stat && running ? `${fmtMiB(stat.memBytes)} of ${fmtMiB(stat.memLimit)} limit` : "—"}</span>}>
                <LineChart points={mem} rangeMs={2 * 3_600_000} stepMs={2 * 60_000} fmt={(v) => `${Math.round(v)} MiB`} label={`Memory of ${c.name}, last 2 hours`} height={120} tone="teal" />
              </Card>
            </div>
            <LogsCard name={c.name} />
          </>
        )}
        {tab === "logs" && <LogsCard name={c.name} />}
        {tab === "inspect" && (ins ? <DetailsCard d={ins} /> : <p className="muted small">Reading…</p>)}
      </div>
    </>
  );
}

function DeviceDetail({ d }: { d: TsNode & { me?: boolean } }) {
  const [ping, setPing] = useState<PingResult | null>(null);
  const act = useAction();
  const osIcon = /android|ios/i.test(d.os) ? "phone" : /mac/i.test(d.os) ? "mac" : "pc";
  const conn = useMemo(() => (d.me ? "This device" : !d.online ? "None" : ping ? `${ping.direct ? "Direct" : `Relay ${ping.via ?? ""}`} · ${Math.round(ping.repliesMs[ping.repliesMs.length - 1])} ms` : d.direct ? "Direct" : `Relay${d.relay ? " · " + d.relay : ""}`), [d, ping]);
  return (
    <>
      <div className="sv-dhead">
        <Tile n={osIcon} s={44} i={22} tone="accent" />
        <div className="col grow">
          <h1 className="row">
            {d.name} {d.online || d.me ? <Tag tone="ok">Online</Tag> : <Tag tone="off">Offline</Tag>}
          </h1>
          <small className="muted">
            {d.os}
            {d.user ? ` · ${d.user}` : ""}
          </small>
        </div>
        {!d.me && (
          <button className="btn btn-sm btn-primary" disabled={!d.online || !!act.busy} onClick={() => void act.run("ping", () => server.ping(d.ips[0] ?? d.name).then(setPing))}>
            <SIcon n="pulse" s={14} /> {act.busy === "ping" ? "Pinging…" : "Ping"}
          </button>
        )}
      </div>
      <div className="sv-tab">
        {act.note}
        <Card title="Device" icon={osIcon}>
          {d.ips.map((ip) => (
            <Prop key={ip} k={ip.includes(":") ? "Tailscale IPv6" : "Tailscale IP"}>
              <Copy text={ip} />
            </Prop>
          ))}
          <Prop k="MagicDNS">{d.dnsName ? <Copy text={d.dnsName} /> : "—"}</Prop>
          <Prop k="Connection">{conn}</Prop>
          <Prop k="Last seen">{d.online || d.me ? "Now" : d.lastSeen ? ago(Date.parse(d.lastSeen)) : "—"}</Prop>
          <Prop k="Key expires">{d.keyExpiry ? new Date(d.keyExpiry).toLocaleDateString() : "Never"}</Prop>
          <Prop k="Exit node">{d.exitNode ? "In use" : d.exitNodeOption ? "Available" : "No"}</Prop>
          <Prop k="Traffic">
            {fmtBytes(d.rxBytes)} in · {fmtBytes(d.txBytes)} out
          </Prop>
        </Card>
        {ping && (
          <Card title="Ping" icon="pulse">
            <div className="sv-logs flat">
              {ping.text.split("\n").map((l, i) => (
                <div key={i}>
                  <span className="lm">{l}</span>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
