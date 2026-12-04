// Round provider icons for the Connections page. Original simple shapes and
// colored monograms (no vendor artwork): each is a colored disc with a white mark.

import type { ReactNode } from "react";

interface Mark {
  bg: string;
  fg?: string;
  draw: ReactNode;
}

const W = "#ffffff";

/** Text monogram centered in the 32x32 box. */
function mono(text: string, size = 12): ReactNode {
  return (
    <text x="16" y="16.5" textAnchor="middle" dominantBaseline="central" fontSize={size} fontWeight={700} fontFamily="Segoe UI, system-ui, sans-serif" fill="currentColor">
      {text}
    </text>
  );
}

// 5.2 Installs marks: simple original shapes.
const dotGrid = (
  <g fill="currentColor">
    {[9, 16, 23].flatMap((x) => [9, 16, 23].map((y) => <circle key={x + "-" + y} cx={x} cy={y} r={2.3} opacity={y === 9 ? 0.45 : 1} />))}
  </g>
);
const branch = (
  <g stroke="currentColor" strokeWidth={2.4} fill="none" strokeLinecap="round">
    <line x1="11" y1="8" x2="11" y2="24" />
    <path d="M21 11 C21 17 11 15 11 20" />
    <circle cx="11" cy="8" r="2.2" fill="currentColor" />
    <circle cx="11" cy="24" r="2.2" fill="currentColor" />
    <circle cx="21" cy="10" r="2.2" fill="currentColor" />
  </g>
);
const boxes = (
  <g fill="currentColor">
    {[[7, 16], [12.5, 16], [18, 16], [12.5, 10.5], [18, 10.5]].map(([x, y]) => <rect key={x + "-" + y} x={x} y={y} width={4.6} height={4.6} rx={0.8} />)}
    <path d="M6 22 H26 C25 25 21 27 16 27 C10 27 7 25 6 22 Z" opacity={0.9} />
  </g>
);
const globe = (
  <g stroke="currentColor" strokeWidth={2} fill="none">
    <circle cx="16" cy="16" r="9" />
    <ellipse cx="16" cy="16" rx="4" ry="9" />
    <line x1="7" y1="16" x2="25" y2="16" />
  </g>
);
const phone = (
  <g stroke="currentColor" strokeWidth={2.2} fill="none" strokeLinejoin="round">
    <rect x="10.5" y="6" width="11" height="20" rx="2.6" />
    <line x1="14.5" y1="22.5" x2="17.5" y2="22.5" strokeLinecap="round" />
  </g>
);

// Eight rounded rays: a starburst.
const starburst = (
  <g stroke="currentColor" strokeWidth={2.4} strokeLinecap="round">
    {[0, 45, 90, 135].map((a) => (
      <line key={a} x1="16" y1="8" x2="16" y2="24" transform={`rotate(${a} 16 16)`} />
    ))}
  </g>
);

// Three interlocking rounded loops: a knot.
const knot = (
  <g fill="none" stroke="currentColor" strokeWidth={1.9}>
    {[0, 60, 120].map((a) => (
      <rect key={a} x="11.5" y="7.5" width="9" height="17" rx="4.5" transform={`rotate(${a} 16 16)`} />
    ))}
  </g>
);

// Four-point star with concave sides.
const fourStar = <path d="M16 6 C17 13 19 15 26 16 C19 17 17 19 16 26 C15 19 13 17 6 16 C13 15 15 13 16 6 Z" fill="currentColor" />;

// Rounded head with two tall ears and eyes.
const llama = (
  <g fill="currentColor">
    <rect x="10.5" y="6" width="3.6" height="9" rx="1.8" />
    <rect x="17.9" y="6" width="3.6" height="9" rx="1.8" />
    <rect x="9" y="12" width="14" height="14" rx="7" />
    <circle cx="13.2" cy="18" r="1.3" fill="var(--pi-bg)" />
    <circle cx="18.8" cy="18" r="1.3" fill="var(--pi-bg)" />
  </g>
);

// Blocky "M" built from squares.
const pixelM = (
  <g fill="currentColor">
    {[
      [8, 9], [21, 9],
      [8, 13], [12, 13], [17, 13], [21, 13],
      [8, 17], [14.5, 17], [21, 17],
      [8, 21], [21, 21],
    ].map(([x, y]) => (
      <rect key={`${x}-${y}`} x={x} y={y} width="3.4" height="3.4" rx="0.6" />
    ))}
  </g>
);

// Branching route: one input splitting to two outputs.
const route = (
  <g fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M7 16 H13 C16 16 16 10 20 10 H24" />
    <path d="M13 16 C16 16 16 22 20 22 H24" />
    <path d="M21.5 7.5 L24 10 L21.5 12.5 M21.5 19.5 L24 22 L21.5 24.5" />
  </g>
);

// Small whale-like wave mark.
const wave = (
  <g fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
    <path d="M7 18 C10 12 15 11 19 14 C21 15.5 23 15 25 12" />
    <path d="M9 22 C13 24 19 24 23 20" />
    <circle cx="13" cy="15.5" r="0.6" fill="currentColor" />
  </g>
);

// Lab flask for the test provider.
const flask = (
  <g fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinejoin="round" strokeLinecap="round">
    <path d="M13 7 H19 M14 7 V13 L8.5 23 C8 24 8.7 25 9.8 25 H22.2 C23.3 25 24 24 23.5 23 L18 13 V7" />
    <path d="M11 19.5 H21" />
  </g>
);

// Stacked server units.
const server = (
  <g fill="none" stroke="currentColor" strokeWidth={1.9}>
    <rect x="8" y="8" width="16" height="6.5" rx="1.8" />
    <rect x="8" y="17.5" width="16" height="6.5" rx="1.8" />
    <circle cx="12" cy="11.25" r="0.9" fill="currentColor" />
    <circle cx="12" cy="20.75" r="0.9" fill="currentColor" />
  </g>
);

// Two circular arrows.
const syncArrows = (
  <g fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M23 13 A7.5 7.5 0 0 0 9.6 11.4" />
    <path d="M9 19 A7.5 7.5 0 0 0 22.4 20.6" />
    <path d="M23.5 8.5 V13 H19 M8.5 23.5 V19 H13" />
  </g>
);

const MARKS: Record<string, Mark> = {
  anthropic: { bg: "#d97757", draw: starburst },
  "claude-cli": { bg: "#d97757", draw: starburst },
  openai: { bg: "#1f1f24", draw: knot },
  "codex-cli": { bg: "#1f1f24", draw: knot },
  gemini: { bg: "#4a72e8", draw: fourStar },
  omniroute: { bg: "#087f8c", draw: route },
  ollama: { bg: "#3b3b40", draw: llama },
  lmstudio: { bg: "#5b4bdb", draw: mono("LM", 11) },
  openrouter: { bg: "#6467f2", draw: route },
  mistral: { bg: "#f2621f", draw: pixelM },
  deepseek: { bg: "#4d6bfe", draw: wave },
  "gemini-cli": { bg: "#4a72e8", draw: fourStar },
  groq: { bg: "#f55036", draw: mono("gq", 12) },
  xai: { bg: "#111114", draw: mono("x", 16) },
  llamacpp: { bg: "#3b3b40", draw: mono("cpp", 10) },
  jan: { bg: "#2b2f3a", draw: mono("J", 15) },
  gpt4all: { bg: "#2f5d50", draw: mono("4A", 11) },
  "local-openai": { bg: "#3b3b40", draw: server },
  slack: { bg: "#4a154b", draw: mono("#", 16) },
  mock: { bg: "var(--bg-elev-2)", fg: "var(--text-muted)", draw: flask },
  "sync-server": { bg: "var(--accent)", fg: "var(--accent-contrast)", draw: server },
  // 5.2 Installs page
  tailscale: { bg: "#242424", draw: dotGrid },
  git: { bg: "#e4572e", draw: branch },
  node: { bg: "#3c873a", draw: mono("JS", 11) },
  docker: { bg: "#1d63ed", draw: boxes },
  webview2: { bg: "#0f6cbd", draw: globe },
  "omnex-mobile": { bg: "#8b3dff", draw: phone },
  "session-sync": { bg: "var(--accent-deep)", fg: "var(--accent-soft)", draw: syncArrows },
};

function fallback(id: string, label?: string): Mark {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  const letters = (label ?? id).replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?";
  return { bg: `hsl(${h} 45% 42%)`, draw: mono(letters, 11) };
}

export function ProviderIcon({ id, label, size = 36 }: { id: string; label?: string; size?: number }) {
  const m = MARKS[id] ?? fallback(id, label);
  return (
    <span
      className="provider-icon"
      style={{ width: size, height: size, background: m.bg, color: m.fg ?? W, ["--pi-bg" as string]: m.bg }}
      aria-hidden
    >
      <svg viewBox="0 0 32 32" width={size * 0.72} height={size * 0.72}>
        {m.draw}
      </svg>
    </span>
  );
}
