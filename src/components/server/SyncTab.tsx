// 5.11 Server page → Sync server: which server this computer syncs with (moved from Settings → Account),
// its health checks (moved from Settings → account tools), the server kit and the setup guide.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { errorText, NAVIGATE } from "../../lib/api";
import { account, SYNC_CHANGED, type AuthStatus } from "../../lib/account";
import { RELEASES_URL } from "../../lib/updater";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ServerGuide } from "../../pages/ServerGuidePage";
import { Card, Line, Prop, SIco, Tag, useAction } from "./common";
import { SIcon } from "./icons";
import type { SetPrimary } from "../../pages/ServerPage";

interface HealthCheck { name: string; ok: boolean; status: number; ms: number }
const KIT_URL = `${RELEASES_URL}/latest/download/Omnex-Server-Kit.zip`;
const ACCOUNTS_TAB_EVENT = "omnex:accounts-tab";

export function SyncTab({ setPrimary }: { setPrimary: SetPrimary }) {
  const [s, setS] = useState<AuthStatus | null>(null);
  const [health, setHealth] = useState<HealthCheck[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const act = useAction();

  const load = () => account.status().then(setS).catch(() => {});
  const check = () => {
    setChecking(true);
    void invoke<HealthCheck[]>("server_health")
      .then(setHealth)
      .catch((e) => {
        setHealth(null);
        const t = errorText(e);
        if (!/not set up/i.test(t)) act.setMsg({ text: t, tone: "bad" });
      })
      .finally(() => setChecking(false));
  };
  useEffect(() => {
    void load();
    check();
    const un = listen(SYNC_CHANGED, () => void load());
    return () => void un.then((f) => f());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    setPrimary(
      <button className="btn btn-sm btn-primary" disabled={checking} onClick={check}>
        <SIcon n="pulse" s={14} /> {checking ? "Checking…" : "Check server"}
      </button>,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checking]);

  const allOk = health ? health.every((h) => h.ok) : null;
  const avg = health && health.length ? Math.round(health.reduce((t, h) => t + h.ms, 0) / health.length) : null;
  const syncLabel: Record<string, string> = { idle: "Synced", syncing: "Syncing…", error: "Sync error", offline: "Paused (offline mode)", off: "Not syncing", "": "Starting…" };
  const openAccount = () => {
    window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "accounts" }));
    window.setTimeout(() => window.dispatchEvent(new CustomEvent(ACCOUNTS_TAB_EVENT, { detail: "omnex" })), 0);
  };

  return (
    <div className="sv-tab">
      <div className="sv-r2">
        <Card title="Sync server" icon="cloud" badge={s?.configured ? <Tag tone={allOk == null ? "busy" : allOk ? "ok" : "bad"}>{allOk == null ? "Checking" : allOk ? "Reachable" : "Problem"}</Tag> : <Tag tone="off">Not set up</Tag>}>
          <Prop k="Address">{s?.url ? <span className="mono">{s.url}</span> : "Not set up"}</Prop>
          <Prop k="Answer time">{avg != null ? `${avg} ms average` : "—"}</Prop>
          <Prop k="Account">
            {s?.signedIn ? (
              <>
                {s.email}
                {s.localAccount ? " · only on this PC" : ` · ${syncLabel[s.sync.state] ?? s.sync.state}`}
              </>
            ) : (
              "Not signed in"
            )}
          </Prop>
          {s?.signedIn && !s.localAccount && <Prop k="Live sync">{s.sync.live ? "Live" : "Checking every 5 s"}</Prop>}
          <div className="sv-subh">Checks</div>
          {health ? (
            health.map((h) => <Line key={h.name} lead={<SIco tone={h.ok ? "ok" : "bad"} s={14} />} label={h.name} right={`${h.status || "no answer"} · ${h.ms} ms`} tone={h.ok ? undefined : "bad"} />)
          ) : (
            <p className="muted small">{s?.configured ? "Checking…" : "Connect a server to check it."}</p>
          )}
          <div className="row sv-cfoot">
            <button className="btn btn-sm sv-ghost" onClick={() => setOpen(!open)} aria-expanded={open}>
              <SIcon n="route" s={14} /> {open ? "Cancel" : "Change server"}
            </button>
            <button className="btn btn-sm sv-ghost" onClick={openAccount}>
              <SIcon n="user" s={14} /> Account tools
            </button>
            {s?.signedIn && !s.localAccount && (
              <button
                className="btn btn-sm sv-ghost"
                disabled={!!act.busy}
                title="Pulls every row again and re-uploads what this computer has. Use it after a server backup is restored."
                onClick={() => void act.run("resync", () => account.resync().then(() => undefined), "Resyncing: this computer pulls everything again and re-uploads its data.")}
              >
                Resync this device
              </button>
            )}
          </div>
          {open && (
            <div className="sv-form">
              <p className="muted small">
                Enter your Supabase project URL (your own server, or hosted) and its public (anon) key. Omnex tests them before saving. Leave the key blank to use the
                built-in one. Moving to a new server: sign out first. The data on this computer is uploaded to the new server when you sign in there.
              </p>
              <input className="input mono" placeholder="https://my-pc.tail1234.ts.net" value={url} onChange={(e) => setUrl(e.target.value)} />
              <div className="row">
                <input className="input grow mono" placeholder="Public (anon) key — blank for the built-in key" value={key} onChange={(e) => setKey(e.target.value)} />
                <button
                  className="btn btn-sm btn-primary"
                  disabled={!url.trim() || !!act.busy}
                  onClick={() =>
                    void act.run(
                      "save",
                      () =>
                        account.configure(url.trim(), key.trim()).then(() => {
                          setOpen(false);
                          setKey("");
                          void load();
                          check();
                        }),
                      "Saved. This computer now syncs with that server.",
                    )
                  }
                >
                  Save
                </button>
              </div>
            </div>
          )}
          {act.note}
        </Card>
        <Card title="Server kit" icon="kit">
          <p className="small">The setup scripts, the Omnex database schema and the backup tools for the computer that runs your server.</p>
          <Line icon="download" label="Omnex-Server-Kit.zip" right="latest release" onClick={() => void openUrl(KIT_URL)} />
          <Line icon="folder" label="selfhost/" right="setup, start, backup, update" />
          <Line icon="docs" label="docs/" right="schema and guides" />
          <p className="muted small">
            On Windows: <code className="mono">powershell -ExecutionPolicy Bypass -File selfhost\setup-windows.ps1</code>. The guide below walks through every step; Docker
            and Tailscale are installed and signed in from this page.
          </p>
          <div className="sv-subh">Keep it private</div>
          <p className="muted small">
            The server is only reachable inside your tailnet (Tailscale Serve on port 443). A public site through Funnel may only use port 8443 and never the sync server.
            Keep <code>selfhost/supabase/docker/.env</code> private.
          </p>
        </Card>
      </div>
      <Card title="Setup guide" icon="book">
        <ServerGuide />
      </Card>
    </div>
  );
}
