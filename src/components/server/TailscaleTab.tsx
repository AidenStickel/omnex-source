// 5.11 Server page → Tailscale (design 1): this device, Serve and Funnel (8443 only), routing and
// account, every device on the tailnet, latency to the sync server and recent activity. Install and
// sign in happen in Omnex (the sign-in page opens in an Omnex window).
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ConfirmDialog } from "../ConfirmDialog";
import { api, errorText, type AuditEvent } from "../../lib/api";
import { ago, server, SERVER_LOGIN_DONE, type LoginLink, type PingResult, type Point, type Progress, type ServeStatus, type TsNode, type TsProfile, type TsStatus } from "../../lib/server";
import { Card, Copy, IconBtn, Line, LineChart, ProgressBar, Prop, Seg, SIco, Switch, Tag, Tile, useAction, useServerLoad } from "./common";
import { SIcon } from "./icons";
import type { SetPrimary } from "../../pages/ServerPage";

type Confirm = { title: string; body: string; label: string; danger?: boolean; run: () => Promise<unknown> };
const osIcon = (os: string) => (/android|ios/i.test(os) ? "phone" : /mac/i.test(os) ? "mac" : "pc");
const osName = (os: string) => ({ windows: "Windows", macOS: "macOS", android: "Android", iOS: "iOS", linux: "Linux" })[os] ?? os;

export function TailscaleTab({ setPrimary }: { setPrimary: SetPrimary }) {
  const [st, setSt] = useState<TsStatus | null>(null);
  const [serve, setServe] = useState<ServeStatus | null>(null);
  const [profiles, setProfiles] = useState<TsProfile[]>([]);
  const [login, setLogin] = useState<LoginLink | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [funnelPort, setFunnelPort] = useState<string | null>(null);
  const [approval, setApproval] = useState<string | null>(null);
  const [devFilter, setDevFilter] = useState("");
  const [onlyOnline, setOnlyOnline] = useState<"all" | "online">("all");
  const [pings, setPings] = useState<Record<string, PingResult | string>>({});
  const [lat, setLat] = useState<Point[]>([]);
  const [activity, setActivity] = useState<AuditEvent[]>([]);
  const [switching, setSwitching] = useState(false);
  const act = useAction();

  const load = () => {
    void server.ts().then((s) => {
      setSt(s);
      if (s.connected) {
        void server.serve().then(setServe).catch(() => setServe(null));
      }
      if (s.installed) void server.profiles().then(setProfiles).catch(() => setProfiles([]));
    });
    void server.series("server.latency", "sync", 86_400_000, 15 * 60_000).then(setLat).catch(() => {});
    void api.auditRecent(300).then((a) => setActivity(a.filter((e) => e.kind === "server.tailscale").slice(0, 6))).catch(() => {});
  };
  useServerLoad(load, 20_000);
  // While a sign-in is open, check every 2 s until Tailscale says it's connected.
  useEffect(() => {
    if (!login) return;
    const t = window.setInterval(() => void server.ts().then((s) => {
      setSt(s);
      if (s.connected) {
        setLogin(null);
        act.setMsg({ text: "Signed in to Tailscale.", tone: "ok" });
        load();
      }
    }), 2000);
    const un = listen<{ label: string; ok: boolean }>(SERVER_LOGIN_DONE, (e) => {
      if (e.payload.label === "omnex-login-tailscale") {
        setLogin(null);
        load();
      }
    });
    return () => {
      window.clearInterval(t);
      void un.then((f) => f());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [login]);

  const signIn = () => void act.run("login", () => server.tsLogin().then((l) => (l.done ? load() : setLogin(l))));
  const install = () => void act.run("install", () => server.install("tailscale", setProgress).then(load), "Tailscale is installed. Now sign in.");

  useEffect(() => {
    if (!st) return setPrimary(null);
    setPrimary(
      !st.installed ? (
        <button className="btn btn-sm btn-primary" disabled={act.busy === "install"} onClick={install}>
          <SIcon n="download" s={14} /> Install Tailscale
        </button>
      ) : !st.connected && st.backendState !== "Stopped" ? (
        <button className="btn btn-sm btn-primary" disabled={!!act.busy || !!login} onClick={signIn}>
          <SIcon n="user" s={14} /> Sign in
        </button>
      ) : !st.connected ? (
        <button className="btn btn-sm btn-primary" disabled={!!act.busy} onClick={() => void act.run("up", () => server.tsConnect(true).then(load), "Connected.")}>
          <SIcon n="power" s={14} /> Connect
        </button>
      ) : (
        <button className="btn btn-sm btn-primary" onClick={() => void server.tsAdmin("https://login.tailscale.com/admin/machines").catch((e) => act.setMsg({ text: errorText(e), tone: "bad" }))}>
          <SIcon n="plus" s={14} /> Add device
        </button>
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.installed, st?.connected, st?.backendState, act.busy, login]);

  if (!st) return <div className="sv-empty muted">Looking for Tailscale…</div>;

  if (!st.installed)
    return (
      <div className="sv-tab">
        <Card title="Install Tailscale" icon="tailscale">
          <p className="small">
            Tailscale connects your own devices in a private, encrypted network, so phones and other computers reach the sync server without it ever being on the
            internet. Omnex installs it for you (the official package); Windows asks for permission once. Then you sign in here, in an Omnex window. Press Install
            Tailscale at the top right.
          </p>
          <p className="muted small">
            Installing means you accept Tailscale's terms of service.{" "}
            <button className="link-btn" onClick={() => void openUrl("https://tailscale.com/terms")}>
              Read them
            </button>
          </p>
          <ProgressBar p={progress} />
          {act.note}
        </Card>
      </div>
    );

  if (!st.connected)
    return (
      <div className="sv-tab">
        <Card title={st.backendState === "Stopped" ? "Tailscale is disconnected" : "Sign in to Tailscale"} icon="tailscale" badge={<Tag tone="bad">{st.backendState === "NeedsLogin" ? "Signed out" : st.backendState || "Off"}</Tag>}>
          {st.backendState === "Stopped" ? (
            <p className="small">This computer is signed in but not connected. Press Connect at the top right.</p>
          ) : login ? (
            <>
              <p className="small">
                <SIco tone="busy" s={14} /> Finish signing in in the Omnex window that just opened (Google, Microsoft, GitHub or Apple). Use the same account on every device.
                This page updates on its own when you're done.
              </p>
              <div className="row">
                <button className="btn btn-sm sv-ghost" onClick={() => void openUrl(login.url)}>
                  <SIcon n="open" s={14} /> Open in my browser instead
                </button>
                <button className="btn btn-sm sv-ghost" onClick={() => void server.loginCancel().then(() => setLogin(null))}>
                  Cancel
                </button>
              </div>
              <p className="muted small">Some providers (Google) refuse sign-ins inside app windows; if yours does, use your browser. Omnex still notices when you're done.</p>
            </>
          ) : (
            <p className="small">Press Sign in at the top right. The Tailscale sign-in page opens in an Omnex window; Omnex notices when you're done.</p>
          )}
          {st.health.length > 0 && <p className="muted small">{st.health.join(" ")}</p>}
          {act.note}
        </Card>
      </div>
    );

  const me = st.me;
  const all: (TsNode & { me?: boolean })[] = [...(me ? [{ ...me, me: true }] : []), ...st.peers];
  const q = devFilter.trim().toLowerCase();
  const devices = all.filter((d) => (onlyOnline === "all" || d.online || d.me) && (!q || `${d.name} ${d.dnsName} ${d.ips.join(" ")} ${d.os}`.toLowerCase().includes(q)));
  const funnel = serve?.entries.find((e) => e.funnel && e.port === 8443);
  const exitOptions = st.peers.filter((p) => p.exitNodeOption);
  const current = profiles.find((p) => p.current);
  const short = (dns: string) => dns.split(".")[0];
  const latNow = lat.length ? lat[lat.length - 1].value : null;

  return (
    <div className="sv-tab">
      {act.note}
      <div className="sv-g3">
        <Card id="sv-ts-device" title="This device" icon="pc" badge={<Tag tone="ok">Connected</Tag>}>
          <Prop k="Device">
            {me?.name} · {osName(me?.os ?? "")}
          </Prop>
          <Prop k="Tailscale IP">{me?.ips[0] ? <Copy text={me.ips[0]} /> : "—"}</Prop>
          <Prop k="MagicDNS">{me?.dnsName ? <Copy text={me.dnsName} /> : st.magicDns ? "—" : "Off"}</Prop>
          <Prop k="Tailscale">Version {st.version ?? "?"}</Prop>
          <div className="row sv-cfoot">
            <Switch
              on={st.connected}
              label={`Connected to ${st.tailnet ?? "your tailnet"}`}
              onChange={() =>
                setConfirm({ title: "Disconnect Tailscale?", body: "Phones and other computers can't reach this computer (or its sync server) until you connect again.", label: "Disconnect", danger: true, run: () => server.tsConnect(false).then(load) })
              }
            />
          </div>
        </Card>
        <Card id="sv-ts-serve" title="Serve and Funnel" icon="globe">
          <div className="sv-srow">
            <Tile n="lock" s={32} i={16} tone={serve?.syncShared ? "ok" : undefined} />
            <div className="col grow">
              <b>Serve · sync server</b>
              <small className="muted">Port 8000 · your devices only</small>
            </div>
            <Switch
              on={!!serve?.syncShared}
              label={serve?.syncShared ? "On" : "Off"}
              onChange={(v) =>
                v
                  ? void act.run("serve", () => server.serveSet(true).then(load), "The sync server is shared in your tailnet.")
                  : setConfirm({ title: "Stop sharing the sync server?", body: "Phones and other computers lose the sync server until you turn this back on.", label: "Stop sharing", danger: true, run: () => server.serveSet(false).then(load) })
              }
            />
          </div>
          <div className="sv-srow">
            <Tile n="globe" s={32} i={16} tone={funnel ? "warn" : undefined} />
            <div className="col grow">
              <b>Funnel · public website</b>
              <small className="muted">{funnel ? `Public: ${funnel.target}` : "Only port 8443 can go public"}</small>
            </div>
            <Switch
              on={!!funnel || funnelPort != null}
              label={funnel ? "On" : "Off"}
              onChange={(v) =>
                v
                  ? setFunnelPort("")
                  : funnelPort != null && !funnel
                    ? setFunnelPort(null)
                    : setConfirm({ title: "Turn the public website off?", body: "The site on port 8443 stops being reachable from the internet.", label: "Turn off", run: () => server.funnelSet(null).then(load) })
              }
            />
          </div>
          {funnelPort != null && !funnel && (
            <div className="sv-funnel">
              <p className="small muted">Anyone on the internet can open what you share here, at https://{me?.dnsName}:8443. Enter the port of a site running on this computer. The sync server (8000) is never allowed.</p>
              <div className="row">
                <input className="input grow mono" placeholder="Local port, e.g. 3000" value={funnelPort} onChange={(e) => setFunnelPort(e.target.value.replace(/[^\d]/g, ""))} />
                <button
                  className="btn btn-sm btn-primary"
                  disabled={!funnelPort || !!act.busy}
                  onClick={() =>
                    void act.run("funnel", () =>
                      server.funnelSet(funnelPort).then((url) => {
                        if (url) setApproval(url);
                        else setFunnelPort(null);
                        load();
                      }),
                    )
                  }
                >
                  Make public on 8443
                </button>
              </div>
              {approval && (
                <p className="small">
                  Funnel has to be allowed once for your tailnet.{" "}
                  <button className="link-btn" onClick={() => void server.tsAdmin(approval)}>
                    Allow it in an Omnex window
                  </button>
                  , then press the button again.
                </p>
              )}
            </div>
          )}
          <div className="sv-srow">
            <Tile n="shield" s={32} i={16} />
            <div className="col grow">
              <b>HTTPS certificate</b>
              <small className="muted">{st.certDomains[0] ?? "Turn on HTTPS certificates in the admin console (DNS)"}</small>
            </div>
            {st.certDomains.length ? (
              <Tag tone="ok">On</Tag>
            ) : (
              <button className="btn btn-sm sv-ghost" onClick={() => void server.tsAdmin("https://login.tailscale.com/admin/dns")}>
                Turn on
              </button>
            )}
          </div>
          {serve?.unsafeFunnel && (
            <p className="small error-text">
              <SIco tone="bad" s={14} /> Something other than port 8443 (or the sync server) is public. Turn Funnel off.
            </p>
          )}
        </Card>
        <Card id="sv-ts-account" title="Routing and account" icon="route">
          <div className="sv-srow">
            <Tile n="route" s={32} i={16} />
            <div className="col grow">
              <b>Exit node</b>
              <small className="muted">Use another device's internet</small>
            </div>
            <select
              className="select sv-select"
              value={st.peers.find((p) => p.exitNode)?.ips[0] ?? ""}
              onChange={(e) => void act.run("exit", () => server.exitNode(e.target.value || null).then(load), e.target.value ? "Exit node on." : "Exit node off.")}
              aria-label="Exit node"
            >
              <option value="">None</option>
              {exitOptions.map((p) => (
                <option key={p.id} value={p.ips[0]} disabled={!p.online}>
                  {p.name}
                  {p.online ? "" : " (offline)"}
                </option>
              ))}
            </select>
          </div>
          <div className="sv-srow">
            <Tile n="user" s={32} i={16} />
            <div className="col grow">
              <b>{current ? current.tailnet : st.tailnet ?? "Your tailnet"}</b>
              <small className="muted">{st.user ?? current?.account ?? "Signed in"} · signed in inside an Omnex window</small>
            </div>
            <button className="btn btn-sm sv-ghost" onClick={() => setSwitching(!switching)} aria-expanded={switching}>
              Switch
            </button>
          </div>
          {switching && (
            <div className="sv-profiles">
              {profiles.map((p) => (
                <Line
                  key={p.id}
                  lead={<SIco tone={p.current ? "ok" : "off"} s={14} />}
                  label={
                    <>
                      {p.account} <small>{p.tailnet}</small>
                    </>
                  }
                  right={p.current ? "In use" : "Use"}
                  onClick={p.current ? undefined : () => void act.run("switch", () => server.tsSwitch(p.id).then(load), `Switched to ${p.account}.`)}
                />
              ))}
              <div className="row">
                <button className="btn btn-sm sv-ghost" onClick={signIn} disabled={!!act.busy}>
                  <SIcon n="plus" s={14} /> Add another account
                </button>
                <button
                  className="btn btn-sm sv-ghost"
                  onClick={() => setConfirm({ title: "Sign out of Tailscale?", body: "This computer leaves your tailnet. Phones and other computers can't reach it or its sync server until you sign in again.", label: "Sign out", danger: true, run: () => server.tsLogout().then(load) })}
                >
                  Sign out
                </button>
              </div>
            </div>
          )}
          {login && (
            <p className="small">
              <SIco tone="busy" s={14} /> Finish signing in in the Omnex window.{" "}
              <button className="link-btn" onClick={() => void openUrl(login.url)}>
                Use my browser instead
              </button>
            </p>
          )}
        </Card>
      </div>

      {st.health.length > 0 && (
        <div className="sv-alerts">
          {st.health.map((h, i) => (
            <div key={i} className="sv-alert a-warn">
              <SIco tone="warn" s={17} />
              <div className="col grow">
                <b>Tailscale says</b>
                <p>{h}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      <Card
        id="sv-ts-devices"
        title="Devices"
        icon="tailscale"
        className="sv-nopadb"
        right={
          <>
            <label className="sv-search sv-w200">
              <SIcon n="search" s={14} />
              <input value={devFilter} onChange={(e) => setDevFilter(e.target.value)} placeholder="Find a device" aria-label="Find a device" />
            </label>
            <Seg label="Which devices" value={onlyOnline} onChange={setOnlyOnline} options={[{ id: "all", label: "All", count: all.length }, { id: "online", label: "Online", count: all.filter((d) => d.online || d.me).length }]} />
          </>
        }
      >
        <div className="sv-tblin">
          <table className="sv-tbl sv-pt">
            <thead>
              <tr>
                <th style={{ width: "24%" }}>Device</th>
                <th>Tailscale IP</th>
                <th>MagicDNS</th>
                <th>Status</th>
                <th>Connection</th>
                <th>Last seen</th>
                <th style={{ width: 92 }} />
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => {
                const p = pings[d.id];
                return (
                  <tr key={d.id || d.name}>
                    <td>
                      <div className="sv-cellt">
                        <Tile n={osIcon(d.os)} s={28} i={15} />
                        <div className="col">
                          <b>
                            {d.name} {d.me && <Tag tone="accent">This device</Tag>}
                          </b>
                          <small className="muted">
                            {osName(d.os)}
                            {d.user && d.user !== st.user ? ` · ${d.user}` : ""}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td className="mono">{d.ips[0] ?? "—"}</td>
                    <td className="mono muted">{d.dnsName ? short(d.dnsName) : "—"}</td>
                    <td>{d.online || d.me ? <Tag tone="ok">Online</Tag> : <Tag tone="off">Offline</Tag>}</td>
                    <td className="muted">
                      {d.me
                        ? "This device"
                        : !d.online
                          ? "None"
                          : typeof p === "object"
                            ? `${p.direct ? "Direct" : `Relay ${p.via?.replace(/^DERP\(|\)$/g, "") ?? ""}`} · ${Math.round(p.repliesMs[p.repliesMs.length - 1])} ms`
                            : d.direct
                              ? "Direct"
                              : `Relay${d.relay ? " · " + d.relay : ""}`}
                    </td>
                    <td className="muted">{d.online || d.me ? "Now" : d.lastSeen ? ago(Date.parse(d.lastSeen)) : "—"}</td>
                    <td className="sv-acts">
                      {!d.me && (
                        <IconBtn
                          icon="pulse"
                          title={`Ping ${d.name}`}
                          disabled={!d.online || p === "…"}
                          onClick={() => {
                            setPings((x) => ({ ...x, [d.id]: "…" }));
                            void server
                              .ping(d.ips[0] ?? d.name)
                              .then((r) => setPings((x) => ({ ...x, [d.id]: r })))
                              .catch((e) => {
                                setPings((x) => ({ ...x, [d.id]: "" }));
                                act.setMsg({ text: errorText(e), tone: "bad" });
                              });
                          }}
                        />
                      )}
                      {d.ips[0] && <IconBtn icon="copy" title={`Copy ${d.ips[0]}`} onClick={() => void navigator.clipboard.writeText(d.ips[0])} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="sv-g2">
        <Card title="Latency to the sync server" icon="signal" right={<span className="muted small">{latNow != null ? `Now ${Math.round(latNow)} ms · last 24 h` : "Last 24 h"}</span>}>
          <LineChart points={lat} rangeMs={86_400_000} stepMs={15 * 60_000} fmt={(v) => `${Math.round(v)} ms`} label="Answer time of the sync server over the last 24 hours" height={128} />
        </Card>
        <Card title="Recent activity" icon="clock">
          {activity.length === 0 ? (
            <p className="muted small">Sign-ins, switches and Serve or Funnel changes made in Omnex show here.</p>
          ) : (
            activity.map((a) => <Line key={a.id} icon="tailscale" label={a.detail.charAt(0).toUpperCase() + a.detail.slice(1)} right={ago(a.createdAt)} />)
          )}
        </Card>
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
