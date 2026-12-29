// 5.11 Server page → Phone and PCs: the phone host and live link (moved from Settings → Phone & devices),
// every device on your account with Update all (moved too), and Code sessions on the server PC.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText, NAVIGATE } from "../../lib/api";
import { behind, newer, platformLabel, type FleetStatus } from "../FleetPrompt";
import { ago } from "../../lib/server";
import { Card, Copy, Line, Prop, SIco, Switch, Tag, Tile, useAction } from "./common";
import { SIcon } from "./icons";
import { PhonePairCard } from "./PhonePair";
import type { SetPrimary } from "../../pages/ServerPage";

type MobileStatus = { host: boolean; waiting: number; accepted: number; rejected: number; lastAt: number | null; automationOn: boolean; dryRun: boolean };
type LinkState = { running: boolean; port?: number; fingerprint?: string; addresses?: { kind: string; ip: string }[] };
type Hosts = { server: { name: string; device: string } | null; isServer: boolean };

export function DevicesTab({ version, setPrimary }: { version: string; setPrimary: SetPrimary }) {
  const [st, setSt] = useState<MobileStatus | null>(null);
  const [link, setLink] = useState<LinkState | null>(null);
  const [port, setPort] = useState("");
  const [fleet, setFleet] = useState<FleetStatus | null>(null);
  const [hosts, setHosts] = useState<Hosts | null>(null);
  const act = useAction();

  const loadMobile = () => void invoke<MobileStatus>("mobile_status").then(setSt).catch((e) => act.setMsg({ text: errorText(e), tone: "bad" }));
  const loadLink = () =>
    void invoke<LinkState>("mobile_link_status")
      .then((l) => {
        setLink(l);
        if (l.port) setPort(String(l.port));
      })
      .catch(() => setLink(null));
  const loadFleet = () => void invoke<FleetStatus>("fleet_status").then(setFleet).catch(() => setFleet(null));
  useEffect(() => {
    loadMobile();
    loadLink();
    loadFleet();
    void invoke<Hosts>("code_hosts").then(setHosts).catch(() => {});
    const t = window.setInterval(loadMobile, 15000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    setPrimary(
      <button className="btn btn-sm btn-primary" onClick={() => void invoke("mobile_open_download").catch((e) => act.setMsg({ text: errorText(e), tone: "bad" }))}>
        <SIcon n="download" s={14} /> Get the Android app
      </button>,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setHost = (on: boolean) => void act.run("host", () => invoke<MobileStatus>("mobile_set_host", { host: on }).then((s) => {
    setSt(s);
    loadLink();
  }));
  const setLinkOn = (enabled: boolean, p?: number) =>
    void act.run("link", () =>
      invoke<LinkState>("mobile_link_set", { enabled, port: p ?? null }).then((l) => {
        setLink(l);
        if (l.port) setPort(String(l.port));
      }),
    );
  const late = fleet ? behind(fleet, version) : [];
  const plural = late.length === 1 ? "" : "s";
  const devIcon = (p: string) => (p === "android" ? "phone" : p === "mac" ? "mac" : "pc");

  return (
    <div className="sv-tab">
      {act.note}
      <div className="sv-g3">
        <Card title="Phone host" icon="phone" badge={st?.host ? <Tag tone="ok">This PC</Tag> : <Tag tone="off">Off here</Tag>}>
          <p className="muted small">The Omnex Android app queues prompts; the host computer runs them (after a usage limit resets, if needed) and the answers sync back. Turn this on for one computer only.</p>
          <Switch on={!!st?.host} disabled={!st} onChange={setHost} label="Run prompts from my phone on this computer" />
          {st && (
            <>
              <Prop k="Waiting">{st.waiting}</Prop>
              <Prop k="Queued as tasks">{st.accepted}</Prop>
              <Prop k="Rejected">{st.rejected}</Prop>
              <Prop k="Last from phone">{st.lastAt ? ago(st.lastAt) : "never"}</Prop>
            </>
          )}
          {st?.host && !st.automationOn && (
            <p className="small c-warn">
              <SIco tone="warn" s={14} /> Automation is off, so phone prompts wait in the queue. Turn it on in Automation.
            </p>
          )}
          {st?.host && st.dryRun && (
            <p className="small c-warn">
              <SIco tone="warn" s={14} /> Global dry run is on: phone prompts are recorded but nothing is sent.
            </p>
          )}
        </Card>

        <Card title="Live link" icon="signal" badge={link?.running ? <Tag tone="ok">On · port {link.port}</Tag> : <Tag tone="off">Off</Tag>}>
          {!st?.host ? (
            <p className="muted small">The live link runs on the phone host. Turn on "Run prompts from my phone on this computer" first.</p>
          ) : (
            <>
              <Switch on={!!link?.running} onChange={(v) => setLinkOn(v)} label="Let my phone chat, see statistics and control this computer directly (streams replies)" />
              {link?.running && (
                <>
                  {(link.addresses ?? []).map((a) => (
                    <Prop key={a.ip} k={a.kind === "tailscale" ? "Tailscale" : "Wi-Fi"}>
                      <Copy text={a.ip} />
                    </Prop>
                  ))}
                  <Prop k="Certificate">
                    <span className="mono small" title={link.fingerprint}>
                      {link.fingerprint?.slice(0, 23)}…
                    </span>
                  </Prop>
                </>
              )}
              <div className="row sv-cfoot">
                <label className="small">
                  Port <input className="input sv-port-in" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))} aria-label="Live link port" />
                </label>
                <button className="btn btn-sm sv-ghost" disabled={!port || !link?.running} onClick={() => setLinkOn(true, Number(port))}>
                  Use port
                </button>
              </div>
            </>
          )}
          <p className="muted small">Only devices on your tailnet or home network that are signed in to your Omnex account can connect; the connection is encrypted with a certificate your phone learns through sync. Without it, the phone works through the sync server (slower, no streaming).</p>
        </Card>

        <Card title="Code on the server PC" icon="server" badge={hosts?.isServer ? <Tag tone="ok">This PC</Tag> : hosts?.server ? <Tag tone="accent">{hosts.server.name}</Tag> : <Tag tone="off">None yet</Tag>}>
          <p className="muted small">Code sessions can run on the always-on PC (the one with the live link) and keep working when your laptop sleeps; steer them from the Code page or your phone.</p>
          {hosts?.isServer ? (
            <Line icon="okc" label="This computer is the server PC" right="Other PCs can run sessions here" tone="ok" />
          ) : hosts?.server ? (
            <Line icon="server" label={`Server PC: ${hosts.server.name}`} right="Open Code" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "code" }))} />
          ) : (
            <Line icon="offc" label="No server PC yet" right="Turn on the live link on it" />
          )}
          <div className="sv-subh">Phone app</div>
          <p className="muted small">On the phone: install the APK (button at the top right), turn on Tailscale, then sign in with your Omnex account. Notices from this computer show as normal Android notifications.</p>
        </Card>
      </div>

      {st?.host && <PhonePairCard linkOn={!!link?.running} addresses={link?.addresses ?? []} />}

      <Card
        title="Your devices"
        icon="layers"
        className="sv-nopadb"
        right={
          <>
            <button
              className="btn btn-sm sv-ghost"
              disabled={!late.length || !!act.busy}
              onClick={() =>
                void act.run(
                  "update",
                  () => invoke("fleet_request_update", { version, targets: late.map((d) => d.id) }).then(loadFleet),
                  `Asked ${late.length} device${plural} to update to ${version}. Computers install it while Omnex is open; phones show an Update button.`,
                )
              }
            >
              <SIcon n="download" s={14} /> {late.length ? `Update ${late.length} device${plural} to ${version}` : "All up to date"}
            </button>
            <button className="btn btn-sm sv-ghost" onClick={loadFleet}>
              Refresh
            </button>
          </>
        }
      >
        <div className="sv-tblin">
          <table className="sv-tbl sv-pt">
            <thead>
              <tr>
                <th style={{ width: "34%" }}>Device</th>
                <th>Omnex</th>
                <th>Last seen</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(fleet?.devices ?? []).map((d) => {
                const online = Date.now() - d.at < 15 * 60_000;
                return (
                  <tr key={d.id}>
                    <td>
                      <div className="sv-cellt">
                        <Tile n={devIcon(d.platform)} s={28} i={15} />
                        <div className="col">
                          <b>
                            {d.name} {d.me && <Tag tone="accent">This device</Tag>}
                          </b>
                          <small className="muted">{platformLabel(d.platform)}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      {d.version}
                      {newer(version, d.version) && <span className="c-warn small"> · needs update</span>}
                    </td>
                    <td className="muted">{ago(d.at)}</td>
                    <td>{online ? <Tag tone="ok">Online</Tag> : <Tag tone="off">Away</Tag>}</td>
                  </tr>
                );
              })}
              {!fleet?.devices.length && (
                <tr>
                  <td colSpan={4} className="muted">
                    Devices show here once they sign in to your Omnex account.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {fleet?.request && (
          <p className="muted small sv-note">
            Last update request: {fleet.request.version} from {fleet.request.fromName}, {new Date(fleet.request.at).toLocaleString()}.
          </p>
        )}
      </Card>
    </div>
  );
}
