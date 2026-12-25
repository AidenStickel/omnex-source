// 5.14 (N181): Code with the home AI: the Cloud / Home switch, the Home AI preset row and the place tag
// every session shows. The server check and the rules live in src-tauri/src/code/home.rs.
import { useEffect, useState } from "react";
import { codeCall, type Host } from "../../lib/code";
import { checkLine, fillPreset, HOME_AI_PRESET, placeName, placeTitle, type HomeAi, type HomeCheck, type Place } from "../../lib/homeAi";
import { PickChip } from "./SessionView";

/** The switch: Cloud or Home. */
export function PlaceChip(props: { place: Place; onPick: (p: Place) => void; up?: boolean }) {
  return (
    <PickChip
      icon={props.place === "home" ? "laptop" : "globe"}
      label={placeName(props.place)}
      value={props.place}
      title="Where the AI runs"
      up={props.up}
      options={[
        { id: "cloud", label: "Cloud", desc: "Claude Code or Codex with their own sign-in" },
        { id: "home", label: "Home", desc: "Claude Code on your home AI server" },
      ]}
      onPick={props.onPick}
    />
  );
}

/** Home or Cloud on a session's tab or row. */
export function PlaceTag(props: { place: Place; model?: string | null }) {
  return <span className="cx-live" title={placeTitle(props.place, props.model)}>{placeName(props.place)}</span>;
}

/** Asks the home AI server (on the computer the session runs on) whether it is ready. */
export function useHomeCheck(on: boolean, h: HomeAi, host: Host) {
  const [check, setCheck] = useState<HomeCheck | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    let live = true;
    setCheck(null);
    const t = window.setTimeout(() => {
      void codeCall<HomeCheck>({ type: "homeCheck", url: h.baseUrl, model: h.model }, host).then((c) => { if (live) setCheck(c); }).catch(() => {});
    }, 400);
    return () => { live = false; window.clearTimeout(t); };
  }, [on, h.baseUrl, h.model, host, n]);
  return { check, recheck: () => setN((x) => x + 1) };
}

/** The Home AI preset row: server, model (from the server's list, editable) and effort. */
export function HomeAiBar(props: { value: HomeAi; onChange: (h: HomeAi) => void; check: HomeCheck | null; onRecheck: () => void }) {
  const h = props.value;
  const line = checkLine(props.check);
  const models = props.check?.models ?? [];
  // The model name comes from the server when none was typed.
  useEffect(() => {
    if (!h.model && models.length) props.onChange(fillPreset(h, models));
  }, [models.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="cx-more cx-homebar" aria-label="Home AI">
      <label className="cx-chip cx-ghost" title="ANTHROPIC_BASE_URL">Server <input className="cx-in" value={h.baseUrl} onChange={(e) => props.onChange({ ...h, baseUrl: e.target.value })} aria-label="Home AI server" /></label>
      <label className="cx-chip cx-ghost" title="ANTHROPIC_MODEL">Model <input className="cx-in" list="cx-home-models" value={h.model} placeholder="The name the server shows" onChange={(e) => props.onChange({ ...h, model: e.target.value })} aria-label="Home AI model" /></label>
      <datalist id="cx-home-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
      <PickChip label={`Effort: ${h.effort}`} value={h.effort} options={["low", "medium", "high"].map((e) => ({ id: e, label: e[0].toUpperCase() + e.slice(1) }))} onPick={(v) => props.onChange({ ...h, effort: v })} title="CLAUDE_CODE_EFFORT_LEVEL" up={false} />
      <button className="cx-chip cx-ghost" onClick={() => props.onChange(fillPreset({ ...HOME_AI_PRESET }, models))} title="Fill in the Home AI preset">Home AI preset</button>
      <button className="cx-chip cx-ghost" onClick={props.onRecheck}>Check</button>
      <span className={line.tone === "err" ? "cx-err" : line.tone === "warn" ? "cx-warnmsg" : line.tone === "ok" ? "cx-ok" : "cx-m"} role="status">{line.text}</span>
    </div>
  );
}
