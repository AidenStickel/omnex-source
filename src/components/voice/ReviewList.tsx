// The review list of suggested voice commands: search, filter by kind, turn the shown ones on or off, delete
// them, and edit a phrase. Draws only the rows in view, so thousands stay smooth.
import { useMemo, useState } from "react";
import { askYes } from "../../lib/ask";
import { describeLearnedStep, type ReviewItem, type ScanTarget } from "../../lib/voice/learned";
import { VirtualRows } from "./VirtualRows";

export const KINDS: [string, string][] = [["all", "All kinds"], ["app", "Apps"], ["project", "Projects"], ["folder", "Folders"], ["omnex", "Omnex"], ["group", "Groups of apps"]];

type Show = "all" | "on" | "off" | "ai" | "conflict";

/** Items the filters let through (deleted ones never show). */
export function filterItems(items: ReviewItem[], q: string, kind: string, show: Show, targets: Record<string, ScanTarget>): ReviewItem[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((i) => {
    if (i.deleted || (kind !== "all" && i.kind !== kind)) return false;
    if (show === "on" && !i.on) return false;
    if (show === "off" && (i.on || i.conflict)) return false;
    if (show === "ai" && i.source !== "ai") return false;
    if (show === "conflict" && !i.conflict) return false;
    if (!words.length) return true;
    const text = `${i.phrase} ${i.steps.map((s) => describeLearnedStep(s, targets)).join(" ")}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export function ReviewList(props: { items: ReviewItem[]; setItems: (f: (l: ReviewItem[]) => ReviewItem[]) => void; targets: Record<string, ScanTarget> }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [show, setShow] = useState<Show>("all");
  const shown = useMemo(() => filterItems(props.items, q, kind, show, props.targets), [props.items, q, kind, show, props.targets]);
  const keys = () => new Set(shown.map((i) => i.key));
  const patch = (key: string, p: Partial<ReviewItem>) => props.setItems((l) => l.map((i) => (i.key === key ? { ...i, ...p } : i)));
  const setOn = (on: boolean) => {
    const k = keys();
    props.setItems((l) => l.map((i) => (k.has(i.key) && !i.conflict && !i.deleted ? { ...i, on } : i)));
  };
  const del = async () => {
    if (!shown.length || !(await askYes(`Delete the ${shown.length} command${shown.length === 1 ? "" : "s"} shown? They won't be saved.`))) return;
    const k = keys();
    props.setItems((l) => l.map((i) => (k.has(i.key) ? { ...i, deleted: true, on: false } : i)));
  };
  const counts = useMemo(() => Object.fromEntries(KINDS.map(([k]) => [k, props.items.filter((i) => !i.deleted && (k === "all" || i.kind === k)).length])), [props.items]);

  return (
    <>
      <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center", margin: "6px 0" }}>
        <input className="input" style={{ flex: "1 1 180px" }} placeholder="Search phrases, apps, folders…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search suggestions" />
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
          {KINDS.filter(([k]) => k === "all" || counts[k]).map(([k, label]) => (
            <option key={k} value={k}>{label} ({counts[k]})</option>
          ))}
        </select>
        <select className="input" value={show} onChange={(e) => setShow(e.target.value as Show)} aria-label="Show">
          <option value="all">On and off</option>
          <option value="on">On only</option>
          <option value="off">Off only</option>
          <option value="ai">AI suggestions</option>
          <option value="conflict">Can't be used</option>
        </select>
      </div>
      <div className="row" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <span className="muted small grow">Showing {shown.length} of {counts.all}</span>
        <button className="btn btn-sm" disabled={!shown.length} onClick={() => setOn(true)}>Turn shown on</button>
        <button className="btn btn-sm" disabled={!shown.length} onClick={() => setOn(false)}>Turn shown off</button>
        <button className="btn btn-sm" disabled={!shown.length} onClick={() => void del()}>Delete shown</button>
      </div>
      <VirtualRows
        count={shown.length}
        rowHeight={36}
        height={360}
        label="Suggested voice commands"
        render={(n) => {
          const i = shown[n];
          const what = i.steps.map((s) => describeLearnedStep(s, props.targets)).join(", then ");
          return (
            <div className="row small" role="listitem" style={{ gap: 8, alignItems: "center", height: "100%" }}>
              <input type="checkbox" checked={i.on} disabled={!!i.conflict} onChange={(e) => patch(i.key, { on: e.target.checked })} aria-label={`Use “${i.phrase}”`} />
              <input className="input" style={{ width: 210 }} value={i.phrase} onChange={(e) => patch(i.key, { phrase: e.target.value })} aria-label="Phrase" disabled={!!i.conflict} />
              <span className="grow muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={what}>
                {what}
                {i.source === "ai" ? " · AI" : ""}
                {i.renamedFrom ? ` · was ${i.renamedFrom}` : ""}
                {i.conflict ? <span className="tone-warn"> · {i.conflict}</span> : null}
              </span>
              <button className="link-btn" onClick={() => patch(i.key, { deleted: true, on: false })} aria-label={`Delete “${i.phrase}”`}>Delete</button>
            </div>
          );
        }}
      />
    </>
  );
}
