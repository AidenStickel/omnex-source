// A list that only draws the rows in view, so thousands of voice commands scroll smoothly.
import { useState, type ReactNode } from "react";

/** Rows of a fixed height in a box of a fixed height; only the visible rows (plus a few) are drawn. */
export function VirtualRows(props: { count: number; rowHeight: number; height: number; render: (i: number) => ReactNode; label?: string }) {
  const [top, setTop] = useState(0);
  const { count, rowHeight, height } = props;
  const extra = 6;
  const first = Math.max(0, Math.floor(top / rowHeight) - extra);
  const last = Math.min(count, Math.ceil((top + height) / rowHeight) + extra);
  const rows: ReactNode[] = [];
  for (let i = first; i < last; i++) {
    rows.push(
      <div key={i} className="vrow" style={{ position: "absolute", top: i * rowHeight, left: 0, right: 0, height: rowHeight }}>
        {props.render(i)}
      </div>,
    );
  }
  return (
    <div role="list" aria-label={props.label} style={{ height: Math.min(height, Math.max(count, 1) * rowHeight), overflowY: "auto", position: "relative" }} onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
      <div style={{ height: count * rowHeight, position: "relative" }}>{rows}</div>
    </div>
  );
}
