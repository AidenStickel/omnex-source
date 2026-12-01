// 5.6.7: the new Omnex logo (owner's pick: "Glass ring", docs/intro-logo-looks/01-logos.png).
// A thick frosted hexagon ring with violet, pink and teal light running through it.
import { useId } from "react";

const hex = (r: number) => {
  const p = [0, 1, 2, 3, 4, 5].map((k) => {
    const a = (Math.PI / 180) * (60 * k - 90);
    return `${(50 + r * Math.cos(a)).toFixed(2)},${(50 + r * Math.sin(a)).toFixed(2)}`;
  });
  return `M${p.join(" L")}Z`;
};

/** `animated` (5.6.10): a loop of light runs around the ring while it gently breathes; Settings can turn it off. */
export function GlassRing(props: { size?: number; glow?: boolean; animated?: boolean; className?: string; title?: string }) {
  const id = useId().replace(/:/g, "");
  const s = props.size ?? 32;
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 100 100"
      className={"glass-ring" + (props.glow ? " glow" : "") + (props.animated ? " animated" : "") + (props.className ? ` ${props.className}` : "")}
      role={props.title ? "img" : undefined}
      aria-label={props.title}
      aria-hidden={props.title ? undefined : true}
    >
      <defs>
        <linearGradient id={`r${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset=".5" stopColor="#f472b6" />
          <stop offset="1" stopColor="#2dd4bf" />
        </linearGradient>
        <radialGradient id={`i${id}`} cx=".4" cy=".35" r=".7">
          <stop offset="0" stopColor="rgba(255,255,255,.35)" />
          <stop offset="1" stopColor="rgba(255,255,255,0)" />
        </radialGradient>
      </defs>
      <path d={hex(42)} fill={`url(#i${id})`} stroke={`url(#r${id})`} strokeWidth="11" strokeLinejoin="round" />
      <path d={hex(47)} fill="none" stroke="rgba(255,255,255,.5)" strokeWidth="1" />
      <path d={hex(36.5)} fill="none" stroke="rgba(255,255,255,.3)" strokeWidth="1" />
      {props.animated && (
        <path className="gr-comet" d={hex(42)} pathLength={100} fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="10 90" opacity=".85" style={{ filter: "drop-shadow(0 0 3px #fff)" }} />
      )}
      <path className="gr-glint" d="M22 30 Q38 14 56 12" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".6" fill="none" />
    </svg>
  );
}
