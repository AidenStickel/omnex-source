// Camera games: an air drawing as SVG (the small game card and the full game window): each stroke in its color and
// thickness (doodle), and the fingertip cursor: a dot while the pen is down, a ring while it is up, a big ring for
// the eraser. Coordinates are 0..1 as you see them.
import type { GameCardData } from "../../lib/camera/games/card";

const pts = (s: number[]) => s.reduce<string[]>((a, v, j) => (j % 2 ? a : [...a, `${v},${s[j + 1]}`]), []).join(" ");

export function DrawSvg(props: { card: GameCardData; className: string; fit: "none" | "xMidYMid meet"; scale?: number }) {
  const c = props.card;
  const k = props.scale ?? 1;
  const strokes = c.strokes ?? [];
  const cur = c.cursor;
  return (
    <svg className={props.className} viewBox="0 0 1 1" preserveAspectRatio={props.fit} aria-label="Your air drawing">
      {strokes.map((s, i) => (
        <polyline key={i} points={pts(s)} style={c.colors?.[i] ? { stroke: c.colors[i], strokeWidth: (c.widths?.[i] ?? 6) * k, vectorEffect: "non-scaling-stroke" } : undefined} />
      ))}
      {cur && (
        <circle
          cx={cur.x}
          cy={cur.y}
          r={cur.mode === "erase" ? 0.06 : 0.012}
          className={`dr-cur dr-${cur.mode}`}
          style={{ fill: cur.mode === "down" ? c.tool?.color ?? "#ffa53c" : "none", stroke: cur.mode === "erase" ? "#ff5d5d" : c.tool?.color ?? "#ffa53c", strokeWidth: 2, vectorEffect: "non-scaling-stroke" }}
        />
      )}
    </svg>
  );
}
