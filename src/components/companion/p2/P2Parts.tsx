// Companion page P2 (redesign 2026-12, docs/redesign-concepts/shots/p2-*.png): the shared card, a compact select,
// the "All settings" drawer and the "Right now" card. Every card has the same header, padding and row style.
import { useEffect, type ReactNode } from "react";
import { NAVIGATE } from "../../../lib/api";
import type { CompanionSettings } from "../../../lib/companion/settings";
import { MenuUsage } from "../../MenuExtras";
import { useCameraState } from "../../camera/useCamera";
import { Ico } from "../../code/Ico";
import { moodRow, useMoodNow } from "./P2Moods";

export function P2Card(props: { title: string; icon: ReactNode; onAll?: () => void; right?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={"p2-card" + (props.className ? " " + props.className : "")} aria-label={props.title}>
      <div className="p2-ch">
        <span className="p2-ci" aria-hidden>{props.icon}</span>
        <b>{props.title}</b>
        {props.right}
        {props.onAll && <button className="p2-all" onClick={props.onAll} aria-label={`All ${props.title} settings`}>All settings <Ico n="chevR" s={12} /></button>}
      </div>
      <div className="p2-cb">{props.children}</div>
    </section>
  );
}

export function Sel<T extends string | number>(props: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string; disabled?: boolean }) {
  return (
    <select className="input p2-sel" value={String(props.value)} disabled={props.disabled} aria-label={props.label} onChange={(e) => {
      const hit = props.options.find(([v]) => String(v) === e.target.value);
      if (hit) props.onChange(hit[0]);
    }}>
      {props.options.map(([v, t]) => <option key={String(v)} value={String(v)}>{t}</option>)}
    </select>
  );
}

/** "All settings": the card's full panel in a drawer on the right. Esc or a click outside closes it. */
export function Drawer(props: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") props.onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [props.onClose]);
  return (
    <div className="p2-scrim" onClick={props.onClose}>
      <aside className="p2-drawer" role="dialog" aria-modal="true" aria-label={`${props.title}: all settings`} onClick={(e) => e.stopPropagation()}>
        <div className="p2-dh">
          <b>{props.title}</b>
          <span className="grow" />
          <button className="btn btn-sm btn-ghost" onClick={props.onClose} aria-label="Close">✕</button>
        </div>
        <div className="p2-db">{props.children}</div>
      </aside>
    </div>
  );
}

const BRAIN = { auto: "Auto by task", faster: "Faster", smarter: "Smarter" } as Record<string, string>;
const go = (p: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: p }));

/** "Right now": on or off, his mood, listening, brain and voice, the camera, AI usage, and the status card. */
export function RightNow(props: { s: CompanionSettings; name: string; onStatus: () => void }) {
  const { s } = props;
  const cam = useCameraState();
  const mood = useMoodNow();
  const listening = s.on && s.callWake;
  const rows: [string, string, string][] = [
    [s.on ? "ok" : "mut", s.on ? `${props.name} is on${s.mode ? ` · ${s.mode} mode` : ""}` : `${props.name} is off`, s.on ? "on your desktop" : "turn it on above"],
    ...(s.on ? [moodRow(mood)] : []),
    [listening ? "ok" : "mut", listening ? "Listening for “Hey Omnex”" : "Not listening for the wake word", s.alwaysListen ? "mic stays on" : "mic pauses"],
    ["acc", `Brain · ${BRAIN[s.brain] ?? s.brain}`, s.voice || "Omnex voice"],
    [cam.on ? "bad" : "mut", cam.on ? "Camera is on" : "Camera is off", cam.on ? "sees you" : "private"],
  ];
  return (
    <section className="p2-card p2-now" aria-label="Right now">
      <div className="p2-ch">
        <span className="p2-ci" aria-hidden>⚡</span>
        <b>Right now</b>
        <button className="p2-all" onClick={props.onStatus}>Show status</button>
      </div>
      <div className="p2-cb">
        {rows.map(([tone, t, sub]) => (
          <div key={t} className="p2-nr"><i className={"p2-dt " + tone} /><span className="grow">{t}</span><small>{sub}</small></div>
        ))}
        <div className="p2-sec">AI usage</div>
        <MenuUsage offline={false} onNavigate={(p) => go(p)} />
        <div className="p2-sec p2-jobs">Jobs</div>
        <div className="p2-nr"><span className="grow muted">Queue, autopilot and agents</span><button className="p2-all" onClick={() => go("automation")}>Open the queue</button></div>
      </div>
    </section>
  );
}
