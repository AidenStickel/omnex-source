// 5.11 Server page → Docker (design 1): toolbar (containers / images / volumes / compose, filter, engine,
// Docker Hub), the server stack bar, the container table and a live logs drawer for the selected
// container. Everything goes through the docker command line; Docker Desktop's window never opens.
import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ConfirmDialog } from "../ConfirmDialog";
import { errorText } from "../../lib/api";
import { fmtBytes, fmtMiB, server, SERVER_LOGIN_DONE, type ComposeProject, type Container, type DockerInfo, type Image, type Inspect, type LoginLink, type Progress, type Stat, type Volume } from "../../lib/server";
import { Card, IconBtn, Meter, ProgressBar, Prop, Seg, SIco, StreamLog, Switch, Tag, Tile, useAction, useServerLoad, type Tone } from "./common";
import { SIcon } from "./icons";
import type { SetPrimary } from "../../pages/ServerPage";

type Confirm = { title: string; body: string; label: string; danger?: boolean; run: () => Promise<unknown> };
export type DockerView = "containers" | "images" | "volumes" | "compose";
type View = DockerView;

export function tone(c: Container): Tone {
  if (c.state === "restarting") return "warn";
  if (c.state !== "running") return "off";
  if (c.health === "unhealthy") return "warn";
  if (c.health === "starting") return "busy";
  return "ok";
}
/** "Up 12 days (healthy)" → "12 d". */
export function upFor(c: Container): string {
  if (c.state !== "running") return "—";
  const m = c.status.match(/Up (?:about )?(an?|\d+) (second|minute|hour|day|week|month)/i);
  if (!m) return c.runningFor.replace(" ago", "");
  const n = /^an?$/i.test(m[1]) ? 1 : Number(m[1]);
  return `${n} ${{ second: "s", minute: "min", hour: "h", day: "d", week: "wk", month: "mo" }[m[2].toLowerCase()] ?? m[2]}`;
}
/** "supabase/postgres:15.8.1.085" → "postgres 15.8.1.085". */
export const shortImage = (img: string) => {
  const [repo, tag] = img.split("@")[0].split(/:(?=[^/]*$)/);
  return `${repo.split("/").pop()}${tag ? " " + tag : ""}`;
};

/** `view` set from outside (Section Rail) hides the view switch; `cards` shows containers as cards; `hub` opens Docker Hub. */
export function DockerTab({ setPrimary, view: forced, cards, hub }: { setPrimary: SetPrimary; view?: DockerView; cards?: boolean; hub?: boolean }) {
  const [info, setInfo] = useState<DockerInfo | null>(null);
  const [containers, setContainers] = useState<Container[]>([]);
  const [stats, setStats] = useState<Stat[]>([]);
  const [projects, setProjects] = useState<ComposeProject[]>([]);
  const [images, setImages] = useState<Image[]>([]);
  const [volumes, setVolumes] = useState<Volume[]>([]);
  const [ownView, setView] = useState<View>("containers");
  const view = forced ?? ownView;
  const [filter, setFilter] = useState("");
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [stream, setStream] = useState<{ title: string; lines: string[] } | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [details, setDetails] = useState<Inspect | null>(null);
  const [hubOpen, setHubOpen] = useState(!!hub);
  useEffect(() => setHubOpen(!!hub), [hub]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [licenseTick, setLicenseTick] = useState(false);
  const [pullRef, setPullRef] = useState("");
  const act = useAction();

  const loadInfo = () => void server.dockerInfo().then(setInfo).catch((e) => act.setMsg({ text: errorText(e), tone: "bad" }));
  const loadLists = () => {
    void server.containers().then(setContainers).catch(() => setContainers([]));
    void server.compose().then(setProjects).catch(() => setProjects([]));
    void server.images().then(setImages).catch(() => setImages([]));
    void server.volumes().then(setVolumes).catch(() => setVolumes([]));
  };
  useServerLoad(() => {
    loadInfo();
    loadLists();
  });
  useEffect(() => {
    if (!info?.engineRunning) return;
    loadLists();
    const tick = () => void server.stats().then(setStats).catch(() => {});
    tick();
    const t = window.setInterval(() => {
      tick();
      void server.containers().then(setContainers).catch(() => {});
    }, 5000);
    return () => window.clearInterval(t);
  }, [info?.engineRunning]);

  const omnex = projects.find((p) => p.omnex) ?? null;
  const stat = (c: Container) => stats.find((s) => s.name === c.name);
  const q = filter.trim().toLowerCase();
  const shown = useMemo(() => {
    const list = q ? containers.filter((c) => `${c.name} ${c.image} ${c.service ?? ""}`.toLowerCase().includes(q)) : containers;
    // The server's own containers first, then the rest.
    return [...list].sort((a, b) => Number(b.project === omnex?.name) - Number(a.project === omnex?.name));
  }, [containers, q, omnex?.name]);
  const stack = omnex ? containers.filter((c) => c.project === omnex.name) : [];
  const stackHealthy = stack.filter((c) => tone(c) === "ok").length;
  const stackCpu = stack.reduce((t, c) => t + (stat(c)?.cpuPct ?? 0), 0);
  const stackMem = stack.reduce((t, c) => t + (stat(c)?.memBytes ?? 0), 0);
  const stackUp = stack.length ? upFor(stack.reduce((a, b) => (a.created < b.created ? b : a))) : "";

  const streamed = (title: string, f: (on: (l: string) => void) => Promise<unknown>, ok: string) => {
    setStream({ title, lines: [] });
    return act.run(title, () => f((l) => setStream((s) => (s ? { ...s, lines: [...s.lines, l] } : s))).then(loadLists), ok);
  };
  const install = () =>
    act.run(
      "install",
      async () => {
        if (!info?.licenseAccepted) await server.acceptLicense();
        await server.install("docker", setProgress);
        loadInfo();
      },
      "Docker Desktop is installed.",
    );
  const updateStack = () =>
    omnex &&
    setConfirm({
      title: `Update ${omnex.name}?`,
      body: "Downloads newer images, then recreates the containers that changed. Your data and settings are kept. Sync pauses for a minute or two. Back up first (Backups tab) if you haven't today.",
      label: "Update",
      run: () => streamed(`Updating ${omnex.name}`, (on) => server.composeAction(omnex.name, "update", on), `${omnex.name} is up to date.`),
    });

  useEffect(() => {
    if (!info) return setPrimary(null);
    setPrimary(
      !info.installed ? null : !info.engineRunning ? (
        <button className="btn btn-sm btn-primary" disabled={!!act.busy} onClick={() => void act.run("engine", () => server.engine("start").then(loadInfo), "Docker is starting in the background. The server is back in about a minute.")}>
          <SIcon n="power" s={14} /> Start engine
        </button>
      ) : omnex ? (
        <button className="btn btn-sm btn-primary" disabled={!!act.busy} onClick={() => updateStack()}>
          <SIcon n="download" s={14} /> Update server stack
        </button>
      ) : null,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info?.installed, info?.engineRunning, omnex?.name, act.busy]);

  if (!info) return <div className="sv-empty muted">Looking for Docker…</div>;

  if (!info.installed)
    return (
      <div className="sv-tab">
        <Card title="Install Docker Desktop" icon="docker">
          <div className="sv-install">
            <p className="small">
              The sync server runs in Docker. Omnex installs <b>Docker Desktop</b> for you (the official package, about 600 MB). Windows asks for permission once, and
              Docker may ask you to sign out and back in when it's done. After that you never need to open Docker Desktop: Omnex starts the engine in the background and
              does everything here.
            </p>
            <Switch on={info.licenseAccepted || licenseTick} disabled={info.licenseAccepted} onChange={setLicenseTick} label={<>I accept the Docker Subscription Service Agreement (free for personal use and small businesses)</>} />
            <div className="row">
              <button className="btn btn-primary" disabled={!(info.licenseAccepted || licenseTick) || act.busy === "install" || !info.canInstall} onClick={() => void install()}>
                <SIcon n="download" s={14} /> {act.busy === "install" ? "Installing…" : "Install Docker Desktop"}
              </button>
              <button className="btn btn-sm sv-ghost" onClick={() => void openUrl(info.licenseUrl)}>
                Read the agreement
              </button>
            </div>
            {!info.canInstall && <p className="muted small">On a Mac, install Homebrew (brew.sh) first so Omnex can install Docker.</p>}
            <ProgressBar p={progress} />
            {act.note}
          </div>
        </Card>
      </div>
    );

  return (
    <div className="sv-docker">
      <div className="sv-toolbar">
        {!forced && <Seg
          label="Docker view"
          value={view}
          onChange={setView}
          options={[
            { id: "containers", label: "Containers", count: containers.length },
            { id: "images", label: "Images", count: images.length },
            { id: "volumes", label: "Volumes", count: volumes.length },
            { id: "compose", label: "Compose", count: projects.length },
          ]}
        />}
        {view === "containers" && (
          <label className="sv-search">
            <SIcon n="search" s={14} />
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter containers" aria-label="Filter containers" />
          </label>
        )}
        <span className="grow" />
        <Tag tone={info.engineRunning ? "ok" : info.desktopStatus === "starting" ? "busy" : "bad"}>{info.engineRunning ? "Engine running" : info.desktopStatus === "starting" ? "Engine starting" : "Engine stopped"}</Tag>
        <span className="muted small">{info.engineVersion ? `Docker ${info.engineVersion}` : info.clientVersion ? `Docker ${info.clientVersion}` : ""}</span>
        {info.engineRunning ? (
          <button className="btn btn-sm sv-ghost" disabled={!!act.busy} onClick={() => setConfirm({ title: "Stop Docker?", body: "The sync server stops with it: phones and other computers can't sync until you start it again.", label: "Stop Docker", danger: true, run: () => server.engine("stop").then(loadInfo) })}>
            <SIcon n="power" s={14} /> Stop engine
          </button>
        ) : null}
        <span className="sv-vr" />
        <button className={"sv-chip" + (hubOpen ? " on" : "")} onClick={() => setHubOpen(!hubOpen)} aria-expanded={hubOpen}>
          <SIcon n="user" s={14} /> Docker Hub{info.hub?.signedIn ? ` · ${info.hub.username}` : " · sign in"}
        </button>
      </div>

      <div className="sv-body-in">
        {act.note}
        {hubOpen && <HubCard info={info} onChanged={loadInfo} ask={setConfirm} />}
        {!info.engineRunning && (
          <Card title="The Docker engine is stopped" icon="power">
            <p className="small muted">Start it with the button at the top right. Omnex starts it in the background; Docker Desktop's window stays closed.</p>
            <Switch on={info.autoStart} onChange={(v) => void act.run("auto", () => server.autoStart(v).then(loadInfo))} label="Start Docker when Omnex opens (this computer)" />
          </Card>
        )}

        {info.engineRunning && omnex && view === "containers" && (
          <div className="sv-stackbar">
            <Tile n="stack" s={36} i={18} tone="accent" />
            <div className="col grow">
              <b>Omnex self-host</b>
              <small className="muted">
                Supabase compose stack · {omnex.running} of {omnex.total} running{stackUp ? ` · up ${stackUp}` : ""} · CPU {stackCpu.toFixed(1)}% · memory {fmtBytes(stackMem)}
              </small>
            </div>
            <Tag tone={stackHealthy === stack.length ? "ok" : "warn"}>
              {stackHealthy} of {stack.length} healthy
            </Tag>
            <span className="sv-vr" />
            <button className="btn btn-sm sv-ghost" disabled={!!act.busy} onClick={() => void streamed(`Restarting ${omnex.name}`, (on) => server.composeAction(omnex.name, "restart", on), "The server stack restarted.")}>
              <SIcon n="restart" s={14} /> Restart stack
            </button>
            {omnex.running === 0 ? (
              <button className="btn btn-sm sv-ghost" disabled={!!act.busy} onClick={() => void streamed(`Starting ${omnex.name}`, (on) => server.composeAction(omnex.name, "up", on), "The server stack is up.")}>
                <SIcon n="play" s={14} /> Start stack
              </button>
            ) : (
              <button
                className="btn btn-sm sv-ghost"
                disabled={!!act.busy}
                onClick={() =>
                  setConfirm({
                    title: "Stop the sync server?",
                    body: "Its containers stop: phones and other computers can't sync until you start it again. Your data is kept (volumes are never removed).",
                    label: "Stop stack",
                    danger: true,
                    run: () => streamed(`Stopping ${omnex.name}`, (on) => server.composeAction(omnex.name, "down", on), "The server stack stopped."),
                  })
                }
              >
                <SIcon n="stop" s={14} /> Stop stack
              </button>
            )}
          </div>
        )}
        {stream && <StreamLog title={stream.title} lines={stream.lines} onClose={() => setStream(null)} />}

        {info.engineRunning && view === "containers" && cards && (
          <>
            <div className="sv-ctgrid">
              {shown.map((c) => {
                const s = stat(c);
                const running = c.state === "running";
                return (
                  <div key={c.id} className={"sv-ctc" + (sel === c.name ? " sel" : "")}>
                    <div className="row">
                      <SIco tone={tone(c)} s={15} />
                      <b className="grow sv-ell">{c.name}</b>
                      {running ? (
                        <IconBtn icon="restart" title={"Restart " + c.name} disabled={!!act.busy} onClick={() => void act.run(c.id, () => server.containerAction(c.name, "restart").then(loadLists), c.name + " restarted.")} />
                      ) : (
                        <IconBtn icon="play" title={"Start " + c.name} disabled={!!act.busy} onClick={() => void act.run(c.id, () => server.containerAction(c.name, "start").then(loadLists), c.name + " started.")} />
                      )}
                      <IconBtn icon="logs" title={"Logs of " + c.name} onClick={() => setSel(c.name)} />
                    </div>
                    <small className="muted sv-ell">
                      {shortImage(c.image)} · {running ? "up " + upFor(c) : c.state}
                      {c.ports.some((p) => p.includes("→")) ? " · port " + c.ports.find((p) => p.includes("→"))!.split("→")[0] : ""}
                    </small>
                    <div className="sv-ctc-m first">
                      <span className="muted">CPU</span>
                      <b>{s && running ? s.cpuPct.toFixed(1) + "%" : "—"}</b>
                    </div>
                    <Meter pct={s && running ? Math.min(100, s.cpuPct * 10) : 0} tone="accent" className="sv-ctc-bar" />
                    <div className="sv-ctc-m">
                      <span className="muted">Memory</span>
                      <b>{s && running ? fmtMiB(s.memBytes) : "—"}</b>
                    </div>
                    <Meter pct={s && running ? Math.min(100, (s.memBytes / (1024 * 1024 * 1024)) * 100) : 0} tone="teal" className="sv-ctc-bar" />
                  </div>
                );
              })}
            </div>
            {details && <DetailsCard d={details} onClose={() => setDetails(null)} />}
            {sel && <LogsCard name={sel} onClose={() => setSel(null)} />}
          </>
        )}

        {info.engineRunning && view === "containers" && !cards && (
          <>
            <div className="sv-tblwrap">
              <table className="sv-tbl sv-ct">
                <thead>
                  <tr>
                    <th style={{ width: "24%" }}>Container</th>
                    <th style={{ width: "10%" }}>Status</th>
                    <th style={{ width: "9%" }}>Health</th>
                    <th style={{ width: "11%" }}>Ports</th>
                    <th style={{ width: "14%" }}>CPU</th>
                    <th className="num" style={{ width: "9%" }}>
                      Memory
                    </th>
                    <th style={{ width: "6%" }}>Up</th>
                    <th style={{ width: 156 }} />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((c) => {
                    const s = stat(c);
                    const running = c.state === "running";
                    const tn = tone(c);
                    return (
                      <tr key={c.id} className={sel === c.name ? "sel" : ""} onClick={() => setSel(c.name)}>
                        <td>
                          <div className="sv-cellt">
                            <SIco tone={tn} s={15} />
                            <div className="col">
                              <b>{c.name}</b>
                              <small className="muted">{shortImage(c.image)}</small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <Tag tone={running ? (tn === "warn" ? "warn" : "ok") : c.state === "restarting" ? "warn" : "off"} icon={running ? "play" : c.state === "restarting" ? "restart" : "stop"}>
                            {c.state.charAt(0).toUpperCase() + c.state.slice(1)}
                          </Tag>
                        </td>
                        <td className={c.health === "unhealthy" ? "c-warn" : "muted"}>{c.health ? c.health.charAt(0).toUpperCase() + c.health.slice(1) : "—"}</td>
                        <td>{c.ports.filter((p) => p.includes("→")).map((p) => <span key={p} className="sv-port mono">{p.split("→")[0]}</span>)}{!c.ports.some((p) => p.includes("→")) && <span className="muted">–</span>}</td>
                        <td>
                          {s && running ? (
                            <div className="row">
                              <Meter pct={Math.min(100, s.cpuPct * 10)} tone={s.cpuPct > 50 ? "warn" : "accent"} className="sv-mini" />
                              <span className="sv-num">{s.cpuPct.toFixed(1)}%</span>
                            </div>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td className="num">{s && running ? fmtMiB(s.memBytes) : "—"}</td>
                        <td className="muted">{upFor(c)}</td>
                        <td className="sv-acts" onClick={(e) => e.stopPropagation()}>
                          {running ? (
                            <IconBtn
                              icon="stop"
                              title={`Stop ${c.name}`}
                              disabled={!!act.busy}
                              onClick={() => setConfirm({ title: `Stop ${c.name}?`, body: c.project === omnex?.name ? "This is part of your sync server; sync may stop working until you start it again." : "The container stops. Start it again any time.", label: "Stop", run: () => server.containerAction(c.name, "stop").then(loadLists) })}
                            />
                          ) : (
                            <IconBtn icon="play" title={`Start ${c.name}`} disabled={!!act.busy} onClick={() => void act.run(c.id, () => server.containerAction(c.name, "start").then(loadLists), `${c.name} started.`)} />
                          )}
                          <IconBtn icon="restart" title={`Restart ${c.name}`} disabled={!!act.busy || !running} onClick={() => void act.run(c.id, () => server.containerAction(c.name, "restart").then(loadLists), `${c.name} restarted.`)} />
                          <IconBtn icon="logs" title={`Logs of ${c.name}`} onClick={() => setSel(c.name)} />
                          <IconBtn icon="infoc" title={`Details of ${c.name}`} onClick={() => void server.inspect(c.name).then(setDetails).catch((e) => act.setMsg({ text: errorText(e), tone: "bad" }))} />
                          <IconBtn
                            icon="trash"
                            tone="bad"
                            title={`Remove ${c.name}`}
                            disabled={!!act.busy}
                            onClick={() =>
                              setConfirm({
                                title: `Remove ${c.name}?`,
                                body: (c.project === omnex?.name ? "This is part of your sync server; Start stack recreates it. " : "") + "It stops if it is running and is removed. Its volumes (data) are kept.",
                                label: "Remove",
                                danger: true,
                                run: () => server.containerAction(c.name, "remove").then(loadLists),
                              })
                            }
                          />
                        </td>
                      </tr>
                    );
                  })}
                  {shown.length === 0 && (
                    <tr>
                      <td colSpan={8} className="muted">
                        {q ? "No container matches." : "No containers yet."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {details && <DetailsCard d={details} onClose={() => setDetails(null)} />}
            {sel && <LogsCard name={sel} onClose={() => setSel(null)} />}
          </>
        )}

        {info.engineRunning && view === "images" && (
          <>
            <div className="sv-pull">
              <input className="input grow mono" placeholder="Pull an image, e.g. supabase/postgres:15.8.1.085" value={pullRef} onChange={(e) => setPullRef(e.target.value.trim())} />
              <button className="btn btn-sm sv-ghost" disabled={!pullRef || !!act.busy} onClick={() => void streamed(`Pulling ${pullRef}`, (on) => server.imageAction(pullRef, "pull", on), `Pulled ${pullRef}.`).then(() => setPullRef(""))}>
                <SIcon n="download" s={14} /> Pull
              </button>
            </div>
            <div className="sv-tblwrap">
              <table className="sv-tbl">
                <thead>
                  <tr>
                    <th style={{ width: "44%" }}>Image</th>
                    <th className="num">Size</th>
                    <th>Created</th>
                    <th>Used by</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {images.map((i) => (
                    <tr key={i.id + i.reference}>
                      <td className="mono">{i.reference}</td>
                      <td className="num">{i.size}</td>
                      <td className="muted">{i.created}</td>
                      <td>{i.containers ? `${i.containers} container${i.containers === 1 ? "" : "s"}` : <span className="muted">unused</span>}</td>
                      <td className="sv-acts">
                        {i.repository !== "<none>" && <IconBtn icon="download" title={`Pull a newer ${i.reference}`} disabled={!!act.busy} onClick={() => void streamed(`Pulling ${i.reference}`, (on) => server.imageAction(i.reference, "pull", on), `${i.reference} is up to date.`)} />}
                        <IconBtn icon="trash" tone="bad" title={i.containers > 0 ? "In use by a container" : `Remove ${i.reference}`} disabled={!!act.busy || i.containers > 0} onClick={() => setConfirm({ title: `Remove ${i.reference}?`, body: `Frees ${i.size}. Docker downloads it again if something needs it.`, label: "Remove image", danger: true, run: () => server.imageAction(i.reference, "remove", () => {}).then(loadLists) })} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">
              {images.length} images · {fmtBytes(images.reduce((t, i) => t + i.sizeBytes, 0))}
              {info.disk.find((d) => d.kind === "Images") ? ` · reclaimable ${info.disk.find((d) => d.kind === "Images")!.reclaimable}` : ""}
            </p>
          </>
        )}

        {info.engineRunning && view === "volumes" && (
          <div className="sv-tblwrap">
            <table className="sv-tbl">
              <thead>
                <tr>
                  <th style={{ width: "55%" }}>Volume</th>
                  <th>Project</th>
                  <th>Driver</th>
                </tr>
              </thead>
              <tbody>
                {volumes.map((v) => (
                  <tr key={v.name}>
                    <td className="mono">{v.name}</td>
                    <td>{v.project ?? <span className="muted">—</span>}</td>
                    <td className="muted">{v.driver}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small sv-note">Omnex never removes volumes. The sync server's database itself lives in the selfhost folder (Backups tab).</p>
          </div>
        )}

        {info.engineRunning && view === "compose" && (
          <div className="sv-tblwrap">
            <table className="sv-tbl">
              <thead>
                <tr>
                  <th style={{ width: "30%" }}>Project</th>
                  <th>Status</th>
                  <th style={{ width: "34%" }}>Files</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.name}>
                    <td>
                      <div className="sv-cellt">
                        <SIco tone={p.running === p.total && p.total ? "ok" : p.running ? "warn" : "off"} s={15} />
                        <b>{p.omnex ? `Omnex sync server (${p.name})` : p.name}</b>
                      </div>
                    </td>
                    <td>
                      {p.running} of {p.total} running
                    </td>
                    <td className="mono small muted" title={p.configFiles.join("\n")}>
                      {p.configFiles.map((f) => f.split(/[\\/]/).pop()).join(", ")}
                    </td>
                    <td className="sv-acts">
                      <IconBtn icon="play" title={`Start ${p.name}`} disabled={!!act.busy} onClick={() => void streamed(`Starting ${p.name}`, (on) => server.composeAction(p.name, "up", on), `${p.name} is up.`)} />
                      <IconBtn icon="restart" title={`Restart ${p.name}`} disabled={!!act.busy || !p.running} onClick={() => void streamed(`Restarting ${p.name}`, (on) => server.composeAction(p.name, "restart", on), `${p.name} restarted.`)} />
                      <IconBtn icon="download" title={`Update ${p.name}`} disabled={!!act.busy} onClick={() => setConfirm({ title: `Update ${p.name}?`, body: "Downloads newer images, then recreates the containers that changed. Data is kept.", label: "Update", run: () => streamed(`Updating ${p.name}`, (on) => server.composeAction(p.name, "update", on), `${p.name} is up to date.`) })} />
                      <IconBtn icon="stop" title={`Stop ${p.name}`} disabled={!!act.busy || !p.running} onClick={() => setConfirm({ title: `Stop ${p.name}?`, body: (p.omnex ? "The sync server stops; phones and other computers can't sync. " : "") + "Containers stop and are removed; volumes are kept.", label: "Stop", danger: true, run: () => streamed(`Stopping ${p.name}`, (on) => server.composeAction(p.name, "down", on), `${p.name} stopped.`) })} />
                    </td>
                  </tr>
                ))}
                {projects.length === 0 && (
                  <tr>
                    <td colSpan={4} className="muted">
                      No compose projects. Set up the sync server with the server kit (Sync server tab).
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {info.engineRunning && (
          <div className="sv-docker-foot row wrap">
            <Switch on={info.autoStart} onChange={(v) => void act.run("auto", () => server.autoStart(v).then(loadInfo))} label="Start Docker when Omnex opens (this computer)" />
            <span className="grow" />
            {info.disk.map((d) => (
              <span key={d.kind} className="muted small">
                {d.kind}: <b>{d.size}</b>
              </span>
            ))}
          </div>
        )}
      </div>

      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          body={confirm.body}
          confirmLabel={confirm.label}
          danger={confirm.danger}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const c = confirm;
            setConfirm(null);
            void act.run(c.label, c.run, "Done.");
          }}
        />
      )}
    </div>
  );
}

function HubCard({ info, onChanged, ask }: { info: DockerInfo; onChanged: () => void; ask: (c: Confirm) => void }) {
  const [user, setUser] = useState("");
  const [token, setToken] = useState("");
  const [web, setWeb] = useState<LoginLink | null>(null);
  const act = useAction();
  const changed = useRef(onChanged);
  changed.current = onChanged;
  useEffect(() => {
    const un = listen<{ label: string; ok: boolean }>(SERVER_LOGIN_DONE, (e) => {
      if (e.payload.label !== "omnex-login-docker") return;
      setWeb(null);
      act.setMsg(e.payload.ok ? { text: "Signed in to Docker Hub.", tone: "ok" } : { text: "The Docker Hub sign-in didn't finish.", tone: "bad" });
      changed.current();
    });
    return () => void un.then((f) => f());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const hub = info.hub;
  return (
    <Card title="Docker Hub" icon="user" badge={hub?.signedIn ? <Tag tone="ok">Signed in</Tag> : undefined}>
      {hub?.signedIn ? (
        <div className="row wrap">
          <span className="grow small">
            Signed in as <b>{hub.username}</b>
            {hub.plan ? ` · ${hub.plan} plan` : ""}
          </span>
          <button className="btn btn-sm sv-ghost" onClick={() => ask({ title: "Sign out of Docker Hub?", body: "Public images keep working, with Docker Hub's lower limits for anonymous downloads.", label: "Sign out", run: () => server.hubLogout().then(onChanged) })}>
            Sign out
          </button>
        </div>
      ) : (
        <>
          <p className="muted small">Optional: signing in raises Docker Hub's download limits and gives access to your private images. {hub == null && "This Docker version doesn't say who is signed in."}</p>
          <div className="sv-hub-form">
            <input className="input" placeholder="Docker Hub user name" autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} />
            <input className="input" type="password" placeholder="Personal access token" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
            <button
              className="btn btn-sm btn-primary"
              disabled={!user.trim() || !token.trim() || !!act.busy}
              onClick={() =>
                void act.run(
                  "login",
                  () =>
                    server.hubLogin(user.trim(), token.trim()).then(() => {
                      setToken("");
                      onChanged();
                    }),
                  "Signed in to Docker Hub.",
                )
              }
            >
              Sign in
            </button>
          </div>
          <p className="muted small">
            Make a token in Docker Hub → Account settings → Personal access tokens (Read-only is enough). Omnex hands it to Docker and doesn't keep it.{" "}
            <button className="link-btn" onClick={() => void openUrl("https://app.docker.com/settings/personal-access-tokens")}>
              Open the token page
            </button>
          </p>
          <div className="row wrap">
            <button className="btn btn-sm sv-ghost" disabled={!!act.busy || !!web} onClick={() => void act.run("web", () => server.hubLoginWeb().then((l) => (l.done ? onChanged() : setWeb(l))))}>
              {act.busy === "web" ? "Starting…" : "Or sign in with a one-time code in an Omnex window"}
            </button>
            {web && (
              <>
                <span className="small">
                  Code <b className="mono sv-code">{web.code}</b> (filled in on the page; check it matches)
                </span>
                <button className="btn btn-sm sv-ghost" onClick={() => void server.loginCancel().then(() => setWeb(null))}>
                  Cancel
                </button>
              </>
            )}
          </div>
        </>
      )}
      {act.note}
    </Card>
  );
}

/** "2026-12-05T09:21:04.123456789Z message" → [time, level, message]. */
function splitLog(l: string): [string, string, string] {
  const m = l.match(/^(\d{4}-\d\d-\d\dT[\d:.]+Z?)\s+(.*)$/);
  const time = m ? new Date(m[1]).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "";
  const rest = m ? m[2] : l;
  const lv = /\b(error|fatal|panic)\b/i.test(rest) ? "error" : /\bwarn(ing)?\b/i.test(rest) ? "warn" : /\bdebug\b/i.test(rest) ? "debug" : "info";
  return [time, lv, rest];
}

export function LogsCard({ name, onClose }: { name: string; onClose?: () => void }) {
  const [lines, setLines] = useState<string[]>([]);
  const [follow, setFollow] = useState(true);
  const followRef = useRef(true);
  followRef.current = follow;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setLines([]);
    void server.logs(name, (l) => setLines((x) => (x.length > 3000 ? [...x.slice(-2500), l] : [...x, l])));
    return () => void server.logsStop(name);
  }, [name]);
  useEffect(() => {
    if (box.current && follow) box.current.scrollTop = box.current.scrollHeight;
  }, [lines, follow]);
  return (
    <Card
      title={`Logs · ${name}`}
      icon="logs"
      className="sv-logcard"
      right={
        <>
          <Switch on={follow} onChange={setFollow} label="Follow" />
          <IconBtn icon="trash" title="Clear" onClick={() => setLines([])} />
          {onClose && <IconBtn icon="badc" title="Close logs" onClick={onClose} />}
        </>
      }
    >
      <div ref={box} className="sv-logs flat" aria-live="off">
        {lines.length === 0 && <div className="muted">Waiting for log lines…</div>}
        {lines.slice(-600).map((l, i) => {
          const [t, lv, m] = splitLog(l);
          return (
            <div key={i}>
              <span className="lt">{t}</span>
              <span className={"lv lv-" + lv}>{lv}</span>
              <span className="lm">{m}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export function DetailsCard({ d, onClose }: { d: Inspect; onClose?: () => void }) {
  return (
    <Card title={`Details · ${d.name}`} icon="infoc" right={onClose && <IconBtn icon="badc" title="Close details" onClick={onClose} />}>
      <div className="sv-g2 sv-props2">
        <div>
          <Prop k="Image">
            <span className="mono">{d.image}</span>
          </Prop>
          <Prop k="State">
            {d.state}
            {d.state !== "running" && ` (exit ${d.exitCode})`}
            {d.health && ` · ${d.health}`}
          </Prop>
          <Prop k="Started">{d.startedAt && !d.startedAt.startsWith("0001") ? new Date(d.startedAt).toLocaleString() : "—"}</Prop>
          <Prop k="Restarts">
            {d.restartCount} · policy {d.restartPolicy || "none"}
          </Prop>
        </div>
        <div>
          <Prop k="Ports">
            <span className="mono">{d.ports.join(", ") || "—"}</span>
          </Prop>
          <Prop k="Networks">
            <span className="mono">{d.networks.join(", ") || "—"}</span>
          </Prop>
          <Prop k="Storage">
            <span className="mono" title={d.mounts.join("\n")}>
              {d.mounts.length} mount{d.mounts.length === 1 ? "" : "s"}
            </span>
          </Prop>
          <Prop k="Settings">{d.envCount} variables (values hidden)</Prop>
        </div>
      </div>
      {d.healthLog.length > 0 && (
        <div className="sv-logs flat">
          {d.healthLog.map((h, i) => (
            <div key={i}>
              <span className="lm">{h}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
