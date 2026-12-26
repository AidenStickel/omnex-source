// Camera games: a pixel trophy (8 × 8 cells), gold when earned and a dim outline while still locked.
const CELLS = ["0111110", "1111111", "1111111", "0111110", "0011100", "0001000", "0011100", "0111110"];

export function PixelTrophy(props: { on?: boolean; size?: number; title?: string }) {
  const fill = props.on === false ? "rgba(255,255,255,0.16)" : "#ffc83d";
  const shade = props.on === false ? "rgba(255,255,255,0.08)" : "#d9931a";
  const s = props.size ?? 16;
  return (
    <svg width={s} height={s} viewBox="0 0 7 8" shapeRendering="crispEdges" role="img" aria-label={props.title ?? "Trophy"}>
      {props.title && <title>{props.title}</title>}
      {CELLS.flatMap((row, y) => [...row].map((c, x) => (c === "1" ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={x >= 4 && y < 4 ? shade : fill} /> : null)))}
    </svg>
  );
}
