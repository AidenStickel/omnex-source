// Installs (Launcher look, Concept 2): the pieces the page is built from. Category tiles, the My setup
// dock, bundle rows, item cards, the running-services bar and table, the downloads pill/bar/queue,
// the bundle list, confirms and toasts. State lives in InstallsPage; these only draw it.
import { useEffect, useRef, type ReactNode } from "react";
import { ProviderIcon } from "../ProviderIcon";
import {
  badgesOf, fmtBytes, overallPct, plural, progressText, queueSummary, runningSummary, stateOf, textBar, type BundlePlan,
  type Item, type ItemState, type Job, type Service, type Status, type Toast,
} from "../../lib/installsLauncher";

export const STATE_TEXT: Record<ItemState, string> = {
  running: "Running",
  stopped: "Stopped",
  update: "Update available",
  installed: "Installed",
  not: "Not installed",
  unknown: "Can't be detected",
  checking: "Checking…",
};

/** A status line: dot or glyph, then the words. */
export function StateTag(props: { state: ItemState; extra?: string; job?: Job }) {
  const { state, job } = props;
  if (job && job.state !== "done" && job.state !== "cancelled" && job.state !== "failed") {
    const word = job.state === "queued" ? "Waiting" : job.state === "paused" ? "Paused" : job.state === "verifying" ? "Checking SHA-256" : `Installing ${Math.round(job.pct)}%`;
    return <span className="ins-st tone-acc">⬇ {word}</span>;
  }
  const tone = state === "running" || state === "installed" ? "ok" : state === "update" ? "acc" : state === "stopped" ? "warn" : "muted";
  const glyph = state === "running" ? "●" : state === "installed" ? "✓" : state === "update" ? "⬆" : state === "stopped" ? "❚" : "";
  return (
    <span className={`ins-st tone-${tone}`}>
      {glyph && <span aria-hidden>{glyph} </span>}
      {STATE_TEXT[state]}
      {props.extra && <span className="muted"> · {props.extra}</span>}
    </span>
  );
}

/** The segmented text bar with its percent. */
export function TextBar(props: { pct: number; width?: number }) {
  const bar = textBar(props.pct, props.width ?? 20);
  const cut = bar.lastIndexOf(" ");
  return (
    <span className="ins-tbar mono" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(props.pct)}>
      <span className="ins-tbar-blocks" aria-hidden>{bar.slice(0, cut)}</span>
      <b>{bar.slice(cut + 1)}</b>
    </span>
  );
}

// ---------- home ----------

export function Tile(props: { icon: string; title: string; sub: string; active?: boolean; badge?: string; onOpen: () => void }) {
  return (
    <button className={`ins-tile ${props.active ? "on" : ""}`} onClick={props.onOpen} aria-label={`${props.title}: ${props.sub}`}>
      <span className="ins-tile-ico" aria-hidden>{props.icon}</span>
      <strong>{props.title}</strong>
      <span className="muted small">{props.sub}</span>
      {props.badge && <span className="ins-tile-badge">{props.badge}</span>}
    </button>
  );
}

/** Dock names stay short (Concept 2): "Voice lab", "Docker". */
export function shortName(name: string): string {
  return name.replace(/ on this PC$/, "").replace(/^Docker Desktop$/, "Docker").replace(/^Natural voice: /, "").replace(/ \(.*\)$/, "");
}

function DockState(props: { state: ItemState; port?: number; update: string | null }) {
  const { state } = props;
  if (state === "update") return <span className="ins-st tone-acc">⬆ Update{props.update ? ` ${props.update}` : ""}</span>;
  if (state === "running") return <span className="ins-st tone-ok">● Running{props.port ? ` · ${props.port}` : ""}</span>;
  return <StateTag state={state} />;
}

export function SetupDock(props: { items: Item[]; status: Record<string, Status>; services: Service[]; onOpen: (i: Item) => void }) {
  if (!props.items.length) return <p className="muted small ins-center">Nothing installed yet. Pick a category or a bundle to start.</p>;
  return (
    <div className="ins-dock">
      {props.items.map((i) => {
        const st = stateOf(i, props.status[i.id]);
        const port = props.services.find((s) => s.item === i.id && s.running)?.port;
        return (
          <button key={i.id} className="ins-dock-item" onClick={() => props.onOpen(i)} title={i.tagline}>
            <ProviderIcon id={i.icon} label={i.name} size={44} />
            <strong>{shortName(i.name)}</strong>
            <DockState state={st} port={port} update={props.status[i.id]?.update ?? null} />
          </button>
        );
      })}
    </div>
  );
}

export function BundleRow(props: { icon: string; name: string; sub: string; ids: Item[]; count: number; size: number; primary: boolean; done: boolean; onList: () => void; onInstall: () => void }) {
  return (
    <div className="ins-bundle">
      <span className="ins-ti" aria-hidden>{props.icon}</span>
      <div className="grow">
        <strong>{props.name}</strong>
        <div className="muted small">{props.sub}</div>
      </div>
      <span className="ins-stack" aria-hidden>{props.ids.slice(0, 5).map((i) => <ProviderIcon key={i.id} id={i.icon} label={i.name} size={22} />)}</span>
      <span className="muted small ins-bundle-size">{plural(props.count, "item")} · {fmtBytes(props.size)}</span>
      <button className="btn btn-sm" onClick={props.onList}>See list</button>
      <button className={`btn btn-sm ${props.primary ? "btn-primary" : ""}`} onClick={props.onInstall} disabled={props.done} title={props.done ? "Everything in it is installed" : undefined}>
        {props.done ? "✓ All installed" : "⬇ Install all"}
      </button>
    </div>
  );
}

// ---------- item card ----------

export function ItemCard(props: {
  item: Item;
  status?: Status;
  job?: Job;
  queuePos?: { n: number; of: number };
  services: Service[];
  memory: Record<number, number>;
  models: Item[];
  expanded: boolean;
  onToggle: () => void;
  onOpenItem: (id: string) => void;
  onService: (s: Service, start: boolean) => void;
  serviceBusy: string | null;
  actions: ReactNode;
  more: ReactNode;
}) {
  const { item: i, status: s, job } = props;
  const st = stateOf(i, s);
  const running = props.services.filter((x) => x.running);
  const ports = running.map((x) => x.port);
  const active = job && ["queued", "running", "verifying", "paused"].includes(job.state);
  const showExtra = props.expanded && (props.services.length > 0 || props.models.length > 0);
  return (
    <div className={`ins-icard ${active ? "ing" : ""} ${props.expanded ? "open" : ""}`}>
      <span className="ins-icard-ico">
        <ProviderIcon id={i.icon} label={i.name} size={38} />
        {st === "running" && <i className="ins-live" aria-hidden />}
      </span>
      <div className="ins-icard-main">
        <div className="row ins-icard-title">
          <button className="ins-name" onClick={() => props.onOpenItem(i.id)} title="Details">{i.name}</button>
          {badgesOf(i).map((b) => <span key={b.text} className={`ins-badge tone-${b.tone}`}>{b.text}</span>)}
          {i.kind === "model" && <span className="ins-badge tone-muted">Model</span>}
          <StateTag state={st} job={job} extra={st === "running" && ports.length ? `port ${ports.join(" · ")}` : undefined} />
        </div>
        <div className="muted ins-purp">{i.tagline}</div>
        {active && job && (
          <div className="ins-prog" aria-live="polite">
            <TextBar pct={job.pct} width={24} />
            <span className="muted small">{progressText(job)}</span>
          </div>
        )}
        {job?.state === "failed" && <div className="ins-st tone-bad small">✕ {job.error}</div>}
        {showExtra && (
          <div className="ins-extra">
            {props.services.length > 0 && (
              <div className="ins-svc-box">
                {props.services.map((x) => (
                  <div className="row ins-svc-line" key={x.key}>
                    <i className={`ins-dot ${x.running ? "on" : ""}`} aria-hidden />
                    <span className="grow small">{x.name}</span>
                    <span className="muted small">Port <b className="mono">{x.port}</b></span>
                    {x.running && props.memory[x.port] !== undefined && <span className="muted small">Memory <b>{fmtBytes(props.memory[x.port])}</b></span>}
                    {x.running ? (
                      <button className="btn btn-sm" disabled={!x.canStop || props.serviceBusy === x.key} title={x.canStop ? undefined : "Omnex only stops servers it started. Close it where you started it."} onClick={() => props.onService(x, false)}>■ Stop</button>
                    ) : (
                      <button className="btn btn-sm" disabled={!x.canStart || props.serviceBusy === x.key} title={x.canStart ? undefined : "Omnex can't start this one: start it in its own app or script."} onClick={() => props.onService(x, true)}>▶ Start</button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {props.models.length > 0 && (
              <div className="ins-models-box">
                <div className="ins-label">Models for this</div>
                {props.models.map((m) => (
                  <button className="ins-model" key={m.id} onClick={() => props.onOpenItem(m.id)}>
                    <span aria-hidden>◇</span>
                    <span className="mono grow">{m.name}</span>
                    <span className="muted small">{fmtBytes(m.sizeBytes)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="ins-icard-side">
        <span className="ins-meta muted small">
          {[i.sizeBytes ? fmtBytes(i.sizeBytes) : "", i.license, s?.version ? `v${s.version}${s.update ? ` → ${s.update}` : ""}` : ""].filter(Boolean).map((t, k) => (
            <span key={t}>{k > 0 && <span className="sep">|</span>}{t}</span>
          ))}
        </span>
        <div className="ins-acts">
          {props.actions}
          {props.queuePos && active && <span className="muted small">Queue {props.queuePos.n} of {props.queuePos.of}</span>}
          <button className="btn btn-sm btn-ghost ins-more" onClick={props.onToggle} aria-expanded={props.expanded} title={props.expanded ? "Fewer options" : "More options"}>⋯</button>
        </div>
        {props.expanded && <div className="ins-acts">{props.more}</div>}
      </div>
    </div>
  );
}

// ---------- running services ----------

export function RunningBar(props: { label: string; services: Service[]; memory: Record<number, number>; onStopAll?: () => void; stoppable: number; onOpenServices?: () => void }) {
  const sum = runningSummary(props.services.map((s) => ({ ...s, memoryBytes: props.memory[s.port] ?? null })));
  if (!props.services.length) return null;
  return (
    <div className={`ins-runbar ${sum.count ? "" : "idle"}`}>
      <i className={`ins-dot ${sum.count ? "on" : ""}`} aria-hidden />
      <strong>{sum.count ? `${plural(sum.count, props.label)} running` : `No ${props.label}s running`}</strong>
      {sum.ports.length > 0 && <span>ports {sum.ports.join(" · ")}</span>}
      {sum.memory !== null && <span>{fmtBytes(sum.memory)} memory</span>}
      <span className="grow" />
      {props.onStopAll && <button className="btn btn-sm" onClick={props.onStopAll} disabled={!props.stoppable} title={props.stoppable ? "Stops the servers Omnex started" : "Omnex only stops servers it started"}>Stop all</button>}
      {props.onOpenServices && <button className="btn btn-sm" onClick={props.onOpenServices}>⏻ Running services</button>}
    </div>
  );
}

export function ServicesTable(props: { services: Service[]; items: Item[]; memory: Record<number, number>; busy: string | null; onService: (s: Service, start: boolean) => void; onOpenItem: (id: string) => void }) {
  if (!props.services.length) return <p className="muted ins-empty">No local services found. The voice lab, whisper.cpp's server and LM Studio show here when they're on this computer.</p>;
  return (
    <table className="ins-svc-table">
      <thead><tr><th>Service</th><th>Part of</th><th>Port</th><th>Status</th><th>Memory</th><th /></tr></thead>
      <tbody>
        {props.services.map((s) => {
          const item = props.items.find((i) => i.id === s.item);
          return (
            <tr key={s.key}>
              <td><i className={`ins-dot ${s.running ? "on" : ""}`} aria-hidden /> {s.name}</td>
              <td>{item ? <button className="link-btn" onClick={() => props.onOpenItem(item.id)}>{item.name}</button> : s.item}</td>
              <td className="mono">{s.port}</td>
              <td>{s.running ? "Running" : "Stopped"}</td>
              <td>{s.running && props.memory[s.port] !== undefined ? fmtBytes(props.memory[s.port]) : "—"}</td>
              <td className="ins-right">
                {s.running ? (
                  <button className="btn btn-sm" disabled={!s.canStop || props.busy === s.key} title={s.canStop ? undefined : "Omnex only stops servers it started."} onClick={() => props.onService(s, false)}>■ Stop</button>
                ) : (
                  <button className="btn btn-sm" disabled={!s.canStart || props.busy === s.key} title={s.canStart ? undefined : "Start it in its own app or script."} onClick={() => props.onService(s, true)}>▶ Start</button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ---------- downloads ----------

export function JobButtons(props: { job: Job; onPause: (j: Job) => void; onResume: (j: Job) => void; onCancel: (j: Job) => void; ghost?: boolean }) {
  const { job } = props;
  const runningNow = job.state === "running" || job.state === "verifying";
  const blocked = runningNow && !job.stoppable;
  const why = "winget installs can't be paused or cancelled part-way. It finishes on its own.";
  return (
    <>
      {job.state === "paused" ? (
        <button className="btn btn-sm" onClick={() => props.onResume(job)}>▶ Resume</button>
      ) : (
        <button className="btn btn-sm" onClick={() => props.onPause(job)} disabled={blocked} title={blocked ? why : runningNow ? "Stops now and keeps the part downloaded" : "Holds it in the queue"}>❚ Pause</button>
      )}
      <button className="btn btn-sm btn-ghost" onClick={() => props.onCancel(job)} disabled={blocked} title={blocked ? why : runningNow ? "Stops it. The part already downloaded stays, so installing again picks up where it stopped." : "Takes it out of the queue"}>Cancel</button>
    </>
  );
}

/** The home page's floating pill (Concept 2). */
export function DownloadsPill(props: { jobs: Job[]; onOpen: () => void }) {
  const q = queueSummary(props.jobs);
  if (!q.current) return null;
  return (
    <div className="ins-pill" aria-live="polite">
      <span aria-hidden className="ins-acc">⬇</span>
      <span className="ins-pill-name">{q.current.name}</span>
      <TextBar pct={q.current.pct} width={14} />
      <span className="muted small">{q.current.state === "paused" ? "Paused" : progressText(q.current).split(" · ").pop()}{q.waiting ? ` · ${q.waiting} waiting` : ""}</span>
      <button className="btn btn-sm" onClick={props.onOpen}>Open queue</button>
    </div>
  );
}

/** The sheet's bottom bar (Concept 2, Voice opened). */
export function DownloadsBar(props: { jobs: Job[]; items: Item[]; onOpen: () => void; onPause: (j: Job) => void; onResume: (j: Job) => void; onCancel: (j: Job) => void }) {
  const q = queueSummary(props.jobs);
  if (!q.current) return null;
  const item = props.items.find((i) => i.id === q.current!.id);
  return (
    <div className="ins-dlbar" aria-live="polite">
      <span aria-hidden className="ins-acc">⬇</span>
      <strong>Downloads</strong>
      {item && <ProviderIcon id={item.icon} label={item.name} size={22} />}
      <span className="ins-dl-name">{q.current.name}</span>
      <TextBar pct={q.current.pct} width={16} />
      <span className="muted small">{progressText(q.current)}</span>
      <span className="grow" />
      {q.waiting > 0 && <span className="muted small">{q.waiting} waiting</span>}
      <JobButtons job={q.current} onPause={props.onPause} onResume={props.onResume} onCancel={props.onCancel} />
      <button className="btn btn-sm" onClick={props.onOpen}>Open queue</button>
    </div>
  );
}

export function QueuePanel(props: { jobs: Job[]; onClose: () => void; onPause: (j: Job) => void; onResume: (j: Job) => void; onCancel: (j: Job) => void; onClear: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const active = props.jobs.filter((j) => ["queued", "running", "verifying", "paused"].includes(j.state));
  return (
    <aside className="ins-queue" role="dialog" aria-modal="false" aria-labelledby="ins-queue-title">
      <div className="row">
        <h3 id="ins-queue-title" className="grow">Downloads</h3>
        <button className="btn btn-sm" onClick={props.onClear} disabled={active.length === props.jobs.length}>Clear finished</button>
        <button ref={ref} className="btn btn-sm" onClick={props.onClose} aria-label="Close downloads">✕</button>
      </div>
      {active.length > 1 && (
        <div className="ins-queue-all">
          <span className="small">All downloads</span>
          <TextBar pct={overallPct(active)} width={28} />
        </div>
      )}
      {!props.jobs.length && <p className="muted small">Nothing downloading. Install something and it waits here, one at a time.</p>}
      {props.jobs.map((j) => (
        <div className={`ins-qrow st-${j.state}`} key={j.id}>
          <div className="row">
            <strong className="grow">{j.name}</strong>
            {j.state === "done" && <span className="ins-st tone-ok small">{j.verified ? "Verified ✓ SHA-256" : "✓ Installed"}</span>}
            {j.state === "failed" && <span className="ins-st tone-bad small">✕ Failed</span>}
            {j.state === "cancelled" && <span className="muted small">Cancelled</span>}
            {["queued", "running", "verifying", "paused"].includes(j.state) && <JobButtons job={j} onPause={props.onPause} onResume={props.onResume} onCancel={props.onCancel} />}
          </div>
          {["queued", "running", "verifying", "paused"].includes(j.state) && (
            <div className="ins-prog">
              <TextBar pct={j.pct} width={24} />
              <span className="muted small">{progressText(j)}</span>
            </div>
          )}
          {j.state === "failed" && <p className="small ins-st tone-bad">{j.error}</p>}
          <p className="muted small mono wrap">{j.base}</p>
        </div>
      ))}
    </aside>
  );
}

// ---------- bundle list ----------

export function BundleDialog(props: {
  name: string;
  about: string;
  plan: BundlePlan | null;
  base: string;
  onBase: (v: string) => void;
  onBrowse: () => void;
  onToggle: (id: string) => void;
  onInstall: () => void;
  onClose: () => void;
  /** Jobs this bundle started: one progress bar for all of them. */
  jobs: Job[];
  error: string | null;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const p = props.plan;
  const started = props.jobs.length > 0;
  const allDone = started && props.jobs.every((j) => !["queued", "running", "verifying", "paused"].includes(j.state));
  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <div className="modal ins-bundle-dlg" role="dialog" aria-modal="true" aria-labelledby="ins-bundle-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="ins-bundle-title">{props.name}</h2>
        <p className="muted small">{props.about}</p>
        {!p && <p className="muted">Checking what's on this computer…</p>}
        {p && (
          <div className="ins-blist">
            {p.rows.map((r) => (
              <label key={r.item.id} className={`ins-brow ${r.installed ? "have" : ""}`}>
                <input type="checkbox" checked={r.ticked && r.oneClick} disabled={r.installed || !r.oneClick || started} onChange={() => props.onToggle(r.item.id)} />
                <ProviderIcon id={r.item.icon} label={r.item.name} size={22} />
                <span className="grow">{r.item.name}</span>
                <span className="muted small">{r.installed ? "✓ Installed" : !r.oneClick ? (r.item.howTo ? "How-to page" : "Maker's page") : fmtBytes(r.item.sizeBytes)}</span>
              </label>
            ))}
          </div>
        )}
        <label className="ins-label" htmlFor="ins-bundle-folder">Folder</label>
        <div className="row">
          <input id="ins-bundle-folder" className="input grow mono" value={props.base} onChange={(e) => props.onBase(e.target.value)} disabled={started} spellCheck={false} />
          <button className="btn" onClick={props.onBrowse} disabled={started}>Change…</button>
        </div>
        <p className="muted small">Each item goes in its own folder inside this one. Items marked How-to page or Maker's page aren't one click: open them from their card.</p>
        {started && (
          <div className="ins-prog">
            <TextBar pct={overallPct(props.jobs)} width={30} />
            <span className="muted small">{allDone ? "Finished" : `${props.jobs.filter((j) => j.state === "done").length} of ${props.jobs.length} done`}</span>
          </div>
        )}
        {props.error && <div className="alert alert-error" role="alert">{props.error}</div>}
        <div className="modal-actions">
          <span className="muted small grow">{p ? `${p.toInstall.length} to install · ${fmtBytes(p.totalBytes)}${p.unknownSize ? ` + ${p.unknownSize} of unknown size` : ""}` : ""}</span>
          <button ref={ref} className="btn" onClick={props.onClose}>{started ? "Close" : "Cancel"}</button>
          {!started && <button className="btn btn-primary" onClick={props.onInstall} disabled={!p?.toInstall.length || !props.base.trim()}>⬇ Install all</button>}
        </div>
      </div>
    </div>
  );
}

// ---------- confirm and toasts ----------

export function Confirm(props: { title: string; body: string; yes: string; danger?: boolean; busy?: boolean; onYes: () => void; onNo: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="modal-backdrop" onClick={() => !props.busy && props.onNo()}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="ins-confirm-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="ins-confirm-title">{props.title}</h2>
        <p className="muted">{props.body}</p>
        <div className="modal-actions">
          <button ref={ref} className="btn" onClick={props.onNo} disabled={props.busy}>Cancel</button>
          <button className={`btn ${props.danger ? "btn-danger" : "btn-primary"}`} onClick={props.onYes} disabled={props.busy}>{props.busy ? "Working…" : props.yes}</button>
        </div>
      </div>
    </div>
  );
}

export function Toasts(props: { toasts: Toast[]; onClose: (key: string) => void; onShowFolder: (id: string) => void }) {
  return (
    <div className="ins-toasts" aria-live="polite">
      {props.toasts.map((t) => (
        <div key={t.key} className={`ins-toast tone-${t.tone}`} role="status">
          <span className="ins-toast-ico" aria-hidden>{t.tone === "ok" ? "✓" : "✕"}</span>
          <div className="grow">
            <strong>{t.title}</strong>
            <div className="muted small">{t.sub}</div>
          </div>
          {t.tone === "ok" && <button className="btn btn-sm" onClick={() => props.onShowFolder(t.id)}>Show folder</button>}
          <button className="btn btn-sm btn-ghost" onClick={() => props.onClose(t.key)} aria-label="Close">✕</button>
        </div>
      ))}
    </div>
  );
}
