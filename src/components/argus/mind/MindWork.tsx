// Argus mind card, Research and build tab (answers 12, 13, 14, 19): deep research reports (saved in Documents),
// game tips, "build me …" (a Code mode session in a new folder), fix my PC (each step shows its exact command and
// runs only when you approve it), new skills waiting for your OK, and "improve now".
import { useEffect, useState } from "react";
import { NAVIGATE } from "../../../lib/api";
import { parseState, STATE_KEY, type Pending } from "../../../lib/argus/mind/improve";
import { MIND_STATE } from "../../../lib/argus/mind/state";
import { rawGet } from "../../../lib/argus/mind/api";
import type { MindSettings } from "../../../lib/argus/mind/settings";
import { useMindState } from "./MindCard";

const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : "Something went wrong.");

function Ask(props: { label: string; ph: string; button: string; busy: boolean; onGo: (v: string) => void }) {
  const [v, setV] = useState("");
  return (
    <div className="mind-ask">
      <input className="input" aria-label={props.label} placeholder={props.ph} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && v.trim() && props.onGo(v)} />
      <button className="btn btn-sm" disabled={props.busy || !v.trim()} onClick={() => props.onGo(v)}>{props.button}</button>
    </div>
  );
}

export function MindWork({ s }: { s: MindSettings }) {
  const m = useMindState();
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, setPending] = useState<Pending[]>([]);
  useEffect(() => {
    const load = () => void rawGet(STATE_KEY).then((r) => setPending(parseState(r).pending)).catch(() => {});
    load();
    window.addEventListener(MIND_STATE, load);
    return () => window.removeEventListener(MIND_STATE, load);
  }, []);

  const run = async (label: string, f: () => Promise<{ say: string }>) => {
    setBusy(label);
    setMsg(label === "research" ? "Reading sources and writing the report (a minute or two)…" : "");
    try {
      setMsg((await f()).say);
    } catch (e) {
      setMsg(errText(e));
    }
    setBusy("");
  };
  const ops = () => import("../../../lib/argus/mind/ops");
  const build = () => import("../../../lib/argus/mind/buildOps");
  const fix = m.fix;

  return (
    <div className="mind-work">
      <h4>Deep research</h4>
      <Ask label="Research topic" ph="Solid-state batteries" button="Research" busy={!!busy} onGo={(t) => void run("research", async () => (await ops()).research(t, () => {}))} />
      {m.report && <p className="small">Last report: <button className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "documents" }))}>{m.report.title}</button></p>}
      <p className="muted small">Uses the key-less web search, reads the top pages, and {s.localModel.split("::")[1] ?? "the local model"} writes a cited report.</p>

      <h4>Game tips</h4>
      <Ask label="Game question" ph="How do I beat the first boss?" button="Tips" busy={!!busy} onGo={(q) => void run("tips", async () => (await ops()).gameTips(q))} />

      <h4>Build me…</h4>
      <Ask label="What to build" ph="a timer app" button="Build" busy={!!busy} onGo={(w) => void run("build", async () => (await build()).build(w))} />

      <h4>Fix my PC</h4>
      <Ask label="PC problem" ph="The sound keeps cutting out" button="Diagnose" busy={!!busy} onGo={(p) => void run("fix", async () => (await build()).diagnose(p))} />
      {fix && (
        <div className="mind-fix">
          <p className="small">{fix.summary}</p>
          <ol>
            {fix.steps.map((st, i) => (
              <li key={i}>
                <span>{st.describe}{st.risky ? " · changes the system" : ""}</span>
                <code className="small">{st.command}</code>
                {fix.done.includes(i) ? <span className="muted small">Done</span> : <button className="btn btn-sm" disabled={!!busy} onClick={() => void run(`step${i}`, async () => (await build()).runFixStep(i, true))}>Approve and run</button>}
              </li>
            ))}
          </ol>
          <p className="muted small">Nothing runs until you approve it. Argus never formats, partitions, changes how Windows starts, turns off security or downloads anything.</p>
        </div>
      )}

      <h4>New skills</h4>
      {pending.length ? (
        <ul className="mind-turns">
          {pending.map((p) => (
            <li key={p.name}>
              <span className="muted small">{p.name} · test: {p.test || "not run"}</span>
              <span>{p.description}</span>
              <span className="mind-actions">
                <button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => void run("yes", async () => (await build()).approveSkill(p.name, true))}>Turn on</button>
                <button className="btn btn-sm" disabled={!!busy} onClick={() => void run("no", async () => (await build()).approveSkill(p.name, false))}>Leave off</button>
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="muted small">None waiting. When Argus can't do something, it drafts a skill and tests it ({s.ownSkills ? "on" : "off in Settings"}).</p>}
      <button className="btn btn-sm" disabled={!!busy} onClick={() => void run("improve", async () => (await build()).improveRun(true))}>Improve now</button>
      {busy && busy !== "research" && <p className="muted small" role="status">Working…</p>}
      {msg && <p className="small" role="status">{msg}</p>}
    </div>
  );
}
