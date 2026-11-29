import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ConnRow, GroupCard, type MenuItem, type Tone } from "./ConnectionsPage";
import { errorText, NAVIGATE } from "../lib/api";
import { INSTALLS, LEVELS, type InstallInfo, type Level } from "../lib/installCatalog";
import "../connections.css";

type Status = { id: string; installed: boolean | null; running: boolean | null; version: string | null; path: string | null; detail: string | null; applies: boolean };
type Tab = "all" | Level | "missing";
const isMac = navigator.userAgent.includes("Mac");

function statusLine(info: InstallInfo, s?: Status): { text: string; tone: Tone } {
  if (!s) return { text: "Checking…", tone: "muted" };
  if (!s.applies) return { text: s.detail ?? "Not needed on this computer", tone: "muted" };
  if (s.installed === null) return { text: s.detail ?? "Can't be detected from this computer", tone: "muted" };
  if (!s.installed) return { text: info.level === "required" ? "Not installed: Omnex needs this" : "Not installed", tone: info.level === "optional" ? "muted" : "warn" };
  const parts = ["Installed", s.version ? `v${s.version}` : null];
  if (info.service && s.running !== null) parts.push(s.running ? "running" : "not running");
  return { text: parts.filter(Boolean).join(" · "), tone: info.service && s.running === false ? "warn" : "ok" };
}

export function InstallsPage() {
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function detect() {
    setBusy(true);
    setError(null);
    try {
      const list = await invoke<Status[]>("installs_status");
      setStatus(Object.fromEntries(list.map((s) => [s.id, s])));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void detect();
  }, []);

  const applies = (i: InstallInfo) => status[i.id]?.applies !== false;
  const installed = (i: InstallInfo) => status[i.id]?.installed === true;
  const missing = INSTALLS.filter((i) => applies(i) && status[i.id]?.installed === false);
  const counted = INSTALLS.filter(applies);
  const done = counted.filter(installed).length;
  const tabs: [Tab, string, number][] = [
    ["all", "All", counted.length],
    ...LEVELS.map((l) => [l.id, l.title, counted.filter((i) => i.level === l.id).length] as [Tab, string, number]),
    ["missing", "Not installed", missing.length],
  ];
  const visible = (i: InstallInfo) => tab === "all" || (tab === "missing" ? missing.includes(i) : i.level === tab);
  const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));
  const openPage = (id: string) => void invoke("installs_open", { id }).catch((e) => setError(errorText(e)));
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setError("Couldn't copy. Select the command and press Ctrl+C.");
    }
  };

  const row = (i: InstallInfo) => {
    const s = status[i.id];
    const st = statusLine(i, s);
    const command = isMac ? i.macCommand : i.winCommand;
    const needsMissing = (i.needs ?? []).filter((n) => status[n]?.installed === false).map((n) => INSTALLS.find((x) => x.id === n)?.name ?? n);
    const menu: MenuItem[] = [
      { label: "Open download page", onClick: () => openPage(i.id) },
      ...(command ? [{ label: "Copy install command", onClick: () => void copy(command) }] : []),
      ...(i.page ? [{ label: i.page.label, onClick: () => go(i.page!.id) }] : []),
    ];
    const action = !applies(i) ? null : installed(i) ? (
      i.page ? <button className="btn btn-sm" onClick={() => go(i.page!.id)}>Open</button> : null
    ) : (
      <button className="btn btn-primary btn-sm" onClick={() => openPage(i.id)}>Get</button>
    );
    return (
      <ConnRow
        key={i.id}
        iconId={i.icon}
        title={i.name}
        badges={<span className={`badge install-level level-${i.level}`}>{i.level}</span>}
        status={<>{st.text}<span className="muted small conn-detail"> · {i.tagline}</span></>}
        tone={st.tone}
        live={i.service && s?.installed ? !!s.running : undefined}
        note={needsMissing.length ? { text: `Needs ${needsMissing.join(" and ")} first.`, tone: "warn" } : null}
        action={action}
        menu={menu}
        open={open === i.id}
        onToggle={() => setOpen(open === i.id ? null : i.id)}
      >
        <div className="install-detail">
          <p>{i.about}</p>
          {i.caution && <div className="alert alert-warn">{i.caution}</div>}
          <div className="install-cols">
            <div>
              <h4>What it unlocks in Omnex</h4>
              <ul>{i.unlocks.map((u) => <li key={u}>{u}</li>)}</ul>
            </div>
            <div>
              <h4>How to install</h4>
              <ol>{i.steps.map((x) => <li key={x}>{x}</li>)}</ol>
            </div>
          </div>
          {command && (
            <div className="install-cmd">
              <span className="muted small">{isMac ? "Terminal" : "PowerShell"}</span>
              <code className="mono grow">{command}</code>
              <button className="btn btn-sm" onClick={() => void copy(command)}>{copied === command ? "Copied" : "Copy"}</button>
            </div>
          )}
          {s?.path && <p className="muted small mono wrap">Found at {s.path}</p>}
          {s?.detail && s.applies && <p className="muted small">{s.detail}</p>}
          {i.tip && <p className="small">💡 {i.tip}</p>}
          <div className="row">
            <button className="btn btn-sm" onClick={() => openPage(i.id)}>Open download page</button>
            {i.page && <button className="btn btn-sm" onClick={() => go(i.page!.id)}>{i.page.label}</button>}
          </div>
        </div>
      </ConnRow>
    );
  };

  return (
    <div className="page connections-page installs-page">
      <div className="row">
        <h1 className="grow">Installs</h1>
        <button className="btn" onClick={() => void detect()} disabled={busy}>{busy ? "Checking…" : "↻ Check again"}</button>
      </div>
      <p className="muted conn-intro">
        Everything Omnex can work with, what each one unlocks and how to install it. Omnex only checks what's on this computer; it never downloads or installs
        anything itself. Downloads open each maker's official page. After installing something, press Check again (some tools need an Omnex restart).
      </p>
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      <div className="install-summary card">
        <div className="row">
          <strong className="grow">{done} of {counted.length} installed</strong>
          <span className="muted small">{missing.filter((i) => i.level !== "optional").length ? `${missing.filter((i) => i.level !== "optional").length} recommended still missing` : "All required and recommended items are installed"}</span>
        </div>
        <div className="install-bar" aria-hidden><i style={{ width: `${counted.length ? (done / counted.length) * 100 : 0}%` }} /></div>
      </div>

      <div className="conn-tabs" role="tablist" aria-label="Install groups">
        {tabs.map(([id, label, n]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={"conn-tab" + (tab === id ? " active" : "")} onClick={() => setTab(id)}>
            {label}
            <span className="conn-tab-count">{n}</span>
          </button>
        ))}
      </div>

      {LEVELS.map((l) => {
        const items = INSTALLS.filter((i) => i.level === l.id && visible(i));
        if (!items.length) return null;
        const inGroup = INSTALLS.filter((i) => i.level === l.id && applies(i));
        return (
          <GroupCard key={l.id} title={l.title} hint={l.hint} active={inGroup.filter(installed).length} total={inGroup.length} unit="installed">
            {items.map(row)}
          </GroupCard>
        );
      })}
      {tab === "missing" && !missing.length && <p className="muted">Everything that applies to this computer is installed.</p>}
    </div>
  );
}
