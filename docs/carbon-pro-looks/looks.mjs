// Five Carbon Pro variations (owner picked Carbon Pro; wants everything more professional: boxes, icons,
// dashboards). Each = --lk-* variables + optional extra CSS + options (menu sections).
const base = {
  "--lk-bg-color": "#111111", "--lk-bg": "#111111",
  "--lk-surface": "#181818", "--lk-surface-2": "#212121", "--lk-line": "#262626", "--lk-input": "#141414",
  "--lk-text": "#ededed", "--lk-muted": "#8f8f8f", "--lk-accent": "#8b5cf6", "--lk-accent-soft": "#b49cfb",
  "--lk-r": "4px", "--lk-shadow": "none", "--lk-blur": "none", "--lk-font": "13px",
  "--lk-hero": "none", "--lk-meter": "#d4d4d8", "--lk-warn": "#e0a83c", "--lk-bad": "#ef4444",
  "--lk-bar-off": "#232323", "--lk-sel": "#2a2a2a", "--lk-sel-text": "#ffffff",
  "--lk-side": "#141414", "--lk-side-r": "4px", "--lk-icon": "#a1a1a1", "--lk-nav-active": "#1f1f1f", "--lk-hover": "#1b1b1b",
  "--lk-tile": "#1d1d1d", "--lk-avatar": "#2a2a2a", "--lk-popup": "#1a1a1a", "--lk-bubble": "#232323",
  "--lk-h3-case": "uppercase", "--lk-h3-ls": ".08em", "--lk-h3-size": "11.5px", "--lk-h3-color": "#a3a3a3",
};

export const LOOKS = [
  {
    id: "carbon", name: "Carbon Pro",
    pitch: "The look you picked, refined: line icons, flat 4px panels with a hairline header rule, uppercase micro-labels, grey charts, violet only on actions and the page you're on.",
    vars: { ...base }, css: "", sections: false,
  },
  {
    id: "carbon-grid", name: "Carbon Pro · Grid",
    pitch: "Dashboards as one continuous grid, like a pro analytics tool: tiles share hairline dividers instead of floating as separate boxes, and the stat strip becomes a single bar.",
    vars: { ...base, "--lk-meter": "#e4e4e7" },
    css: `
html:root[data-theme="aurora"] .dash-grid { gap: 1px !important; background: var(--lk-line); border: 1px solid var(--lk-line); border-radius: var(--lk-r); overflow: hidden; }
html:root[data-theme="aurora"] .dash-grid .dw { border: 0 !important; border-radius: 0 !important; background: var(--lk-surface) !important; min-height: 112px; }
html:root[data-theme="aurora"] :is(.st-strip, .cc-strip) { gap: 1px !important; background: var(--lk-line); border: 1px solid var(--lk-line); border-radius: var(--lk-r); overflow: hidden; }
html:root[data-theme="aurora"] :is(.st-strip, .cc-strip) > * { border: 0 !important; border-radius: 0 !important; }
html:root[data-theme="aurora"] .cc-grid { gap: 1px !important; }
html:root[data-theme="aurora"] .usage-two { gap: 1px !important; background: var(--lk-line); }
html:root[data-theme="aurora"] .usage-two > .card { border-radius: 0 !important; }`,
    sections: false,
  },
  {
    id: "carbon-sections", name: "Carbon Pro · Sections",
    pitch: "The menu organized like an enterprise app: small section headings (Workspace, Work, Usage, Setup), tighter rows and smaller icons, so the menu reads as a map of the product.",
    vars: { ...base },
    css: `
html:root[data-theme="aurora"] .sidebar .nav-item { padding-top: 6px !important; padding-bottom: 6px !important; min-height: 0 !important; }
html:root[data-theme="aurora"] .sidebar .nav-icon svg { width: 15px; height: 15px; }
html:root[data-theme="aurora"] .space-tiles { display: none !important; }`,
    sections: true,
  },
  {
    id: "carbon-blue", name: "Carbon Pro · Enterprise Blue",
    pitch: "The same charcoal structure with a corporate blue accent and blue data, the most 'business software' of the five.",
    vars: { ...base, "--lk-accent": "#2563eb", "--lk-accent-soft": "#93c5fd", "--lk-meter": "#60a5fa", "--lk-sel": "#172554", "--lk-sel-text": "#dbeafe", "--lk-bubble": "#172036" },
    css: "", sections: false,
  },
  {
    id: "carbon-soft", name: "Carbon Pro · Soft Graphite",
    pitch: "A slightly warmer, softer Carbon: graphite instead of pure charcoal, 6px corners, sentence-case labels and a muted violet. Easier on the eyes for long days.",
    vars: { ...base, "--lk-bg-color": "#18181b", "--lk-bg": "#18181b", "--lk-surface": "#1f1f23", "--lk-surface-2": "#27272a", "--lk-line": "#2e2e33", "--lk-input": "#1a1a1e",
      "--lk-r": "6px", "--lk-side": "#1b1b1f", "--lk-side-r": "6px", "--lk-accent": "#7c6cf2", "--lk-accent-soft": "#b3a8f8", "--lk-meter": "#a1a1aa",
      "--lk-h3-case": "none", "--lk-h3-ls": "0", "--lk-h3-size": "13px", "--lk-h3-color": "#d4d4d8", "--lk-font": "13.5px" },
    css: "", sections: false,
  },
];
