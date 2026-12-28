// Roadmap (4.7.0): every release from docs/roadmap.json, what's built and
// what's next, with each feature's description. Read-only; the plan is
// changed in roadmap.json only.

import { useMemo, useState } from "react";
import data from "../../docs/roadmap.json";
import { CHANGELOG } from "../lib/changelog";
import { RELEASES, featureName, isBuilt, type Release } from "../lib/roadmap";

const DESC = data.features as Record<string, string[]>;
// 5.12: a release with a shipped version counts as built even if roadmap.json lacks its status.
const SHIPPED = CHANGELOG.map((r) => r.version);
const built_ = (r: Release) => isBuilt(r, SHIPPED);

function status(r: Release): "built" | "next" | "planned" {
  if (built_(r)) return "built";
  const firstOpen = RELEASES.find((x) => !built_(x) && x.id !== "3.1");
  return firstOpen?.id === r.id ? "next" : "planned";
}

export function RoadmapPage(props: { version: string }) {
  const [filter, setFilter] = useState<"all" | "built" | "planned">("all");
  const [open, setOpen] = useState<string | null>(null);
  const total = useMemo(() => RELEASES.reduce((n, r) => n + r.features.length, 0), []);
  const built = useMemo(() => RELEASES.filter(built_).reduce((n, r) => n + r.features.length, 0), []);
  const pct = total ? Math.round((built / total) * 100) : 0;
  const shown = RELEASES.filter((r) => filter === "all" || (filter === "built" ? built_(r) : !built_(r)));

  return (
    <div className="page">
      <h1 className="pg-dup">Roadmap</h1>
      <p className="muted">
        You're on Omnex {props.version || "—"}. {built} of {total} planned features are built ({pct}%).
      </p>
      <div className="rm-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${pct}%` }} />
      </div>
      <div className="seg" role="tablist" aria-label="Filter releases">
        {(["all", "built", "planned"] as const).map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
            {f === "all" ? "All" : f === "built" ? "Built" : "Coming up"}
          </button>
        ))}
      </div>
      <ol className="rm-list">
        {shown.map((r) => {
          const st = status(r);
          const isOpen = open === r.id;
          return (
            <li key={r.id} className={`rm-item rm-${st}`}>
              <button className="rm-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.id)}>
                <span className="rm-dot" aria-hidden />
                <span className="rm-ver mono">{r.id}</span>
                <span className="grow">
                  <strong>{r.name}</strong>
                  <span className="small muted">{r.goal}</span>
                </span>
                <span className={`badge rm-badge-${st}`}>{st === "built" ? "✓ Built" : st === "next" ? "Next" : "Planned"}</span>
                <span className="small muted">{r.features.length || r.tasks?.length || 0} items</span>
              </button>
              {isOpen && (
                <div className="rm-body">
                  <p className="small">
                    <strong>Done when:</strong> {r.exit}
                  </p>
                  <ul>
                    {r.features.map((id) => (
                      <li key={String(id)}>
                        <strong>{featureName(id)}</strong>
                        {DESC[String(id)]?.[1] && <span className="small muted"> — {DESC[String(id)][1]}</span>}
                      </li>
                    ))}
                    {r.tasks?.map((t) => <li key={t}>{t}</li>)}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
