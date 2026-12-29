// Line icons for the Clean Slate Settings list and System Health (24 px grid, 1.7 stroke, like PillIcon).
const P: Record<string, string> = {
  sliders: "M4 6h16M4 12h16M4 18h16M9 4v4M15 10v4M7 16v4",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  power: "M12 3v8M6.3 6.3a8 8 0 1 0 11.4 0",
  hand: "M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4.5a1.5 1.5 0 0 1 3 0V12M14 11.5V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7 6 6 0 0 1-5-3l-2.5-4.5a1.5 1.5 0 0 1 2.6-1.5L8 15",
  user: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0",
  sync: "M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
  phone: "M8 3h8v18H8zM11 18h2",
  refresh: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5v.5",
  archive: "M3 4h18v4H3zM5 8v12h14V8M10 12h4",
  folder: "M3 6h6l2 2h10v11H3z",
  term: "M4 5h16v14H4zM8 10l3 2-3 2M13 15h4",
  flask: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1",
  temp: "M10 4a2 2 0 0 1 4 0v10a4 4 0 1 1-4 0z",
  cpu: "M7 7h10v10H7zM10 10h4v4h-4zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4",
  layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
  disk: "M3 13h18v6H3zM5 13l2-8h10l2 8M7 16h.01",
  server: "M4 4h16v7H4zM4 13h16v7H4zM8 7.5h.01M8 16.5h.01",
  dl: "M12 4v11M7 10l5 5 5-5M5 20h14",
};

export function SsIcon(props: { n: string; s?: number }) {
  const s = props.s ?? 16;
  return (
    <svg className="ss-ic" viewBox="0 0 24 24" width={s} height={s} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={P[props.n] ?? P.dl} />
    </svg>
  );
}
