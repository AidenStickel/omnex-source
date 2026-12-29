// Camera page: small panels and controls (own classes, so the page doesn't depend on the Companion page's).
import type { ReactNode } from "react";

export function Panel(props: { title: string; right?: ReactNode; icon?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={"cam-panel" + (props.className ? " " + props.className : "")} aria-label={props.title}>
      <div className="cam-ph">
        <span>{props.icon}{props.title}</span>
        {props.right && <span className="r">{props.right}</span>}
      </div>
      <div className="cam-pb">{props.children}</div>
    </section>
  );
}

export function Row(props: { label: string; sub?: string; children: ReactNode }) {
  return (
    <div className="cam-r">
      <div className="l">
        {props.label}
        {props.sub && <small>{props.sub}</small>}
      </div>
      {props.children}
    </div>
  );
}

export function Seg<T extends string | number>(props: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <span className="cam-seg" role="group" aria-label={props.label}>
      {props.options.map(([v, t]) => (
        <button key={String(v)} className={props.value === v ? "on" : ""} aria-pressed={props.value === v} onClick={() => props.onChange(v)}>
          {t}
        </button>
      ))}
    </span>
  );
}

export function Check(props: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <label className="cam-check">
      <input type="checkbox" checked={props.on} onChange={(e) => props.onChange(e.target.checked)} aria-label={props.label} /> {props.label}
    </label>
  );
}

/** The red "Camera on" light (or a quiet "Camera off"). */
export function LiveTag(props: { on: boolean; users?: string[] }) {
  const who = (props.users ?? []).map((u) => USER_LABEL[u] ?? u);
  return (
    <span className={"cam-live" + (props.on ? " on" : "")} role="status" title={who.length ? `Used by: ${who.join(", ")}` : undefined}>
      {props.on ? "Camera on" : "Camera off"}
    </span>
  );
}

export const USER_LABEL: Record<string, string> = { page: "Camera page", vision: "tracking (presence, gestures, expressions, games)", "show-and-ask": "show-and-ask", scan: "scanning", record: "recording", call: "call", calibrate: "camera calibration" };

export const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : String(e));
