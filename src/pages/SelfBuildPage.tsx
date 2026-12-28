// N208 Build itself (Omnex Next). One toggle: while it is on, Omnex improves a separate copy of itself nonstop.
// Your everyday Omnex changes only when you press Keep. Rust (src-tauri/src/selfbuild) runs the loop, the checks,
// the two slots and Keep and Undo; this page shows them.
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import "../server.css";
import { errorText } from "../lib/api";
import { Switch } from "../components/server/common";
import { actions, isNewIdea, limitsLine, onFor, slotLine, STATE_LABEL, todayLine, type Config, type Row, type SelfBuildStatus } from "../lib/selfbuild";
import { HubActions } from "../components/pills/PillShell";
import "../pills-libai.css";

function when(ms: number) {
  return ms ? new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
}

/** A picture of Next with the change (asked for when opened). */
function Picture(props: { path: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    void invoke<string>("selfbuild_picture", { path: props.path }).then(setSrc).catch(() => setSrc(""));
  }, [props.path]);
  const name = props.path.split(/[\\/]/).pop()?.replace(/\.png$/, "") ?? "";
  return src ? (
    <figure style={{ margin: 0 }}>
      <img src={src} alt={`Next, ${name} page`} style={{ maxWidth: 220, border: "1px solid var(--border)", borderRadius: 6 }} />
      <figcaption className="muted small">{name}</figcaption>
    </figure>
  ) : null;
}

function Proof(props: { r: Row }) {
  const r = props.r;
  return (
    <details className="small">
      <summary>See the proof</summary>
      {r.goal && <p className="muted small" style={{ margin: "6px 0 2px", whiteSpace: "pre-wrap" }}>{r.goal}</p>}
      <pre className="mono small" style={{ whiteSpace: "pre-wrap", margin: "6px 0", maxHeight: 220, overflow: "auto" }}>{r.proof || "(no output kept)"}</pre>
      {r.pictures.length > 0 && (
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          {r.pictures.slice(0, 6).map((p) => <Picture key={p} path={p} />)}
        </div>
      )}
    </details>
  );
}

export function SelfBuildPage() {
  const [st, setSt] = useState<SelfBuildStatus | null>(null);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [idea, setIdea] = useState("");

  const load = useCallback(
    (first = false) =>
      invoke<SelfBuildStatus>("selfbuild_status")
        .then((s) => {
          setSt(s);
          if (first) setCfg(s.config);
        })
        .catch((e) => setError(errorText(e))),
    [],
  );
  useEffect(() => void load(true), [load]);
  const on = st?.on ?? false;
  useEffect(() => {
    const t = setInterval(() => void load(), on ? 3000 : 15000);
    return () => clearInterval(t);
  }, [on, load]);

  const act = async (key: string, cmd: string, args?: Record<string, unknown>) => {
    setError("");
    setNote("");
    setBusy(key);
    try {
      const r = await invoke<unknown>(cmd, args);
      if (typeof r === "string" && r) setNote(r);
    } catch (e) {
      setError(errorText(e));
    }
    setBusy("");
    await load();
  };

  const pick = async (field: "folder" | "source") => {
    const p = await invoke<string | null>("selfbuild_pick_folder").catch(() => null);
    if (p && cfg) setCfg({ ...cfg, [field]: p });
  };

  const set = <K extends keyof Config>(k: K, v: Config[K]) => cfg && setCfg({ ...cfg, [k]: v });
  const num = (k: keyof Config, label: string, unit: string) => (
    <label className="row small" style={{ gap: 6 }}>
      {label}
      <input className="input" type="number" min={0} style={{ width: 80 }} value={String(cfg?.[k] ?? "")} onChange={(e) => set(k, Number(e.target.value) as never)} />
      {unit}
    </label>
  );

  if (!st || !cfg) {
    return (
      <div className="page selfbuild-page">
        <h1>Build itself</h1>
        {error ? <p className="error small" role="alert">{error}</p> : <p className="muted">Loading…</p>}
      </div>
    );
  }

  return (
    <div className="page selfbuild-page">
      <div className="row">
        <h1 className="grow">Build itself</h1>
        <HubActions>
          <Switch on={on} label={on ? "On" : "Off"} disabled={busy === "toggle" || st.testCopy || (!st.setUp && !on)} onChange={(v) => void act("toggle", "selfbuild_toggle", { on: v })} />
        </HubActions>
      </div>
      <p className="muted">
        While it is on, Omnex improves a separate copy of itself, Omnex Next, day and night. It finds its own work, tests every change and updates Next. Your
        everyday Omnex changes only when you press Keep.
      </p>
      {st.testCopy && <p className="muted small">Build itself runs only in your normal Omnex, not in a test copy.</p>}
      <p className="small" aria-live="polite">
        {on ? (
          <>
            <b>Now:</b> {st.now || "Starting…"} <span className="muted">· {onFor(st.onSince)}</span>
          </>
        ) : (
          <span className="muted">Off.</span>
        )}
        <span className="muted"> · {todayLine(st.todayKept, st.todayThrown)}</span>
      </p>
      {error && <p className="error small" role="alert">{error}</p>}
      {note && <p className="small" role="status">{note}</p>}

      {!st.setUp && (
        <div className="card">
          <h3>Make the Next copy</h3>
          <p className="muted small">One click makes Next's folder, its own next branch and its own empty data. Your real chats never go there.</p>
          <div className="row" style={{ gap: 8 }}>
            <label className="small grow">
              Next's folder
              <input className="input" style={{ width: "100%" }} value={cfg.folder} onChange={(e) => set("folder", e.target.value)} />
            </label>
            <button className="btn btn-sm" onClick={() => void pick("folder")}>Choose…</button>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <label className="small grow">
              Your Omnex source folder
              <input className="input" style={{ width: "100%" }} placeholder="N:\CodingStuff\Omnex" value={cfg.source} onChange={(e) => set("source", e.target.value)} />
            </label>
            <button className="btn btn-sm" onClick={() => void pick("source")}>Choose…</button>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <label className="small">
              Start from branch <input className="input" style={{ width: 120 }} value={cfg.base} onChange={(e) => set("base", e.target.value)} />
            </label>
            <label className="small">
              Your branch <input className="input" style={{ width: 120 }} value={cfg.ownerBranch} onChange={(e) => set("ownerBranch", e.target.value)} />
            </label>
          </div>
          <button className="btn btn-primary" disabled={busy === "setup" || st.testCopy || !cfg.source.trim()} onClick={() => void act("setup", "selfbuild_setup", { config: cfg })}>
            {busy === "setup" ? "Making it…" : "Make the Next copy"}
          </button>
        </div>
      )}

      <div className="card">
        <h3>Ready for you</h3>
        {st.ready.length === 0 ? (
          <p className="muted small">Nothing yet. Each change Next keeps shows up here with its proof, Keep and Undo.</p>
        ) : (
          st.ready.map((r) => {
            const a = actions(r);
            return (
              <div key={r.id} style={{ padding: "8px 0", borderTop: "1px solid var(--border)" }}>
                <div className="row">
                  {isNewIdea(r) && <span className="badge warn">New idea</span>}
                  <span className="badge">{STATE_LABEL[r.state]}</span>
                  <b className="grow">{r.title}</b>
                  <span className="muted small">{when(r.updatedAt)}</span>
                  <button className="btn btn-sm btn-primary" disabled={!a.keep || busy === r.id} title="Copy this change to your Omnex" onClick={() => void act(r.id, "selfbuild_keep", { id: r.id })}>
                    Keep
                  </button>
                  <button className="btn btn-sm" disabled={!a.undo || busy === r.id} title="Take this change out of Next" onClick={() => void act(r.id, "selfbuild_undo", { id: r.id })}>
                    Undo
                  </button>
                </div>
                {r.why && <p className="muted small" style={{ margin: "4px 0" }}>{r.why}</p>}
                <Proof r={r} />
              </div>
            );
          })
        )}
      </div>

      <div className="card">
        <div className="row">
          <h3 className="grow">Next</h3>
          <button className="btn btn-sm" disabled={!st.canOpen || st.testCopy} onClick={() => void act("open", "selfbuild_open_next")}>
            Open Next
          </button>
        </div>
        <p className="small">{slotLine(st.slots)}</p>
        {st.slots.lastError && <p className="muted small">Last problem: {st.slots.lastError}</p>}
        <p className="muted small">
          Folder: {st.nextFolder} · Data: {st.dataFolder} · Kept {st.keptTotal}, undone {st.undoneTotal}. Kept changes collect on the omnex-kept branch; merge it into your
          branch when you like.
        </p>
      </div>

      <div className="card">
        <h3>Your ideas</h3>
        <div className="row" style={{ gap: 8 }}>
          <input className="input grow" placeholder="An idea for Omnex. It goes to the front." aria-label="Your idea" value={idea} onChange={(e) => setIdea(e.target.value)} />
          <button
            className="btn btn-sm"
            disabled={!idea.trim() || busy === "idea"}
            onClick={() => void act("idea", "selfbuild_idea_add", { text: idea }).then(() => setIdea(""))}
          >
            Add
          </button>
        </div>
      </div>

      {st.recent.length > 0 && (
        <div className="card">
          <h3>Done</h3>
          {st.recent.map((r) => {
            const a = actions(r);
            return (
              <div key={r.id} className="row small" style={{ padding: "4px 0", borderTop: "1px solid var(--border)" }}>
                <span className="badge">{STATE_LABEL[r.state]}</span>
                <span className="grow" title={r.why}>{r.title}</span>
                {a.undo && (
                  <button className="btn btn-sm" disabled={busy === r.id} title="Take it back out of your Omnex" onClick={() => void act(r.id, "selfbuild_undo", { id: r.id })}>
                    Undo
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="card">
        <h3>Limits</h3>
        <p className="muted small">{limitsLine(st.config)}</p>
        <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
          {num("reserve", "Keep", "% of my Claude plan")}
          {num("claudePerDay", "", "Claude jobs a day")}
          {num("jobMinutes", "", "minutes a job")}
          {num("freeGb", "Keep", "GB free")}
          {num("cpuPercent", "Use", "% of the processor")}
          {num("moneyWeek", "$", "a week with an API key")}
        </div>
        <div className="row" style={{ gap: 8, marginTop: 8 }}>
          <label className="small grow">
            Home AI address
            <input className="input" style={{ width: "100%" }} value={cfg.homeUrl} onChange={(e) => set("homeUrl", e.target.value)} />
          </label>
          <label className="small">
            Model <input className="input" style={{ width: 160 }} value={cfg.homeModel} onChange={(e) => set("homeModel", e.target.value)} />
          </label>
        </div>
        <div className="row" style={{ gap: 8, marginTop: 8 }}>
          <Switch on={cfg.autoMove} label="Move safe fixes by themselves (small fixes after 7 days in Next with no error)" onChange={(v) => set("autoMove", v)} />
        </div>
        <button className="btn btn-sm" style={{ marginTop: 8 }} disabled={busy === "save"} onClick={() => void act("save", "selfbuild_config_save", { config: cfg })}>
          Save
        </button>
        <p className="muted small">
          A Claude subscription is meant for ordinary personal use, and running it nonstop may fall outside its terms. Read Anthropic's terms, or use an API key with a
          spending limit.
        </p>
      </div>
    </div>
  );
}
