// 5.7 redesign: shared building blocks for the store look used on every page
// (same design as the Hugging Face store): a hero banner with stat tiles, stat strips,
// rows of cards and small dashboard widgets.
import type { ReactNode } from "react";

export type Tone = "ok" | "warn" | "bad" | "muted" | "accent" | "teal";

export function StoreTile(props: { label: string; size?: number; tone?: string }) {
  const hue = props.tone ? 0 : [...props.label].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 5);
  const s = props.size ?? 34;
  return (
    <div className="st-tile" aria-hidden style={{ width: s, height: s, fontSize: Math.round(s * (props.label.length > 1 ? 0.36 : 0.46)), background: props.tone ?? `linear-gradient(135deg, hsl(${hue} 62% 62%), hsl(${(hue + 120) % 360} 52% 44%))` }}>
      {props.label}
    </div>
  );
}

export function PageHero(props: {
  chip?: ReactNode;
  icon?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  text?: ReactNode;
  actions?: ReactNode;
  stats?: [ReactNode, ReactNode][];
  tone?: "purple" | "green" | "blue" | "orange" | "red" | "plain";
  children?: ReactNode;
}) {
  return (
    <section className={`st-hero st-hero-${props.tone ?? "purple"}`}>
      <div className="st-hero-main">
        {props.chip && <span className="chip static st-hero-chip">{props.chip}</span>}
        <div className="row st-hero-head">
          {props.icon}
          <div className="st-hero-titles">
            <h2 className="st-hero-title">{props.title}</h2>
            {props.sub && <span className="muted small">{props.sub}</span>}
          </div>
        </div>
        {props.text && <div className="muted st-hero-text">{props.text}</div>}
        {props.children}
        {props.actions && <div className="row st-hero-actions">{props.actions}</div>}
      </div>
      {props.stats && props.stats.length > 0 && (
        <div className="st-stats">
          {props.stats.map(([a, b], i) => (
            <div className="st-stat" key={i}>
              <strong>{a}</strong>
              <span className="muted small">{b}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function StatStrip(props: { items: { value: ReactNode; label: ReactNode; note?: ReactNode; tone?: Tone; onClick?: () => void }[] }) {
  return (
    <div className="st-strip">
      {props.items.map((it, i) => {
        const body = (
          <>
            <strong>{it.value}</strong>
            <span className="muted small">{it.label}</span>
            {it.note && <span className={`st-note tone-${it.tone ?? "muted"}`}>{it.note}</span>}
          </>
        );
        return it.onClick ? <button key={i} className="st-strip-item" onClick={it.onClick}>{body}</button> : <div key={i} className="st-strip-item">{body}</div>;
      })}
    </div>
  );
}

export function StoreRow(props: { title: ReactNode; hint?: ReactNode; more?: { label: string; onClick: () => void }; cols?: number; children: ReactNode }) {
  return (
    <section className="st-row">
      <div className="row st-row-head">
        <h3>{props.title}</h3>
        {props.hint && <span className="muted small grow">{props.hint}</span>}
        {!props.hint && <span className="grow" />}
        {props.more && <button className="link-btn" onClick={props.more.onClick}>{props.more.label}</button>}
      </div>
      <div className="st-grid" style={props.cols ? { gridTemplateColumns: `repeat(${props.cols}, minmax(0, 1fr))` } : undefined}>{props.children}</div>
    </section>
  );
}

export function StoreCard(props: {
  icon?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  status?: ReactNode;
  tone?: Tone;
  meter?: number | null;
  action?: ReactNode;
  onOpen?: () => void;
  children?: ReactNode;
  dashed?: boolean;
}) {
  const head = (
    <>
      {props.icon}
      <span className="st-card-text">
        <strong>{props.title}</strong>
        {props.sub && <span className="muted small">{props.sub}</span>}
      </span>
    </>
  );
  return (
    <article className={"st-card" + (props.dashed ? " dashed" : "")}>
      {props.onOpen ? <button className="st-card-main" onClick={props.onOpen}>{head}</button> : <div className="st-card-main">{head}</div>}
      {props.children}
      {props.meter != null && (
        <div className="st-meter" aria-hidden>
          <i className={`tone-${props.tone ?? "accent"}`} style={{ width: `${Math.max(2, Math.min(100, props.meter))}%` }} />
        </div>
      )}
      {(props.status || props.action) && (
        <div className="row st-card-foot">
          <span className={`st-status tone-${props.tone ?? "muted"} grow`}>{props.status}</span>
          {props.action}
        </div>
      )}
    </article>
  );
}

export function Widget(props: { title: ReactNode; more?: { label: string; onClick: () => void }; children: ReactNode; className?: string }) {
  return (
    <section className={"st-widget" + (props.className ? ` ${props.className}` : "")}>
      <div className="row st-widget-head">
        <h3 className="grow">{props.title}</h3>
        {props.more && <button className="link-btn" onClick={props.more.onClick}>{props.more.label}</button>}
      </div>
      {props.children}
    </section>
  );
}

export function WidgetLine(props: { left: ReactNode; right?: ReactNode; tone?: Tone; onClick?: () => void }) {
  const inner = (
    <>
      <span className="grow ell">{props.left}</span>
      {props.right !== undefined && <span className={`st-status tone-${props.tone ?? "muted"}`}>{props.right}</span>}
    </>
  );
  return props.onClick ? <button className="st-line" onClick={props.onClick}>{inner}</button> : <div className="st-line">{inner}</div>;
}

/** Bar chart for small series (values are scaled to the tallest). */
export function MiniBars(props: { values: number[]; labels?: string[]; height?: number }) {
  const max = Math.max(1, ...props.values);
  return (
    <div className="st-bars-wrap">
      <div className="st-bars" style={{ height: props.height ?? 56 }}>
        {props.values.map((v, i) => (
          <i key={i} className={i === props.values.length - 1 ? "on" : ""} style={{ height: `${Math.max(4, (v / max) * 100)}%` }} title={props.labels?.[i] ? `${props.labels[i]}: ${v.toLocaleString()}` : String(v)} />
        ))}
      </div>
      {props.labels && <div className="st-bars-labels">{props.labels.map((l, i) => <span key={i}>{l}</span>)}</div>}
    </div>
  );
}
