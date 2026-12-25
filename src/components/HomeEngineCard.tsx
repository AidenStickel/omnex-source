// 5.13 (N175): the home engine card on AI & Setup. Omnex starts, stops and watches the
// home AI (llama.cpp, Strata, Ollama, LM Studio); the owner never opens a command window.
// Built from the same pieces as the other Connections rows. The Rust side is src-tauri/src/engine.rs.

import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import { ConnRow, GroupCard, type Tone } from "../pages/ConnectionsPage";
import { Switch } from "./server/common";
import "../server.css";

type Kind = "strata" | "llamacpp" | "ollama" | "lmstudio";
type Engine = { kind: Kind; program: string; model: string; port: number; context: number; args: string[]; autostart: boolean; autostartCopy?: string };
type Stage = "stopped" | "starting" | "loading" | "ready" | "failed" | "external";
type Status = {
  kind: Kind; stage: Stage; detail: string; ours: boolean; port: number; model: string; context: number;
  restarts: number; speed: number | null; memory: number | null; failLog: string[]; uptime: number | null;
};
type Found = { kind: Kind; program: string | null; port: number | null; running: boolean; ours: boolean; detail: string };

const KINDS: Kind[] = ["llamacpp", "strata", "ollama", "lmstudio"];
const LABEL: Record<Kind, string> = { llamacpp: "llama.cpp", strata: "Strata", ollama: "Ollama", lmstudio: "LM Studio" };
const PORT: Record<Kind, number> = { llamacpp: 8080, strata: 8080, ollama: 11434, lmstudio: 1234 };
const RUNS_HERE = (k: Kind) => k === "llamacpp" || k === "strata";
const DEFAULT_ARGS: Record<Kind, string[]> = {
  llamacpp: ["--host", "127.0.0.1", "--port", "{port}", "-m", "{model}", "-c", "{context}", "--metrics"],
  strata: ["--host", "127.0.0.1", "--port", "{port}", "-m", "{model}", "-c", "{context}"],
  ollama: [],
  lmstudio: [],
};
const STAGE: Record<Stage, [string, Tone]> = {
  stopped: ["Stopped", "muted"],
  starting: ["Starting", "warn"],
  loading: ["Loading the model", "warn"],
  ready: ["Ready", "ok"],
  failed: ["Failed", "bad"],
  external: ["Running (not started by Omnex)", "ok"],
};

const fileName = (p: string) => p.split(/[\\/]/).pop() || p;
const gib = (n: number) => `${(n / 1024 ** 3).toFixed(1)} GB`;
const blank = (kind: Kind): Engine => ({ kind, program: "", model: "", port: PORT[kind], context: 8192, args: [], autostart: false });
const isRunning = (s?: Status) => s?.stage === "starting" || s?.stage === "loading" || s?.stage === "ready";

export function HomeEngineCard() {
  const [engines, setEngines] = useState<Engine[]>([]);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<Engine | null>(null);
  const [argText, setArgText] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [logs, setLogs] = useState<{ kind: Kind; lines: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = async () => setStatuses(await invoke<Status[]>("engine_status"));
  useEffect(() => {
    void invoke<Engine[]>("engine_list").then(setEngines).catch(e => setError(errorText(e)));
    let active = true;
    const tick = () => void invoke<Status[]>("engine_status").then(s => active && setStatuses(s)).catch(() => {});
    tick();
    const timer = window.setInterval(tick, 2000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  const logKind = logs?.kind;
  useEffect(() => {
    if (!logKind) return;
    const timer = window.setInterval(() => void invoke<string[]>("engine_logs", { kind: logKind }).then(lines => setLogs({ kind: logKind, lines })).catch(() => {}), 2000);
    return () => window.clearInterval(timer);
  }, [logKind]);

  const run = async (f: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await f(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const edit = (e: Engine) => { setDraft(e); setArgText((e.args.length ? e.args : DEFAULT_ARGS[e.kind]).join("\n")); };
  const store = (e: Engine) => run(async () => { setEngines(await invoke<Engine[]>("engine_save", { engine: e })); await refresh(); });
  const save = (e: Engine) => run(async () => {
    const args = argText.split(/\r?\n/).map(a => a.trim()).filter(Boolean);
    const sameAsDefault = args.join("\n") === DEFAULT_ARGS[e.kind].join("\n");
    setEngines(await invoke<Engine[]>("engine_save", { engine: { ...e, args: sameAsDefault ? [] : args } }));
    setDraft(null); setOpen(e.kind); await refresh();
  });
  const pick = (what: "program" | "model") => run(async () => {
    const path = await invoke<string | null>("engine_pick", { what });
    if (path && draft) setDraft({ ...draft, [what]: path });
  });
  const use = (f: Found) => {
    const base = engines.find(e => e.kind === f.kind) ?? blank(f.kind);
    edit({ ...base, program: f.program ?? base.program, port: f.port ?? base.port });
    setFound(null); setOpen(f.kind === base.kind && engines.some(e => e.kind === f.kind) ? f.kind : "add");
  };
  const act = (kind: Kind, action: "start" | "stop" | "restart") => run(async () => { await invoke(`engine_${action}`, { kind }); await refresh(); });
  const showLogs = (kind: Kind) => run(async () => setLogs(logs?.kind === kind ? null : { kind, lines: await invoke<string[]>("engine_logs", { kind }) }));

  const form = draft && (
    <form onSubmit={e => { e.preventDefault(); void save(draft); }}>
      <label className="conn-field">
        <span className="conn-field-label">Engine</span>
        <select className="select" value={draft.kind} onChange={e => { const k = e.target.value as Kind; edit(engines.find(x => x.kind === k) ?? { ...blank(k), program: draft.program, model: draft.model }); }}>
          {KINDS.map(k => <option key={k} value={k}>{LABEL[k]}</option>)}
        </select>
      </label>
      {RUNS_HERE(draft.kind) ? (
        <>
          <div className="conn-field">
            <span className="conn-field-label">Program</span>
            <div className="row"><input className="input grow mono" aria-label="Program" value={draft.program} placeholder="Full path to llama-server or Strata" onChange={e => setDraft({ ...draft, program: e.target.value })} /><button type="button" className="btn btn-sm" onClick={() => pick("program")}>Choose…</button></div>
          </div>
          <div className="conn-field">
            <span className="conn-field-label">Model file</span>
            <div className="row"><input className="input grow mono" aria-label="Model file" value={draft.model} placeholder="Full path to a .gguf file" onChange={e => setDraft({ ...draft, model: e.target.value })} /><button type="button" className="btn btn-sm" onClick={() => pick("model")}>Choose…</button></div>
          </div>
          <div className="row">
            <label className="conn-field"><span className="conn-field-label">Port</span><input className="input narrow" type="number" min={1} max={65535} value={draft.port} onChange={e => setDraft({ ...draft, port: Number(e.target.value) || 0 })} /></label>
            <label className="conn-field"><span className="conn-field-label">Context (tokens)</span><input className="input narrow" type="number" min={0} max={4194304} step={1024} value={draft.context} onChange={e => setDraft({ ...draft, context: Number(e.target.value) || 0 })} /></label>
          </div>
          <label className="conn-field">
            <span className="conn-field-label">Arguments</span>
            <textarea className="input mono" rows={6} value={argText} onChange={e => setArgText(e.target.value)} style={{ width: "100%" }} />
          </label>
          <p className="muted small">One argument per line. {"{model}"}, {"{port}"} and {"{context}"} fill in from the boxes above. Omnex always keeps the engine on 127.0.0.1.</p>
        </>
      ) : (
        <p className="muted small">Omnex starts {LABEL[draft.kind]} on the address in its Connections row. Choose models in Local models.</p>
      )}
      <div className="row">
        <button className="btn btn-primary btn-sm" disabled={busy}>Save</button>
        {RUNS_HERE(draft.kind) && <button type="button" className="btn btn-sm" onClick={() => setArgText(DEFAULT_ARGS[draft.kind].join("\n"))}>Reset arguments</button>}
        <button type="button" className="btn btn-sm" onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </form>
  );

  const running = statuses.filter(s => isRunning(s) || s.stage === "external").length;
  return (
    <GroupCard title="Home AI engine" hint="Omnex starts, stops and watches it" active={running} total={engines.length} unit="running">
      {engines.map(engine => {
        const kind = engine.kind;
        const status = statuses.find(s => s.kind === kind);
        const [stageText, tone] = STAGE[status?.stage ?? "stopped"];
        const ours = !!status?.ours;
        const isOpen = open === kind;
        const external = status?.stage === "external";
        return (
          <ConnRow
            key={kind}
            iconId={kind}
            title={LABEL[kind]}
            live={isRunning(status) || external}
            status={stageText}
            tone={tone}
            note={status?.stage === "failed" ? { text: status.detail, tone: "bad" } : null}
            action={isRunning(status) && ours
              ? <button className="btn btn-sm" disabled={busy} onClick={() => act(kind, "stop")}>Stop</button>
              : <button className="btn btn-sm btn-primary" disabled={busy || external} onClick={() => act(kind, "start")}>Start</button>}
            menu={[
              { label: "Restart", onClick: () => act(kind, "restart"), disabled: busy || external },
              { label: logs?.kind === kind ? "Hide logs" : "Logs", onClick: () => { setOpen(kind); showLogs(kind); } },
              { label: "Settings", onClick: () => { setOpen(kind); edit(engine); } },
            ]}
            open={isOpen}
            onToggle={() => setOpen(isOpen ? null : kind)}
          >
            <dl className="kv">
              <dt>Model</dt><dd className="wrap" title={engine.model}>{RUNS_HERE(kind) ? fileName(engine.model) || "None chosen" : "Set in Local models"}</dd>
              <dt>Context</dt><dd>{RUNS_HERE(kind) ? `${engine.context.toLocaleString()} tokens` : "Set by the app"}</dd>
              <dt>Speed</dt><dd>{status?.speed != null ? `${status.speed.toFixed(1)} tokens/s` : "No reading yet"}</dd>
              <dt>Memory</dt><dd>{status?.memory != null ? gib(status.memory) : "No reading yet"}</dd>
              <dt>Port</dt><dd>{status?.port ?? engine.port}</dd>
              <dt>Restarts</dt><dd>{status?.restarts ?? 0} in the last 10 minutes</dd>
            </dl>
            {status && status.detail !== "Stopped" && <p className="small" role="status">{status.detail}</p>}
            <div className="row">
              <button className="btn btn-sm" disabled={busy || external} onClick={() => act(kind, "restart")}>Restart</button>
              <button className="btn btn-sm" disabled={busy} onClick={() => showLogs(kind)}>{logs?.kind === kind ? "Hide logs" : "Logs"}</button>
              <button className="btn btn-sm" disabled={busy} onClick={() => (draft?.kind === kind ? setDraft(null) : edit(engine))}>{draft?.kind === kind ? "Close settings" : "Settings"}</button>
            </div>
            <div className="conn-field">
              <Switch on={engine.autostart} disabled={busy} onChange={v => void store({ ...engine, autostart: v })} label="Start with Omnex (only if nothing else uses the port)" />
            </div>
            {status?.stage === "failed" && status.failLog.length > 0 && (
              <div className="conn-field"><span className="conn-field-label">Last {status.failLog.length} log lines</span><pre className="run-out">{status.failLog.join("\n")}</pre></div>
            )}
            {logs?.kind === kind && <div className="conn-field"><span className="conn-field-label">Log</span><pre className="run-out" aria-label="Engine log">{logs.lines.length ? logs.lines.join("\n") : "No log lines yet."}</pre></div>}
            {draft?.kind === kind && form}
          </ConnRow>
        );
      })}
      <ConnRow
        iconId="local"
        title={engines.length ? "Add another engine" : "Set up your home AI"}
        status="Find it on this computer, or set it up by hand"
        tone="muted"
        action={<button className="btn btn-sm" disabled={busy} onClick={() => run(async () => { setFound(await invoke<Found[]>("engine_find")); setOpen("add"); })}>Find home AI</button>}
        menu={[{ label: "Set up by hand", onClick: () => { setOpen("add"); edit(blank("llamacpp")); } }]}
        open={open === "add"}
        onToggle={() => setOpen(open === "add" ? null : "add")}
      >
        {found && !found.length && <p className="muted small">Nothing answers on ports 8080, 1234 or 11434, and no engine program was found. Set it up by hand and choose the program.</p>}
        {found?.map((f, i) => (
          <div className="row" key={i}>
            <span className="grow small">{LABEL[f.kind]} · {f.detail}</span>
            {f.program && <button className="btn btn-sm" onClick={() => use(f)}>Use</button>}
          </div>
        ))}
        {!draft && <button className="btn btn-sm" onClick={() => edit(blank("llamacpp"))}>Set up by hand</button>}
        {draft && !engines.some(e => e.kind === draft.kind) && form}
      </ConnRow>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
    </GroupCard>
  );
}
