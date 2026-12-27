// Settings → Backup (owner, 2026-12-27): back up everything Omnex needs onto a drive you pick, for a new PC
// or just in case. Loaded on demand (start-up budget). The plan is src/lib/backup/plan.ts; the copy runs in
// Rust (src-tauri/src/fullbackup). The steps match docs/Omnex_Backup_and_New_PC_Guide.pdf.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api, errorText } from "../../lib/api";
import {
  buildPlan, decodeChoices, etaSeconds, fits, folderName, formatBytes, formatEta, insideSource, itemJobs, itemSize, ITEMS, jobKey,
  measureTarget, NEVER, textBar, totalBytes, type Choices, type Fit, type Job, type Roots, type Sized,
} from "../../lib/backup/plan";
import { buildManifest, buildRestoreMd, summarize, type Done } from "../../lib/backup/manifest";

const CHOICES_KEY = "omnex.backupChoices";
const REPO_SETTING = "device.backupRepoDir";

interface Progress { item: string; current: string; bytesDone: number; bytesTotal: number; filesDone: number; job: number; jobs: number }
type Phase = "idle" | "confirm" | "running" | "done";

function loadChoices(): Choices {
  try { return decodeChoices(JSON.parse(localStorage.getItem(CHOICES_KEY) || "null")); } catch { return decodeChoices(null); }
}

export default function BackupCard() {
  const [roots, setRoots] = useState<Roots | null>(null);
  const [choices, setChoices] = useState<Choices>(loadChoices);
  const [sizes, setSizes] = useState<Record<string, Sized | undefined>>({});
  const [docker, setDocker] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [target, setTarget] = useState<string | null>(null);
  const [fit, setFit] = useState<Fit | null>(null);
  const [plan, setPlan] = useState<Job[]>([]);
  const [prog, setProg] = useState<Progress | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const started = useRef(0);
  const ctx = useRef<{ roots: Roots; choices: Choices; plan: Job[] } | null>(null);

  const loadRoots = () => invoke<Roots>("fullbackup_roots").then(setRoots).catch((e) => setMsg(errorText(e)));
  useEffect(() => { void loadRoots(); void invoke<boolean>("fullbackup_docker").then(setDocker).catch(() => setDocker(false)); }, []);

  // Measure every part (ticked or not) one at a time, so the sizes fill in live.
  useEffect(() => {
    if (!roots) return;
    let stop = false;
    void (async () => {
      for (const j of ITEMS.flatMap((i) => itemJobs(i.id, roots))) {
        const where = measureTarget(j);
        if (stop || !where) continue;
        const exclude = j.kind === "git" ? ["worktrees"] : j.exclude;
        const m = await invoke<Sized>("fullbackup_measure", { src: where, exclude }).catch(() => ({ exists: false, bytes: 0, files: 0 }));
        if (!stop) setSizes((s) => ({ ...s, [jobKey(j)]: m }));
      }
    })();
    return () => { stop = true; };
  }, [roots]);

  // Live progress and the result.
  useEffect(() => {
    const un1 = listen<Progress>("fullbackup://progress", (e) => setProg(e.payload));
    const un2 = listen<Done>("fullbackup://done", (e) => void finish(e.payload));
    return () => { void un1.then((f) => f()); void un2.then((f) => f()); };
  }, []);

  const toggle = (id: keyof Choices, v: boolean) => {
    const c = { ...choices, [id]: v };
    setChoices(c);
    localStorage.setItem(CHOICES_KEY, JSON.stringify(c));
  };

  const measuring = !!roots && ITEMS.some((i) => !itemSize(i.id, roots, sizes).measured);
  const current = roots ? buildPlan(roots, choices, sizes) : [];
  const total = totalBytes(current);

  async function pick() {
    setMsg(null);
    const dir = await invoke<string | null>("fullbackup_pick", { title: null }).catch((e) => { setMsg(errorText(e)); return null; });
    if (!dir || !roots) return;
    const p = buildPlan(roots, choices, sizes);
    const inside = insideSource(dir, p);
    if (inside) { setMsg(`The backup can't go inside a folder it copies (${inside}). Pick your external drive.`); return; }
    const free = await invoke<number | null>("fullbackup_free", { path: dir }).catch(() => null);
    setTarget(dir);
    setPlan(p);
    setFit(fits(totalBytes(p), free));
    setPhase("confirm");
  }

  async function start() {
    if (!roots || !target) return;
    setMsg(null);
    setProg(null);
    setDone(null);
    ctx.current = { roots, choices, plan };
    started.current = Date.now();
    try {
      await invoke<string>("fullbackup_start", { target, folder: folderName(new Date()), jobs: plan });
      setPhase("running");
    } catch (e) {
      setMsg(errorText(e));
      setPhase("idle");
    }
  }

  async function finish(d: Done) {
    setDone(d);
    setPhase("done");
    const c = ctx.current;
    if (!c || d.error) return;
    const m = buildManifest({ roots: c.roots, choices: c.choices, plan: c.plan, done: d, at: new Date() });
    try {
      await invoke("fullbackup_write", { name: "manifest.json", text: JSON.stringify(m, null, 2) });
      await invoke("fullbackup_write", { name: "RESTORE.md", text: buildRestoreMd(m) });
    } catch (e) {
      setMsg(`The files are copied, but the manifest couldn't be written: ${errorText(e)}`);
    }
  }

  async function pickRepo() {
    const dir = await invoke<string | null>("fullbackup_pick", { title: "Where is the Omnex source code?" }).catch(() => null);
    if (!dir) return;
    await api.settingsSet(REPO_SETTING, dir).catch(() => {});
    setSizes({});
    void loadRoots();
  }

  const sizeText = (id: keyof Choices) => {
    if (!roots) return "";
    const s = itemSize(id, roots, sizes);
    if (!s.measured) return "measuring…";
    if (!s.found) return "not found on this PC";
    return `${formatBytes(s.bytes)}${s.files ? ` · ${s.files.toLocaleString()} files` : ""}`;
  };

  const pct = prog && prog.bytesTotal > 0 ? prog : null;
  const eta = prog ? etaSeconds(prog.bytesDone, prog.bytesTotal, Date.now() - started.current) : null;
  const sum = done ? summarize(done) : null;

  return (
    <div className="card backup-card">
      <h3>Back up everything</h3>
      <p className="muted small">
        Copies Omnex, Argus's memory and learning, your voices, tools and wallpaper onto a drive you pick (an external USB drive or SSD is best).
        Use it before moving to a new PC, or just in case. It only copies: nothing on this PC is changed, moved or deleted.
        The full steps, including the new PC, are in the Backup and New PC guide (Omnex Stuff folder).
      </p>

      <div className="backup-items" role="group" aria-label="What to back up">
        {ITEMS.map((i) => (
          <label key={i.id} className="row toggle" style={{ alignItems: "flex-start" }}>
            <input type="checkbox" checked={choices[i.id]} disabled={phase === "running"} onChange={(e) => toggle(i.id, e.target.checked)} />
            <span>
              <b>{i.label}</b> <span className="muted small">({sizeText(i.id)}{i.id === "syncServer" && docker === false ? " · Docker or the server isn't running" : ""})</span>
              <br />
              <span className="muted small">{i.detail}</span>
              {i.warn && choices[i.id] && <><br /><span className="small" style={{ color: "var(--warn, #d9a43a)" }}>{i.warn}</span></>}
              {i.id === "source" && (
                <><br /><span className="muted small">Folder: {roots?.repoDir ?? "not found"} </span>
                <button className="link-btn" onClick={() => void pickRepo()} disabled={phase === "running"}>Change…</button></>
              )}
            </span>
          </label>
        ))}
      </div>

      <p className="small"><b>Total: {formatBytes(total)}</b>{measuring ? " so far (still measuring)" : ""}.</p>
      <details className="small">
        <summary>Never included (copy these by hand)</summary>
        <ul className="tight">{NEVER.map((n) => <li key={n.what}><b>{n.what}</b>: {n.why}</li>)}</ul>
      </details>

      {phase === "idle" && (
        <div className="row">
          <button className="btn btn-primary" onClick={() => void pick()} disabled={!roots || measuring}>
            {measuring ? "Measuring…" : "Back up now…"}
          </button>
          <span className="muted small">Asks where the backup should go.</span>
        </div>
      )}

      {phase === "confirm" && fit && target && (
        <div className={fit.ok ? "alert" : "alert error"} role="status">
          <p>Backup to <b>{target}</b></p>
          <p className="small">{fit.message}</p>
          <div className="row">
            {fit.ok && <button className="btn btn-primary" onClick={() => void start()}>Start backup</button>}
            <button className="btn" onClick={() => void pick()}>Pick another folder</button>
            <button className="btn btn-ghost" onClick={() => setPhase("idle")}>Cancel</button>
          </div>
        </div>
      )}

      {phase === "running" && (
        <div className="backup-run" role="status" aria-live="polite">
          <progress aria-label="Backup progress" max={pct?.bytesTotal ?? 1} value={pct ? Math.min(pct.bytesDone, pct.bytesTotal) : 0} style={{ width: "100%" }} />
          <p className="small" style={{ fontFamily: "Consolas, monospace" }}>
            {prog ? textBar(prog.bytesDone, prog.bytesTotal) : textBar(0, 1)} · {formatBytes(prog?.bytesDone ?? 0)} of {formatBytes(prog?.bytesTotal ?? total)} · {(prog?.filesDone ?? 0).toLocaleString()} files · {formatEta(eta)}
          </p>
          <p className="muted small" style={{ overflowWrap: "anywhere" }}>
            Step {prog?.job ?? 0} of {prog?.jobs ?? plan.length}: {ITEMS.find((i) => i.id === prog?.item)?.label ?? "starting"} · {prog?.current ?? ""}
          </p>
          <button className="btn" onClick={() => void invoke("fullbackup_cancel")}>Cancel</button>
        </div>
      )}

      {phase === "done" && done && sum && (
        <div className={done.error || done.cancelled ? "alert error" : "alert"} role="status">
          <p>
            {done.error ? `The backup stopped: ${done.error}` : done.cancelled ? "Cancelled. The part copied so far stays in the backup folder; delete it yourself if you don't want it." : "Backup done."}
          </p>
          <p className="small">
            {sum.files.toLocaleString()} files, {formatBytes(sum.bytes)} in {Math.round(done.seconds)} s → {done.dir}
            {!done.error && " (with manifest.json, RESTORE.md and checksums.sha256)"}
          </p>
          {sum.skipped.length > 0 && (
            <details className="small">
              <summary>{sum.skipped.length} file(s) couldn't be copied</summary>
              <ul className="tight">{sum.skipped.slice(0, 50).map((s, i) => <li key={i} style={{ overflowWrap: "anywhere" }}>{s.path}: {s.reason}</li>)}</ul>
              {sum.skipped.length > 50 && <p className="muted small">…and {sum.skipped.length - 50} more in manifest.json.</p>}
            </details>
          )}
          <div className="row">
            <button className="btn" onClick={() => void invoke("fullbackup_open").catch((e) => setMsg(errorText(e)))}>Open backup folder</button>
            <button className="btn btn-ghost" onClick={() => setPhase("idle")}>Close</button>
          </div>
        </div>
      )}

      {msg && <p className="error-text small">{msg}</p>}
    </div>
  );
}
