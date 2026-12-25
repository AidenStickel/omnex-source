// N185 Router that learns from results: Settings → Multi-AI shows what each AI has proved per job type.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText } from "../lib/api";
import { modelOf, resultLine, standing, TARGETS, type Learned } from "../lib/routeLearn";

export function LearnedRouter() {
  const [data, setData] = useState<Learned | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => void invoke<Learned>("router_learned").then(setData).catch((e) => setMsg(errorText(e)));
  useEffect(load, []);
  const put = (k: string, v: string) => void api.settingsSet(k, v).then(load).catch((e) => setMsg(errorText(e)));
  const target = data?.target ?? 0.8;

  return (
    <>
      <h4>Learn from results</h4>
      <label className="row toggle">
        <input type="checkbox" checked={data?.enabled ?? true} onChange={(e) => put("router.learn", e.target.checked ? "1" : "0")} />
        <span>
          Auto picks the cheapest AI that has proved it can do the job. Checks and benchmark answers count fully; a thumbs up or down counts a quarter. Numbers are trusted after{" "}
          {data?.trustAfter ?? 20} results. Two failed checks in a row move that job up one level.
        </span>
      </label>
      <label className="small row">
        Pass rate to beat
        <select className="select" value={Math.round(target * 100)} onChange={(e) => put("router.learnTarget", e.target.value)} aria-label="Pass rate to beat">
          {TARGETS.map((t) => (
            <option key={t} value={t}>
              {t}%
            </option>
          ))}
        </select>
      </label>
      {msg && <p className="small danger-text">{msg}</p>}
      <ul className="ordered-list">
        {(data?.rows.length ?? 0) === 0 && <li className="muted small">No results yet. Code checks, Automation checks, Plan and build steps and the benchmark add them.</li>}
        {data?.rows.slice(0, 30).map((s) => {
          const st = standing(s, target, data.trustAfter);
          return (
            <li key={`${s.key}|${s.job}`} className="row small">
              <span className="grow" title={s.key}>
                {modelOf(s.key)} · {s.job}
              </span>
              <span className="muted">{resultLine(s)}</span>
              <span className={st.tone === "ok" ? "ok-text" : st.tone === "bad" ? "danger-text" : "muted"}>{st.label}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
