// 5.7 (N123 version switcher, N124 downgrade from GitHub), owner request for development:
// pick any Omnex version on this PC and relaunch as it, with no install, update or downgrade; or install
// another release from GitHub. Switched versions run on their own test data, so your real data is safe.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";

interface VersionEntry { version: string; kind: "build" | "dev" | "downloaded"; path: string; schema: number | null; builtAt: number | null; current: boolean; hasTestData: boolean }
interface VersionsInfo { current: string; schema: number; testVersion: string | null; folders: string[]; versions: VersionEntry[] }
interface GithubVersion { version: string; publishedAt: string | null; installable: boolean; portable: string | null; notes: string | null }

const KIND: Record<string, string> = { build: "Release build", dev: "Your latest local build", downloaded: "Downloaded" };
const date = (ms: number | null | string) => (ms ? new Date(ms).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : "");
const cmp = (a: string, b: string) => { const p = (v: string) => v.split(".").map((n) => parseInt(n, 10) || 0); const x = p(a), y = p(b); for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); return 0; };

export function VersionSwitcherCard() {
  const [info, setInfo] = useState<VersionsInfo | null>(null);
  const [pick, setPick] = useState<VersionEntry | null>(null);
  const [mode, setMode] = useState<"copy" | "fresh" | "keep">("copy");
  const [gh, setGh] = useState<GithubVersion[] | null>(null);
  const [install, setInstall] = useState<GithubVersion | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => void invoke<VersionsInfo>("versions_list").then(setInfo).catch((e) => setMsg(errorText(e)));
  useEffect(load, []);

  const run = (v: VersionEntry) => {
    setBusy(v.path); setMsg(null);
    invoke<string>("version_launch", { path: v.path, version: v.version, schema: v.schema, mode })
      .then((note) => setMsg(`${note} Omnex is closing and Omnex ${v.version} is opening. Close it to come back here.`))
      .catch((e) => { setMsg(errorText(e)); setBusy(null); });
  };
  const loadGithub = () => { setBusy("gh"); invoke<GithubVersion[]>("versions_github").then(setGh).catch((e) => setMsg(errorText(e))).finally(() => setBusy(null)); };
  const download = (g: GithubVersion) => { setBusy(g.version); invoke<string>("version_download", { version: g.version, url: g.portable }).then(() => { setMsg(`Omnex ${g.version} is downloaded. It's in the list above, ready to run.`); load(); }).catch((e) => setMsg(errorText(e))).finally(() => setBusy(null)); };
  const doInstall = (g: GithubVersion) => { setInstall(null); setBusy(g.version); setMsg(`Downloading and checking Omnex ${g.version}… Omnex restarts when it's installed.`); invoke("version_install", { version: g.version }).catch((e) => { setMsg(errorText(e)); setBusy(null); }); };

  if (!info) return <div className="card"><h3>Version switcher</h3><p className="muted small">{msg ?? "Looking for Omnex versions on this PC…"}</p></div>;
  const testing = !!info.testVersion;
  const older = (v: string) => cmp(v, info.current) < 0;
  const local = new Set(info.versions.map((v) => v.version));

  return (
    <div className="card version-card">
      <div className="row"><h3 className="grow">Version switcher</h3><span className="badge">for development</span></div>
      <p className="muted small">
        You're on <b>Omnex {info.current}</b> (data schema {info.schema}). Pick any version below and Omnex closes and reopens as it, with no install, update or downgrade.
        It runs on its own test copy of your data, so your real data is never changed. Close it and your normal Omnex comes back.
      </p>
      {testing && <p className="small tone-warn">This window is a test copy of Omnex {info.testVersion}. Switch versions from your normal Omnex.</p>}

      <div className="vs-list">
        {info.versions.map((v) => (
          <div key={v.path} className={"vs-row" + (v.current ? " current" : "") + (pick?.path === v.path ? " picked" : "")}>
            <span className="vs-ver">{v.version}</span>
            <span className="grow vs-meta">
              <b>{KIND[v.kind] ?? v.kind}</b>
              <small>{[v.builtAt ? `built ${date(v.builtAt)}` : "", v.schema ? `schema ${v.schema}` : "", v.hasTestData ? "has test data" : ""].filter(Boolean).join(" · ")}</small>
              <small className="vs-path" title={v.path}>{v.path}</small>
            </span>
            {v.current ? <span className="badge ok">running now</span> : (
              <>
                {v.hasTestData && <button className="btn btn-sm btn-ghost" onClick={() => void invoke("version_forget_data", { version: v.version }).then(load)} title="Delete this version's test data">Forget data</button>}
                <button className="btn btn-sm" disabled={testing || !!busy} onClick={() => { setPick(pick?.path === v.path ? null : v); setMode(v.hasTestData ? "keep" : "copy"); }}>Run…</button>
              </>
            )}
            {pick?.path === v.path && !v.current && (
              <div className="vs-run">
                <div className="small"><b>Data for Omnex {v.version}</b></div>
                <label className="row toggle"><input type="radio" name="vsmode" checked={mode === "copy"} onChange={() => setMode("copy")} /><span>A fresh copy of today's data {v.schema !== null && v.schema < info.schema ? "(made readable for this older version)" : ""}</span></label>
                <label className="row toggle"><input type="radio" name="vsmode" checked={mode === "fresh"} onChange={() => setMode("fresh")} /><span>Start empty</span></label>
                {v.hasTestData && <label className="row toggle"><input type="radio" name="vsmode" checked={mode === "keep"} onChange={() => setMode("keep")} /><span>Keep its test data from last time</span></label>}
                <div className="row"><button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => run(v)}>{busy === v.path ? "Opening…" : `Close Omnex and open ${v.version}`}</button><button className="btn btn-ghost btn-sm" onClick={() => setPick(null)}>Cancel</button></div>
              </div>
            )}
          </div>
        ))}
        {!info.versions.length && <p className="muted small">No other Omnex builds found yet. Add a folder that has them, or download one from GitHub below.</p>}
      </div>
      <div className="row wrap">
        <button className="btn btn-sm" onClick={() => void invoke<string | null>("versions_add_folder").then(load).catch((e) => setMsg(errorText(e)))}>＋ Add a folder with builds</button>
        <button className="btn btn-sm btn-ghost" onClick={() => void invoke("versions_open_folder").catch((e) => setMsg(errorText(e)))}>Open test-data folder</button>
        <button className="btn btn-sm btn-ghost" onClick={load}>↻ Look again</button>
      </div>
      {info.folders.length > 0 && <p className="muted small">Searching: {info.folders.join(" · ")}</p>}

      <div className="vs-github">
        <div className="row"><b className="grow">From GitHub</b><button className="btn btn-sm" disabled={busy === "gh"} onClick={loadGithub}>{gh ? "↻ Refresh" : "Show releases"}</button></div>
        <p className="muted small">Download a version to run it from the switcher (releases from 5.7 on include a copy that runs without installing), or install any release over this one, including older ones, with the same signed updater Omnex uses for updates.</p>
        {gh && (
          <div className="vs-list">
            {gh.map((g) => (
              <div key={g.version} className={"vs-row" + (g.version === info.current ? " current" : "")}>
                <span className="vs-ver">{g.version}</span>
                <span className="grow vs-meta"><b>{g.version === info.current ? "This version" : older(g.version) ? "Older release" : "Newer release"}</b><small>{date(g.publishedAt)}{local.has(g.version) ? " · on this PC" : ""}</small></span>
                {g.portable && !local.has(g.version) && <button className="btn btn-sm" disabled={!!busy} onClick={() => download(g)}>{busy === g.version ? "Downloading…" : "⭳ Download"}</button>}
                {g.installable && g.version !== info.current && <button className="btn btn-sm btn-ghost" disabled={!!busy || testing} onClick={() => setInstall(g)}>{older(g.version) ? "Downgrade" : "Install"}</button>}
              </div>
            ))}
          </div>
        )}
      </div>
      {msg && <p className="small vs-msg">{msg}</p>}
      {install && (
        <ConfirmDialog
          title={`${older(install.version) ? "Downgrade" : "Install"} to Omnex ${install.version}?`}
          body={older(install.version)
            ? `Omnex ${install.version} replaces ${info.current} on this computer. A full backup of your data is saved first (Settings → Backups), then your data is made readable for the older version: newer features' data, like 5.7's usage history, is removed from it and stays in that backup. Omnex restarts. To try a version without replacing this one, use Run in the list above instead.`
            : `Omnex ${install.version} replaces ${info.current} on this computer. Omnex restarts.`}
          confirmLabel={older(install.version) ? "Back up and downgrade" : "Install"}
          danger={older(install.version)}
          onConfirm={() => doInstall(install)}
          onCancel={() => setInstall(null)}
        />
      )}
    </div>
  );
}

/** A strip across the top while a switched version runs on test data. */
export function TestCopyBanner() {
  const [t, setT] = useState<[string, string] | null>(null);
  useEffect(() => { void invoke<[string, string] | null>("version_test_info").then(setT).catch(() => {}); }, []);
  if (!t) return null;
  return (
    <div className="test-copy-banner" role="status">
      <b>Test copy:</b> Omnex {t[0]} with separate data. Close it to return to your normal Omnex.
    </div>
  );
}
