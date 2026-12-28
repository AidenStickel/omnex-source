// Library + AI hubs (Pill Tabs phase 2, P2-D): the example's line icons and its soft panel with a header row.
// Styles: src/pills-libai.css (la-*), plus the shared .px-soft / .px-meter from pills.css.
import type { ReactNode } from "react";

const P: Record<string, string> = {
  note: "M5 3h14v18H5zM9 8h6M9 12h6M9 16h4",
  pdf: "M6 3h9l4 4v14H6zM14 3v5h5M9 14h1.5a1.5 1.5 0 0 0 0-3H9v6",
  doc: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  project: "M3 6h6l2 2h10v11H3z",
  offline: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  cpu: "M7 7h10v10H7zM10 10h4v4h-4zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4",
  ram: "M3 7h18v10H3zM7 10v4M11 10v4M15 10v4M6 17v3M10 17v3M14 17v3M18 17v3",
  disk: "M3 12h18v7H3zM3 12l3-7h12l3 7M7 16h.01",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  auto: "M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5",
  cloud: "M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z",
  sparkle: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z",
  check: "M5 12l5 5 9-10",
  plus: "M12 5v14M5 12h14",
  dl: "M12 3v12M7 10l5 5 5-5M4 21h16",
};

export function LaIcon(props: { n: string; s?: number }) {
  const s = props.s ?? 16;
  return (
    <svg className="la-ic" viewBox="0 0 24 24" width={s} height={s} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={P[props.n] ?? P.note} />
    </svg>
  );
}

/** The example's soft panel: icon, title and an optional link on the right, then the body. */
export function Panel(props: { title: string; icon: string; right?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={"px-soft la-pn" + (props.className ? " " + props.className : "")} aria-label={props.title}>
      <h3 className="la-pnh">
        <LaIcon n={props.icon} s={15} />
        {props.title}
        <span className="grow" />
        {props.right}
      </h3>
      {props.children}
    </section>
  );
}

export function Meter(props: { pct: number; label: string }) {
  return (
    <span className="px-meter" role="meter" aria-label={props.label} aria-valuenow={props.pct} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${Math.max(0, Math.min(100, props.pct))}%` }} />
    </span>
  );
}
