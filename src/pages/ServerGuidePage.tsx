// 5.5: step-by-step guide to running your own private Omnex sync server
// (Supabase in Docker on a computer you own, reachable only through
// Tailscale). Live checks show which steps are already done on this computer.
// 5.11: lives in Server → Sync server; Docker and Tailscale steps are done in Omnex.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import { openServer, type ServerTab } from "../lib/server";
import { RELEASES_URL } from "../lib/updater";

type Os = "windows" | "mac";
interface InstallStatus {
  id: string;
  installed: boolean | null;
  running: boolean | null;
  version: string | null;
  detail: string | null;
}
interface DockerApp {
  installed: boolean;
  running: boolean;
  autoStart: boolean;
}
interface HealthCheck {
  name: string;
  ok: boolean;
  status: string;
  ms: number;
}

const KIT_URL = `${RELEASES_URL}/latest/download/Omnex-Server-Kit.zip`;
const DONE_KEY = "omnex.serverGuide.done";
const go = (tab: ServerTab) => openServer(tab);

function Cmd({ children }: { children: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="install-cmd guide-cmd">
      <code className="mono grow">{children}</code>
      <button
        className="btn btn-sm"
        onClick={() =>
          void navigator.clipboard.writeText(children).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          })
        }
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function Check({ ok, label }: { ok: boolean | null | undefined; label: string }) {
  return (
    <span className={"guide-check " + (ok ? "ok" : ok === false ? "bad" : "")}>
      {ok ? "✓" : ok === false ? "✗" : "…"} {label}
    </span>
  );
}

interface Step {
  id: string;
  title: string;
  time: string;
  why: string;
  body: (os: Os) => ReactNode;
  status?: ReactNode;
}

export function ServerGuide() {
  const [os, setOs] = useState<Os>(navigator.userAgent.includes("Mac") ? "mac" : "windows");
  const [installs, setInstalls] = useState<InstallStatus[] | null>(null);
  const [docker, setDocker] = useState<DockerApp | null>(null);
  const [health, setHealth] = useState<HealthCheck[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [done, setDone] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(DONE_KEY) || "[]");
    } catch {
      return [];
    }
  });

  const refresh = useCallback(() => {
    void invoke<InstallStatus[]>("installs_status").then(setInstalls).catch(() => {});
    void invoke<DockerApp>("docker_app_status").then(setDocker).catch(() => {});
    void invoke<HealthCheck[]>("server_health").then(setHealth).catch(() => setHealth(null));
  }, []);
  useEffect(refresh, [refresh]);

  const inst = (id: string) => installs?.find((i) => i.id === id);
  const serverOk = health ? health.every((h) => h.ok) : null;
  const toggleDone = (id: string) => {
    const next = done.includes(id) ? done.filter((d) => d !== id) : [...done, id];
    setDone(next);
    try {
      localStorage.setItem(DONE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };
  const startDocker = () =>
    void invoke<DockerApp>("docker_app_start")
      .then((d) => {
        setDocker(d);
        setMsg("Docker is starting in the background. The server is back in about a minute; then press Check again.");
      })
      .catch((e) => setMsg(errorText(e)));
  const setAuto = (on: boolean) => void invoke<DockerApp>("docker_app_set_autostart", { enabled: on }).then(setDocker).catch((e) => setMsg(errorText(e)));

  const steps = useMemo<Step[]>(
    () => [
      {
        id: "plan",
        title: "Pick the computer that will be your server",
        time: "2 min",
        why: "Your chats, projects and settings sync through this computer. Other devices can only sync while it is on.",
        body: () => (
          <>
            <ul>
              <li>Use a computer that stays on most of the day, usually your desktop PC. A laptop works but sync stops while it sleeps.</li>
              <li>
                It needs <b>Windows 10 or 11 (64-bit)</b> or a <b>Mac</b>, at least <b>8 GB of memory</b> (the server uses about 2 GB) and about <b>10 GB of free disk</b>.
              </li>
              <li>You need to be an administrator on it, and an internet connection for the first download (about 3 GB).</li>
              <li>Everything stays on this computer. Nothing is sent to Omnex or any company; Tailscale only connects your own devices.</li>
            </ul>
            <p className="muted small">Already have a working server? Skip to step 7 to connect another device.</p>
          </>
        ),
      },
      {
        id: "wsl",
        title: "Windows only: turn on WSL 2",
        time: "5 min + restart",
        why: "Docker Desktop runs Linux containers through WSL 2 (Windows Subsystem for Linux).",
        body: (o) =>
          o === "mac" ? (
            <p>Not needed on a Mac. Go to the next step.</p>
          ) : (
            <>
              <ol>
                <li>Click Start, type <b>PowerShell</b>, right-click <b>Windows PowerShell</b> and choose <b>Run as administrator</b>.</li>
                <li>Run this command, then restart the computer when it finishes:</li>
              </ol>
              <Cmd>wsl --install</Cmd>
              <p className="muted small">
                If it says WSL is already installed, run <code>wsl --update</code> instead. If it mentions virtualization, turn on "Virtualization" (Intel VT-x or AMD SVM) in
                your computer's BIOS/UEFI settings, then try again.
              </p>
            </>
          ),
      },
      {
        id: "docker",
        title: "Install Docker Desktop",
        time: "10 min",
        why: "The sync server (Supabase: database, sign-in, file storage) runs inside Docker containers.",
        status: (
          <>
            <Check ok={inst("docker")?.installed} label={inst("docker")?.installed ? `Docker ${inst("docker")?.version ?? ""}` : "Docker not found"} />
            <Check ok={docker?.running ?? null} label={docker?.running ? "Docker Desktop running" : "Docker Desktop not running"} />
          </>
        ),
        body: (o) => (
          <>
            <ol>
              <li>
                In Omnex: <b>Server → Docker → Install Docker Desktop</b>. Accept Docker's license there and allow the admin prompt. Or install it yourself:
              </li>
            </ol>
            <Cmd>{o === "mac" ? "brew install --cask docker" : "winget install Docker.DockerDesktop"}</Cmd>
            <p className="muted small">
              Or download it from docker.com/products/docker-desktop. {o === "mac" ? "Pick Apple Silicon or Intel to match your Mac." : "Keep \"Use WSL 2 instead of Hyper-V\" checked."}
            </p>
            <ol start={2}>
              <li>
                Press <b>Start engine</b> in Server → Docker. Omnex starts Docker in the background; you never need to open Docker Desktop.
              </li>
              <li>Let Omnex start Docker whenever Omnex opens:</li>
            </ol>
            {docker && (
              <label className="row toggle">
                <input type="checkbox" checked={docker.autoStart} disabled={!docker.installed} onChange={(e) => setAuto(e.target.checked)} />
                Start Docker when Omnex opens (this computer)
              </label>
            )}
            {docker?.installed && !docker.running && (
              <button className="btn btn-sm btn-primary" onClick={startDocker}>
                Start Docker now
              </button>
            )}
          </>
        ),
      },
      {
        id: "tools",
        title: "Install Git and Tailscale",
        time: "5 min",
        why: "Git Bash runs the setup scripts on Windows. Tailscale gives your devices a private, encrypted network so the server is never on the public internet.",
        status: (
          <>
            {os === "windows" && <Check ok={inst("git")?.installed} label={inst("git")?.installed ? "Git installed" : "Git not found"} />}
            <Check ok={inst("tailscale")?.running ?? inst("tailscale")?.installed} label={inst("tailscale")?.detail || (inst("tailscale")?.installed ? "Tailscale installed" : "Tailscale not found")} />
          </>
        ),
        body: (o) => (
          <>
            {o === "windows" && (
              <>
                <p>Git for Windows (includes Git Bash):</p>
                <Cmd>winget install Git.Git</Cmd>
              </>
            )}
            <p>
              Tailscale: <b>Server → Tailscale → Install Tailscale</b>, or yourself:
            </p>
            <Cmd>{o === "mac" ? "brew install --cask tailscale" : "winget install Tailscale.Tailscale"}</Cmd>
            <ol>
              <li>
                <b>Server → Tailscale → Sign in</b>. The sign-in page opens in an Omnex window (Google, Microsoft, GitHub or Apple). Use the same login on every device
                you'll use Omnex on.
              </li>
              <li>
                In Server → Tailscale, <b>HTTPS certificate → Turn on</b> opens the admin console's DNS page in an Omnex window: turn on <b>MagicDNS</b> and{" "}
                <b>HTTPS Certificates</b>. This gives your server a private address like <code>https://my-pc.tail1234.ts.net</code> with a real certificate.
              </li>
              <li>Windows: in the Tailscale menu, turn on <b>Run unattended</b> so it stays connected after a restart, before anyone signs in.</li>
            </ol>
          </>
        ),
      },
      {
        id: "kit",
        title: "Download the Omnex server kit",
        time: "2 min",
        why: "The kit has the setup scripts, the Omnex database schema and the backup tools.",
        body: (o) => (
          <>
            <ol>
              <li>
                Download <b>Omnex-Server-Kit.zip</b> from the latest Omnex release:{" "}
                <a href={KIT_URL} target="_blank" rel="noreferrer">
                  Omnex-Server-Kit.zip
                </a>
              </li>
              <li>
                Extract it to a folder without spaces, for example <code>{o === "mac" ? "~/OmnexServer" : "C:\\OmnexServer"}</code>. It contains <code>selfhost</code> and{" "}
                <code>docs</code>.
              </li>
              <li>Open {o === "mac" ? "Terminal" : "PowerShell"} in that folder:</li>
            </ol>
            <Cmd>{o === "mac" ? "cd ~/OmnexServer" : "cd C:\\OmnexServer"}</Cmd>
          </>
        ),
      },
      {
        id: "setup",
        title: "Start the server",
        time: "10–20 min (first download)",
        why: "Downloads Supabase, generates your own passwords and keys, starts the containers and installs the Omnex tables with row-level security (each account only sees its own data).",
        body: (o) => (
          <>
            <Cmd>{o === "mac" ? "bash selfhost/setup.sh --local" : "powershell -ExecutionPolicy Bypass -File selfhost\\setup-windows.ps1"}</Cmd>
            <ul>
              <li>The first run downloads about 2–3 GB. Leave the window open until it prints <b>Omnex sync server is running</b>.</li>
              <li>It shows a <b>Project URL</b> (http://localhost:8000) and a <b>Public key</b>. You'll get the private address in the next step.</li>
              <li>In Server → Docker you should now see about a dozen <code>supabase-…</code> containers, all running.</li>
              <li>
                Your passwords and keys are in <code>selfhost/supabase/docker/.env</code>. Keep that file private and never share it.
              </li>
            </ul>
          </>
        ),
      },
      {
        id: "tailnet",
        title: "Publish it to your devices with Tailscale",
        time: "2 min",
        why: "Makes the server reachable over HTTPS from your own devices only. It is not exposed to the internet or to other people on your Wi-Fi.",
        body: (o) => (
          <>
            <p>
              In Omnex: <b>Server → Tailscale → Serve · sync server: On</b>. Or run:
            </p>
            <Cmd>{o === "mac" ? "tailscale serve --bg http://127.0.0.1:8000" : "powershell -ExecutionPolicy Bypass -File selfhost\\tailnet-windows.ps1"}</Cmd>
            <ul>
              <li>
                It prints your <b>Project URL</b>, like <code>https://my-pc.tail1234.ts.net</code>, and the <b>Public key</b>
                {o === "windows" ? " (also saved to selfhost\\CONNECT.txt)" : " (ANON_KEY in selfhost/supabase/docker/.env)"}.
              </li>
              <li>If it complains about HTTPS, turn on HTTPS Certificates in the Tailscale admin console (step 4) and run it again.</li>
            </ul>
          </>
        ),
      },
      {
        id: "connect",
        title: "Connect Omnex and create your account",
        time: "3 min",
        why: "Points Omnex at your server instead of the built-in one, then creates your account there.",
        status: <Check ok={serverOk} label={serverOk ? "This computer reaches its sync server" : serverOk === false ? "Sync server not answering" : "Checking server…"} />,
        body: () => (
          <>
            <ol>
              <li>
                In <b>Server → Sync server</b>, choose <b>Change server</b>. Paste the Project URL and Public key.
              </li>
              <li>Create your account (email and a password). Your own server confirms the email automatically.</li>
              <li>
                Choose a <b>sync passphrase</b> so your API keys sync end-to-end encrypted, and save the <b>recovery key</b> it shows.
              </li>
              <li>
                Press <b>Check server</b>: Sign-in, Data, Files and Live sync should all show ✓.
              </li>
            </ol>
            <button className="btn btn-sm" onClick={() => go("sync")}>
              Change server
            </button>
          </>
        ),
      },
      {
        id: "devices",
        title: "Add your other devices",
        time: "5 min each",
        why: "Every device signs in to the same account on the same server, through Tailscale.",
        body: () => (
          <ul>
            <li>
              <b>Another computer:</b> install Tailscale and sign in with the same login, install Omnex, then on the sign-in screen choose <b>Server settings</b>, paste the
              same Project URL and Public key and sign in with the same account.
            </li>
            <li>
              <b>Android phone:</b> install Tailscale from the Play Store and sign in. Install <b>Omnex-Mobile.apk</b> from the Omnex release, open it and sign in with the
              same account (the server address is filled in for the built-in server; change it under Server settings if yours is different).
            </li>
            <li>
              On the server computer, open <b>Server → Phone and PCs</b> and turn on "Run prompts from my phone on this computer" and the Live link for streaming
              chat on the phone.
            </li>
          </ul>
        ),
      },
      {
        id: "keepalive",
        title: "Keep it running",
        time: "3 min",
        why: "Sync only works while the server computer is on, awake, and Docker and Tailscale are running.",
        body: (o) => (
          <ul>
            <li>Omnex starts Docker in the background whenever it opens (step 3).</li>
            <li>
              {o === "mac" ? (
                <>System Settings → Energy (or Battery → Options): turn on <b>Prevent automatic sleeping when the display is off</b>.</>
              ) : (
                <>Settings → System → Power: set <b>Sleep</b> to <b>Never</b> when plugged in. The screen can still turn off.</>
              )}
            </li>
            <li>Tailscale: Run unattended (Windows) or "Launch at login" (Mac).</li>
            <li>Optional: Settings → Desktop → start Omnex with the computer.</li>
          </ul>
        ),
      },
      {
        id: "backup",
        title: "Back up your server",
        time: "3 min",
        why: "The server holds everything. A nightly backup lets you recover from a broken disk or a bad update.",
        body: (o) => (
          <>
            <p>
              In Omnex: <b>Server → Backups → Nightly backup: On</b> (02:30, keeps the last 14), and pick a second folder for copies. Or schedule it yourself:
            </p>
            <Cmd>{o === "mac" ? "(crontab -l; echo \"30 2 * * * cd ~/OmnexServer/selfhost && bash backup.sh\") | crontab -" : "powershell -ExecutionPolicy Bypass -File selfhost\\schedule-backup-windows.ps1"}</Cmd>
            <ul>
              <li>
                Backups go to <code>selfhost/backups</code>. Copy that folder somewhere else regularly (a USB drive, a NAS or a cloud folder) so a dead disk doesn't take
                the backups with it.
              </li>
              <li>Back up now at any time:</li>
            </ul>
            <Cmd>bash selfhost/backup.sh</Cmd>
            <p className="muted small">Restoring is described in selfhost/README.md in the kit.</p>
          </>
        ),
      },
      {
        id: "extras",
        title: "Keep the server up to date",
        time: "2 min",
        why: "Newer server images bring fixes and security updates. (Phone notifications need no setup: Omnex Mobile shows them by itself.)",
        body: () => (
          <>
            <p>
              Update the server about once a month: <b>Server → Docker → Update server stack</b> (back up first). Or run (backs up first, then pulls newer images):
            </p>
            <Cmd>bash selfhost/update.sh</Cmd>
          </>
        ),
      },
    ],
    [os, installs, docker, serverOk],
  );

  const pct = Math.round((done.filter((d) => steps.some((s) => s.id === d)).length / steps.length) * 100);

  return (
    <div className="guide-page guide-embedded">
      <header className="page-header">
        <div>
          <h2>Setup guide</h2>
          <p className="muted">
            Run your own Omnex sync server on a computer you own, so your chats, projects and settings sync between your devices without any company's cloud. About
            45 minutes, once.
          </p>
        </div>
        <div className="seg" role="tablist" aria-label="Operating system">
          <button role="tab" aria-selected={os === "windows"} className={os === "windows" ? "on" : ""} onClick={() => setOs("windows")}>
            Windows
          </button>
          <button role="tab" aria-selected={os === "mac"} className={os === "mac" ? "on" : ""} onClick={() => setOs("mac")}>
            Mac
          </button>
        </div>
      </header>

      <div className="card guide-summary">
        <div className="row">
          <div className="grow">
            <b>{pct}% done</b> <span className="muted small">· tick each step as you finish it</span>
            <div className="bar">
              <i style={{ width: `${pct}%` }} />
            </div>
          </div>
          <button className="btn btn-sm" onClick={refresh}>
            Check again
          </button>
        </div>
        <div className="row wrap guide-checks">
          <Check ok={inst("docker")?.installed} label="Docker installed" />
          <Check ok={docker?.running ?? null} label="Docker running" />
          <Check ok={inst("tailscale")?.running ?? null} label="Tailscale connected" />
          <Check ok={serverOk} label="Sync server reachable" />
        </div>
        {docker?.installed && !docker.running && (
          <div className="alert alert-warn">
            Docker isn't running, so a server on this computer is down (Omnex shows "502 Bad Gateway").{" "}
            <button className="btn btn-sm btn-primary" onClick={startDocker}>
              Start Docker
            </button>
          </div>
        )}
        {msg && (
          <p className="small" role="status">
            {msg}
          </p>
        )}
        <details className="guide-how">
          <summary>How it works</summary>
          <p className="small">
            Your phone and computers → <b>Tailscale</b> (private encrypted network between your devices) → <b>Tailscale Serve</b> on the server computer (HTTPS) →{" "}
            <b>Supabase in Docker</b> (sign-in, database with row-level security, file storage) on port 8000. API keys are additionally encrypted with your sync
            passphrase before they leave each device.
          </p>
        </details>
      </div>

      <ol className="guide-steps">
        {steps.map((s, i) => {
          const isDone = done.includes(s.id);
          const expanded = open === s.id || (open === null && !isDone && steps.findIndex((x) => !done.includes(x.id)) === i);
          return (
            <li key={s.id} className={"card guide-step" + (isDone ? " done" : "")}>
              <div className="row guide-step-head">
                <input type="checkbox" aria-label={`Step ${i + 1} done`} checked={isDone} onChange={() => toggleDone(s.id)} />
                <button className="guide-title" aria-expanded={expanded} onClick={() => setOpen(expanded ? "" : s.id)}>
                  <span className="guide-num">{i + 1}</span>
                  {s.title}
                </button>
                <span className="muted small">{s.time}</span>
              </div>
              {s.status && <div className="row wrap guide-checks">{s.status}</div>}
              {expanded && (
                <div className="guide-body">
                  <p className="muted small">
                    <b>Why:</b> {s.why}
                  </p>
                  {s.body(os)}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <div className="card">
        <h3>Troubleshooting</h3>
        <dl className="guide-trouble">
          <dt>"The cloud server answered 502 Bad Gateway"</dt>
          <dd>Tailscale reached the server computer but nothing answered on port 8000: Docker isn't running, or the containers are still starting. Start Docker in Server → Docker and wait a minute. On the server: <code>bash selfhost/start.sh</code>.</dd>
          <dt>"Can't reach your Omnex server" / timeouts</dt>
          <dd>This device isn't on your tailnet or the server computer is off or asleep. Open Tailscale and check both devices show as connected.</dd>
          <dt>401 or "Invalid API key"</dt>
          <dd>The Public key in Omnex doesn't match the server. Paste ANON_KEY from selfhost/supabase/docker/.env again (Change server).</dd>
          <dt>tailscale serve fails or the address has no certificate</dt>
          <dd>Turn on MagicDNS and HTTPS Certificates in the Tailscale admin console (DNS page), then run step 7 again.</dd>
          <dt>Setup stops with "no 'auth' service" or similar</dt>
          <dd>Supabase changed its files. Pin a release and re-run: <code>SUPABASE_REF=&lt;tag&gt; bash selfhost/setup.sh --local</code>.</dd>
          <dt>Port 8000 is already in use</dt>
          <dd>Another program uses it. Find it with <code>netstat -ano | findstr :8000</code> (Windows) and close it, then <code>bash selfhost/start.sh</code>.</dd>
          <dt>Docker says WSL or virtualization isn't available</dt>
          <dd>Do step 2 again, restart, and turn on virtualization in the BIOS/UEFI if asked.</dd>
          <dt>Disk is filling up</dt>
          <dd>Old backups are pruned to 14. Server → Docker → Images shows what can be removed; never delete the supabase volumes.</dd>
        </dl>
      </div>

      <div className="card">
        <h3>Security checklist</h3>
        <ul className="small">
          <li>The server is only reachable through your tailnet. Never use Tailscale Funnel or port forwarding for it; Omnex only allows a public site on port 8443.</li>
          <li>Keep <code>selfhost/supabase/docker/.env</code> private; it holds the database password and service key.</li>
          <li>Use a strong Omnex password and a sync passphrase; store the recovery key safely.</li>
          <li>Keep Windows/macOS, Docker and Tailscale updated, and run <code>update.sh</code> monthly.</li>
          <li>In the Tailscale admin console, remove devices you no longer use.</li>
        </ul>
      </div>
    </div>
  );
}
