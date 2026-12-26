// 5.11 Server page: shared pieces in the "Tabbed Console" look (docs/server-page-looks, design 1):
// status tags, cards, property rows, meters, switches, line charts, streamed output, reload on change.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { errorText } from "../../lib/api";
import "../../svToggle.css";
import { server, SERVER_CHANGED, type Point, type Progress } from "../../lib/server";
import { SIcon, Tile } from "./icons";

export type Tone = "ok" | "warn" | "bad" | "off" | "busy" | "accent";
const TONE_ICON: Record<Tone, string> = { ok: "okc", warn: "warnc", bad: "badc", off: "offc", busy: "busyc", accent: "infoc" };

/** A colored status icon (always next to a word, so color is never the only signal). */
export function SIco({ tone, s = 16 }: { tone: Tone; s?: number }) {
  return (
    <span className={`sv-sico c-${tone}`}>
      <SIcon n={TONE_ICON[tone]} s={s} w={1.9} />
    </span>
  );
}

/** Status tag: icon + short label on a tinted background. */
export function Tag({ tone, children, icon }: { tone: Tone; children: ReactNode; icon?: string }) {
  return (
    <span className={`sv-tag t-${tone}`}>
      <SIcon n={icon ?? TONE_ICON[tone]} s={12} w={2} />
      {children}
    </span>
  );
}

/** Kept for older call sites: a status line is a tag-less icon + text. */
export function StatusLine({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`sv-status c-${tone}`}>
      <SIco tone={tone} s={14} /> <span className="sv-status-t">{children}</span>
    </span>
  );
}

export function Card(props: { id?: string; title: string; icon?: string; badge?: ReactNode; right?: ReactNode; more?: { label: string; onClick: () => void }; className?: string; children: ReactNode }) {
  return (
    <section id={props.id} className={"card sv-card " + (props.className ?? "")}>
      <div className="sv-card-h">
        {props.icon && <SIcon n={props.icon} s={15} className="sv-card-ico" />}
        <h3>{props.title}</h3>
        {props.badge}
        <span className="grow" />
        {props.right}
        {props.more && (
          <button className="sv-more" onClick={props.more.onClick}>
            {props.more.label} <SIcon n="chevR" s={13} />
          </button>
        )}
      </div>
      {props.children}
    </section>
  );
}

/** A key / value row (cards like "This device" and "Backups"). */
export function Prop({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="sv-prop">
      <span>{k}</span>
      <b>{children}</b>
    </div>
  );
}

/** A list line: optional icon, label, right-hand value. */
export function Line({ icon, lead, label, right, tone, onClick }: { icon?: string; lead?: ReactNode; label: ReactNode; right?: ReactNode; tone?: Tone; onClick?: () => void }) {
  const inner = (
    <>
      {lead}
      {icon && <SIcon n={icon} s={15} className="sv-line-i" />}
      <span className="sv-line-l">{label}</span>
      {right != null && <span className={"sv-line-r" + (tone ? ` c-${tone}` : "")}>{right}</span>}
    </>
  );
  return onClick ? (
    <button className="sv-line sv-line-btn" onClick={onClick}>
      {inner}
    </button>
  ) : (
    <div className="sv-line">{inner}</div>
  );
}

export function Meter({ pct, tone = "accent", className }: { pct: number; tone?: "ok" | "warn" | "bad" | "accent" | "teal" | "muted"; className?: string }) {
  return (
    <span className={"sv-meter " + (className ?? "")} aria-hidden>
      <i className={`t-${tone}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </span>
  );
}

/** An on/off switch with its label (a real checkbox for keyboard and screen readers). */
export function Switch({ on, label, onChange, disabled }: { on: boolean; label: ReactNode; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={"sv-tog" + (disabled ? " off" : "")}>
      <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <i className={on ? "on" : ""} aria-hidden />
      <span>{label}</span>
    </label>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: ReactNode; count?: number | string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="sv-seg" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} role="tab" aria-selected={value === o.id} className={value === o.id ? "on" : ""} onClick={() => onChange(o.id)}>
          {o.label}
          {o.count != null && <em>{o.count}</em>}
        </button>
      ))}
    </div>
  );
}

export function IconBtn({ icon, title, onClick, disabled, tone }: { icon: string; title: string; onClick: () => void; disabled?: boolean; tone?: "bad" }) {
  return (
    <button className={"sv-ib" + (tone ? " c-" + tone : "")} title={title} aria-label={title} onClick={onClick} disabled={disabled}>
      <SIcon n={icon} s={14} />
    </button>
  );
}

export function Copy({ text, className }: { text: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className={"sv-copy mono " + (className ?? "")}
      title="Copy"
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 1200);
        })
      }
    >
      {text} <SIcon n={done ? "okc" : "copy"} s={12} />
    </button>
  );
}

export { Tile };

/** Calls `load` now, every `every` ms, and whenever the backend says server state changed. */
export function useServerLoad(load: () => void, every = 0) {
  const ref = useRef(load);
  ref.current = load;
  useEffect(() => {
    ref.current();
    const un = listen(SERVER_CHANGED, () => ref.current());
    const t = every ? window.setInterval(() => ref.current(), every) : 0;
    return () => {
      void un.then((f) => f());
      if (t) window.clearInterval(t);
    };
  }, [every]);
}

/** Runs an action with a busy flag and an error / done message. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone: "ok" | "bad" } | null>(null);
  const run = async (key: string, f: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    setMsg(null);
    try {
      await f();
      if (ok) setMsg({ text: ok, tone: "ok" });
    } catch (e) {
      setMsg({ text: errorText(e), tone: "bad" });
    } finally {
      setBusy(null);
    }
  };
  const note = msg ? (
    <p className={"small sv-msg " + (msg.tone === "bad" ? "error-text" : "ok-text")} role="status" onClick={() => setMsg(null)}>
      {msg.text}
    </p>
  ) : null;
  return { busy, run, note, setMsg };
}

/** Output of a long command (pull, compose, backup), newest at the bottom. */
export function StreamLog({ lines, title, onClose }: { lines: string[]; title: string; onClose?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines]);
  if (!lines.length) return null;
  return (
    <div className="sv-stream">
      <div className="row">
        <SIcon n="logs" s={14} className="sv-card-ico" />
        <b className="grow small">{title}</b>
        {onClose && <IconBtn icon="badc" title="Close output" onClick={onClose} />}
      </div>
      <div ref={box} className="sv-logs">
        {lines.slice(-400).map((l, i) => (
          <div key={i}>
            <span className="lm">{l}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Install progress: a bar plus the current step. */
export function ProgressBar({ p }: { p: Progress | null }) {
  if (!p) return null;
  const label: Record<string, string> = { start: "Starting", download: "Downloading", verify: "Checking the download", install: "Installing (allow the admin prompt)", done: "Done", info: "Working" };
  return (
    <div className="sv-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.pct ?? undefined} aria-label={label[p.stage] ?? "Working"}>
      <div className="row small">
        <b className="grow">{label[p.stage] ?? "Working"}</b>
        {p.pct != null && <span>{Math.round(p.pct)}%</span>}
      </div>
      <span className={"sv-meter" + (p.pct == null ? " indeterminate" : "")}>
        <i className="t-accent" style={{ width: `${p.pct ?? 35}%` }} />
      </span>
      <p className="muted small mono sv-progress-line">{p.line}</p>
    </div>
  );
}

// ---------- line chart (single series: no legend; the card title names it) ----------

const tfmt = (ts: number, range: number) =>
  range <= 4 * 3_600_000
    ? new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : range <= 26 * 3_600_000
      ? new Date(ts).toLocaleTimeString([], { hour: "numeric" })
      : new Date(ts).toLocaleDateString([], { month: "short", day: "numeric" });

/** Area line chart with a crosshair and tooltip. `fmt` formats values; gaps (no samples) break the line. */
export function LineChart(props: { points: Point[]; rangeMs: number; stepMs: number; max?: number; fmt: (v: number) => string; height?: number; label: string; tone?: "accent" | "teal" }) {
  // Drawn at the real pixel width, so axis text keeps its size (no stretched SVG).
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(600);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver((es) => setW(Math.max(160, Math.round(es[0].contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = props.height ?? 136;
  const padL = 40;
  const padB = 18;
  const padT = 6;
  const [hover, setHover] = useState<number | null>(null);
  const start = Date.now() - props.rangeMs;
  const n = Math.max(2, Math.round(props.rangeMs / props.stepMs));
  const buckets: (number | null)[] = Array.from({ length: n }, () => null);
  for (const p of props.points) {
    const i = Math.floor((p.ts - start) / props.stepMs);
    if (i >= 0 && i < n) buckets[i] = p.value;
  }
  const vals = buckets.filter((v): v is number => v != null);
  const top = props.max ?? niceMax(Math.max(1, ...vals));
  const x = (i: number) => padL + (i / (n - 1)) * (W - padL - 4);
  const y = (v: number) => padT + (1 - Math.min(v, top) / top) * (H - padT - padB);
  const segs: string[] = [];
  const areas: string[] = [];
  let cur: [number, number][] = [];
  const flush = () => {
    if (cur.length) {
      segs.push(cur.map(([a, b], k) => `${k ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`).join(""));
      areas.push(`M${cur[0][0].toFixed(1)},${y(0)}` + cur.map(([a, b]) => `L${a.toFixed(1)},${b.toFixed(1)}`).join("") + `L${cur[cur.length - 1][0].toFixed(1)},${y(0)}Z`);
    }
    cur = [];
  };
  buckets.forEach((v, i) => (v == null ? flush() : cur.push([x(i), y(v)])));
  flush();
  const lastI = buckets.map((v, i) => (v == null ? -1 : i)).reduce((a, b) => Math.max(a, b), -1);
  const ticks = [0, top / 2, top];
  // Fewer time labels on narrow charts so they never overlap.
  const xl = (W < 320 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]).map((f) => Math.round(f * (n - 1)));
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - padL) / (W - padL - 4)) * (n - 1));
    setHover(i >= 0 && i < n ? i : null);
  };
  const hv = hover != null ? buckets[hover] : null;
  return (
    <div ref={box} className={"sv-chart t-" + (props.tone ?? "accent")}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={props.label} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {ticks.map((t, k) => (
          <g key={k}>
            <line x1={padL} x2={W} y1={y(t)} y2={y(t)} className="grid" />
            <text x={padL - 6} y={y(t) + 3} className="ax" textAnchor="end">
              {props.fmt(t)}
            </text>
          </g>
        ))}
        {areas.map((d, k) => (
          <path key={"a" + k} d={d} className="area" />
        ))}
        {segs.map((d, k) => (
          <path key={"l" + k} d={d} className="ln" />
        ))}
        {lastI >= 0 && <circle cx={x(lastI)} cy={y(buckets[lastI]!)} r={3.5} className="dot" />}
        {xl.map((i, k) => (
          <text key={"x" + k} x={x(i)} y={H - 4} className="ax" textAnchor={k === 0 ? "start" : k === xl.length - 1 ? "end" : "middle"}>
            {k === xl.length - 1 ? "Now" : tfmt(start + i * props.stepMs, props.rangeMs)}
          </text>
        ))}
        {hover != null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={H - padB} className="cross" />
            {hv != null && <circle cx={x(hover)} cy={y(hv)} r={4} className="dot" />}
          </g>
        )}
      </svg>
      {hover != null && (
        <div className="sv-tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <b>{hv != null ? props.fmt(hv) : "No sample"}</b>
          <span>{new Date(start + hover * props.stepMs).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
        </div>
      )}
      {!vals.length && <span className="sv-chart-empty muted small">No history yet. Omnex records a sample every minute.</span>}
    </div>
  );
}

function niceMax(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** A metric from the server history (ai "server"), reloaded every minute. */
export function useSeries(metric: string, account: string, range: Range, agg = "avg") {
  const [pts, setPts] = useState<Point[]>([]);
  useEffect(() => {
    const [ms, step] = RANGES[range];
    const load = () => void server.series(metric, account, ms, step, agg).then(setPts).catch(() => setPts([]));
    load();
    const t = window.setInterval(load, 60_000);
    return () => window.clearInterval(t);
  }, [metric, account, range, agg]);
  return pts;
}

export const RANGES = { "24h": [86_400_000, 15 * 60_000], "7d": [7 * 86_400_000, 2 * 3_600_000], "30d": [30 * 86_400_000, 8 * 3_600_000] } as const;
export type Range = keyof typeof RANGES;
