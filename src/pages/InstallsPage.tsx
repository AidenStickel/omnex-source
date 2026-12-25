// 5.6.3: Installs as a store (look 1 "Store home", docs/installs-looks/): a recommended-next hero,
// progress, rows by category, search and filters, and a page per install. Omnex still only checks
// what's on this computer; Get opens the maker's official download page.
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { InstallPlaceDialog } from "../components/InstallPlaceDialog";
import { VoiceLabPanel } from "../components/VoiceLabPanel";
import { ProviderIcon } from "../components/ProviderIcon";
import { errorText, NAVIGATE } from "../lib/api";
import { CATEGORIES, INSTALLS, LEVELS, getAction, modelsFor, type Category, type InstallInfo, type Level } from "../lib/installCatalog";
import { formatBytes } from "../lib/installPlace";
import { openServer, type ServerTab } from "../lib/server";
import { INSTALLS_OPEN_KEY } from "../lib/voice/events";
import "../connections.css";

/** 5.12: catalog items whose page is a Server tab. */
const SERVER_TAB: Record<string, ServerTab> = { docker: "docker", tailscale: "tailscale", "omnex-mobile": "devices" };

type Status = { id: string; installed: boolean | null; running: boolean | null; version: string | null; path: string | null; detail: string | null; applies: boolean };
type Tone = "ok" | "warn" | "muted";
const isMac = navigator.userAgent.includes("Mac");
const LEVEL_ORDER: Level[] = ["required", "recommended", "optional"];

function statusLine(info: InstallInfo, s?: Status): { text: string; tone: Tone } {
  if (!s) return { text: "Checking…", tone: "muted" };
  if (!s.applies) return { text: s.detail ?? "Not needed here", tone: "muted" };
  if (s.installed === null) return { text: info.id === "omnex-mobile" ? "Check on your phone" : "Can't be detected", tone: "muted" };
  if (!s.installed) return { text: info.level === "required" ? "Not installed: needed" : "Not installed", tone: info.level === "optional" ? "muted" : "warn" };
  if (info.service && s.running !== null) return s.running ? { text: "● Running", tone: "ok" } : { text: "Installed · not running", tone: "warn" };
  return { text: "✓ Installed", tone: "ok" };
}

const levelTitle = (l: Level) => LEVELS.find((x) => x.id === l)?.title ?? l;
const catTitle = (c: Category) => CATEGORIES.find((x) => x.id === c)?.title ?? c;

export function InstallsPage() {
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<"all" | Category>("all");
  const [hideInstalled, setHideInstalled] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  /** The install dialog (choose where it goes) is open for this item. */
  const [placing, setPlacing] = useState<string | null>(null);
  // Voice control's "get the natural voice" (and its Settings button) opens that item's install dialog.
  useEffect(() => {
    const id = sessionStorage.getItem(INSTALLS_OPEN_KEY);
    if (id && INSTALLS.some((i) => i.id === id)) setPlacing(id);
    sessionStorage.removeItem(INSTALLS_OPEN_KEY);
  }, []);

  async function detect(): Promise<Record<string, Status> | null> {
    setBusy(true);
    setError(null);
    try {
      const list = await invoke<Status[]>("installs_status");
      const map = Object.fromEntries(list.map((s) => [s.id, s]));
      setStatus(map);
      return map;
    } catch (e) {
      setError(errorText(e));
      return null;
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void detect();
  }, []);

  const applies = (i: InstallInfo) => status[i.id]?.applies !== false;
  const installed = (i: InstallInfo) => status[i.id]?.installed === true;
  const isMissing = (i: InstallInfo) => applies(i) && status[i.id]?.installed === false;
  const counted = INSTALLS.filter(applies);
  const done = counted.filter(installed).length;
  const missingImportant = counted.filter((i) => isMissing(i) && i.level !== "optional").length;
  const next = useMemo(
    // Omnex's own needs come first; the owner's game and app tools never take the hero.
    () => [...INSTALLS].filter((i) => isMissing(i) && !i.maker).sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level))[0],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [status],
  );

  const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));
  const openSite = (id: string) => void invoke("installs_open", { id }).catch((e) => setError(errorText(e)));
  // Get opens the install dialog (choose the drive or folder). Omnex installs winget apps itself, Docker and
  // Tailscale through the Server installer, and opens the maker's page for the rest.
  // How-to items (Chatterbox, Orpheus pretrained) and the voice lab open their own page instead.
  const openPage = (id: string) => {
    const item = INSTALLS.find((i) => i.id === id);
    const how = item ? getAction(item) : "dialog";
    if (how === "site") openSite(id);
    else if (how === "dialog") setPlacing(id);
    else setDetail(id);
  };
  const getLabel = (i: InstallInfo) => ({ howto: "How to get it", status: "Servers", site: "Get", dialog: "Get" })[getAction(i)];
  const goPage = (i: InstallInfo) => (i.page?.id === "server" && SERVER_TAB[i.id] ? openServer(SERVER_TAB[i.id]) : go(i.page!.id));
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setError("Couldn't copy. Select the command and press Ctrl+C.");
    }
  };
  const commandOf = (i: InstallInfo) => (isMac ? i.macCommand : i.winCommand);

  const q = query.trim().toLowerCase();
  const filtering = !!q || cat !== "all" || hideInstalled;
  const matches = INSTALLS.filter(
    (i) =>
      (cat === "all" || i.category === cat) &&
      (!hideInstalled || !installed(i)) &&
      (!q || [i.name, i.tagline, i.about, ...i.unlocks].join(" ").toLowerCase().includes(q)),
  );

  const action = (i: InstallInfo, primary = false) => {
    if (!applies(i)) return null;
    if (installed(i)) return i.page ? <button className="btn btn-sm" onClick={() => goPage(i)}>Open</button> : <button className="btn btn-sm" onClick={() => setDetail(i.id)}>Details</button>;
    if (status[i.id]?.installed === null) return <button className="btn btn-sm" onClick={() => setDetail(i.id)}>Details</button>;
    return <button className={"btn btn-sm" + (primary ? " btn-primary" : "")} onClick={() => openPage(i.id)}>{getLabel(i)}</button>;
  };

  const card = (i: InstallInfo, withCat = true) => {
    const st = statusLine(i, status[i.id]);
    return (
      <div className="hf-card ins-card" key={i.id}>
        <button className="hf-card-main" onClick={() => setDetail(i.id)} title={i.tagline}>
          <ProviderIcon id={i.icon} label={i.name} size={34} />
          <span className="hf-card-text">
            <strong>{i.name}</strong>
            <span className="muted small">{withCat ? `${catTitle(i.category)} · ` : ""}{levelTitle(i.level)}</span>
          </span>
        </button>
        <div className="row">
          <span className={`ins-st tone-${st.tone} grow`}>{st.text}</span>
          {action(i, true)}
        </div>
      </div>
    );
  };

  const shortcut = (title: string, hint: string, label: string, page: string) => (
    <div className="hf-card ins-card ins-shortcut" key={title}>
      <span className="hf-card-text"><strong>{title}</strong><span className="muted small">{hint}</span></span>
      <div className="row"><span className="grow" /><button className="btn btn-sm" onClick={() => go(page)}>{label}</button></div>
    </div>
  );

  const bar = (
    <div className="row hf-bar" role="search">
      <input type="search" className="input" aria-label="Search installs" placeholder="Search installs, e.g. docker or local AI" value={query} onChange={(e) => setQuery(e.target.value)} />
      <select className="input" aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value as typeof cat)}>
        <option value="all">All categories</option>
        {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
      </select>
      <button type="button" className={`chip ${hideInstalled ? "on" : ""}`} aria-pressed={hideInstalled} onClick={() => setHideInstalled(!hideInstalled)}>
        {hideInstalled ? "✓ " : ""}Hide installed
      </button>
      <button className="btn" onClick={() => void detect()} disabled={busy}>{busy ? "Checking…" : "↻ Check again"}</button>
    </div>
  );

  const stats = (items: [string, string][]) => (
    <div className="hf-stats">{items.map(([a, b]) => <div className="hf-stat" key={b}><strong>{a}</strong><span className="muted small">{b}</span></div>)}</div>
  );

  const progress = (
    <div className="row ins-progress">
      <strong>{done} of {counted.length} installed</strong>
      <div className="install-bar grow" aria-hidden><i style={{ width: `${counted.length ? (done / counted.length) * 100 : 0}%` }} /></div>
      <span className="muted small">{missingImportant ? `${missingImportant} required or recommended still missing` : "All required and recommended items are installed"}</span>
    </div>
  );

  const placingItem = placing ? INSTALLS.find((i) => i.id === placing) : undefined;
  const dialog = placingItem ? (
    <InstallPlaceDialog
      item={placingItem}
      onClose={() => setPlacing(null)}
      onOpenPage={(id) => {
        setPlacing(null);
        openSite(id);
      }}
      onVerify={async (id) => (await detect())?.[id]?.path ?? null}
      onOpenServer={() => {
        setPlacing(null);
        openServer("docker");
      }}
    />
  ) : null;

  // ---- Detail page ----
  const shown = detail ? INSTALLS.find((i) => i.id === detail) : undefined;
  if (shown) {
    const s = status[shown.id];
    const st = statusLine(shown, s);
    const command = commandOf(shown);
    const needsMissing = (shown.needs ?? []).filter((n) => status[n]?.installed === false).map((n) => INSTALLS.find((x) => x.id === n)?.name ?? n);
    return (
      <div className="page installs-page hf-store ins-store">
        {dialog}
        <div className="row">
          <button className="link-btn" onClick={() => setDetail(null)}>← Back to Installs</button>
          <span className="grow" />
          <button className="btn btn-sm" onClick={() => openSite(shown.id)}>Official download page ↗</button>
        </div>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <div className="hf-hero">
          <div className="grow">
            <div className="row ins-head">
              <ProviderIcon id={shown.icon} label={shown.name} size={60} />
              <div>
                <h2 className="hf-title big">{shown.name}</h2>
                <span className="muted">{catTitle(shown.category)} · {levelTitle(shown.level)}</span>
              </div>
            </div>
            <p className="muted ins-about">{shown.tagline} {shown.about}</p>
            <p className="muted small">
              License: {shown.license}
              {shown.sizeBytes ? ` · ${formatBytes(shown.sizeBytes)}` : ""}
              {shown.forTool ? ` · runs in ${INSTALLS.find((x) => x.id === shown.forTool)?.name ?? shown.forTool}` : ""}
              {shown.costsMoney ? " · needs a paid plan" : shown.needsAccount ? " · needs an account" : ""}
            </p>
            <div className="row ins-actions">
              <span className={`ins-st tone-${st.tone}`}>{st.text}</span>
              {s?.version && <span className="muted small mono">v{s.version}</span>}
              <span className="grow" />
              {shown.page && <button className={"btn" + (installed(shown) ? " btn-primary" : "")} onClick={() => goPage(shown)}>{shown.page.label}</button>}
              {!installed(shown) && applies(shown) && s?.installed !== null && getAction(shown) === "dialog" && <button className="btn btn-primary" onClick={() => openPage(shown.id)}>Get {shown.name}</button>}
            </div>
          </div>
          {stats([
            [String(shown.unlocks.length), shown.maker ? (shown.unlocks.length === 1 ? "use" : "uses") : shown.unlocks.length === 1 ? "feature unlocked" : "features unlocked"],
            [shown.maker ? "Yours" : levelTitle(shown.level), shown.maker ? "a tool you use" : "level"],
            [s?.version ? `v${s.version}` : installed(shown) ? "Yes" : "—", "installed version"],
            [shown.service ? (s?.running ? "Running" : s?.installed ? "Stopped" : "—") : "No", "background service"],
          ])}
        </div>
        {needsMissing.length > 0 && <div className="alert alert-warn">Needs {needsMissing.join(" and ")} first.</div>}
        {shown.id === "voicelab" && <VoiceLabPanel />}
        {modelsFor(shown.id).length > 0 && (
          <div className="hf-card">
            <strong>Models for this</strong>{" "}
            {modelsFor(shown.id).map((m) => <button key={m.id} className="link-btn" onClick={() => setDetail(m.id)}>{m.name}</button>)}
          </div>
        )}
        {shown.caution && <div className="alert alert-warn">{shown.caution}</div>}
        <div className="ins-cols">
          <section>
            <h3 className="ins-label">{shown.maker ? "What you use it for" : "What it unlocks in Omnex"}</h3>
            <div className="ins-unlocks">{shown.unlocks.map((u) => <div className="hf-card" key={u}>{u}</div>)}</div>
          </section>
          <section>
            <h3 className="ins-label">{shown.howTo ? "How to get it" : "How to install"}</h3>
            <div className="hf-card">
              <ol className="ins-steps">{shown.steps.map((x) => <li key={x}>{x}</li>)}</ol>
              {command && (
                <div className="install-cmd">
                  <span className="muted small">{isMac ? "Terminal" : "PowerShell"}</span>
                  <code className="mono grow">{command}</code>
                  <button className="btn btn-sm" onClick={() => void copy(command)}>{copied === command ? "Copied" : "Copy"}</button>
                </div>
              )}
              {s?.path && <p className="muted small mono wrap">Found at {s.path}</p>}
              {s?.detail && s.applies && <p className="muted small">{s.detail}</p>}
            </div>
            {shown.tip && <div className="hf-card ins-tip"><strong>Tip</strong> <span className="muted">{shown.tip}</span></div>}
          </section>
        </div>
      </div>
    );
  }

  // ---- Store home ----
  const nextCommand = next ? commandOf(next) : undefined;
  return (
    <div className="page installs-page hf-store ins-store">
      {dialog}
      {bar}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {!filtering && (
        next ? (
          <div className="hf-hero hf-feature">
            <div className="grow">
              <span className="chip static">★ Recommended next for this computer</span>
              <div className="row ins-head">
                <ProviderIcon id={next.icon} label={next.name} size={44} />
                <h2 className="hf-title big">{next.name}</h2>
              </div>
              <p className="muted ins-about">{next.tagline} {next.about}</p>
              <div className="row ins-actions">
                <button className="btn btn-primary" onClick={() => openPage(next.id)}>↓ Get {next.name}</button>
                <button className="btn" onClick={() => setDetail(next.id)}>Details</button>
                {nextCommand && (
                  <button className="btn mono ins-cmd-btn" onClick={() => void copy(nextCommand)} title="Copy install command">
                    {copied === nextCommand ? "Copied" : `⧉ ${nextCommand}`}
                  </button>
                )}
              </div>
            </div>
            {stats([
              [String(next.unlocks.length), next.unlocks.length === 1 ? "feature unlocked" : "features unlocked"],
              [levelTitle(next.level), "level"],
              [catTitle(next.category), "category"],
              ["Free", "Omnex never charges"],
            ])}
          </div>
        ) : Object.keys(status).length > 0 ? (
          <div className="hf-hero hf-feature">
            <div className="grow">
              <span className="chip static">✓ All set</span>
              <h2 className="hf-title big">Everything that applies here is installed</h2>
              <p className="muted ins-about">Omnex checks what's on this computer. Get asks where to install: Omnex installs apps it knows with winget into that folder and opens the maker's page for the rest. After you install something new, press Check again.</p>
            </div>
            {stats([[String(done), "installed"], [String(counted.filter((i) => i.service && status[i.id]?.running).length), "running"]])}
          </div>
        ) : null
      )}

      {progress}

      {filtering ? (
        <section className="hf-row">
          <div className="row"><h3 className="grow">{matches.length} {matches.length === 1 ? "result" : "results"}</h3>
            <button className="link-btn" onClick={() => { setQuery(""); setCat("all"); setHideInstalled(false); }}>Clear filters</button></div>
          {matches.length ? <div className="hf-grid">{matches.map((i) => card(i))}</div> : <p className="muted">Nothing matches. Try another word or category.</p>}
        </section>
      ) : (
        CATEGORIES.map((c) => {
          const items = INSTALLS.filter((i) => i.category === c.id);
          if (!items.length) return null;
          return (
            <section className="hf-row" key={c.id}>
              <div className="row">
                <h3 className="grow">{c.title} <span className="muted small ins-hint">{c.hint}</span></h3>
                <button className="link-btn" onClick={() => setCat(c.id)}>See all →</button>
              </div>
              <div className="hf-grid">
                {items.map((i) => card(i, false))}
                {c.id === "ai" && shortcut("⬢ Models for these apps", "Popular for Ollama + Hugging Face", "AI models →", "aimodels")}
                {c.id === "ai" && items.length < 3 && shortcut("✦ Skills for your coding AIs", "1M+ skills for Claude and ChatGPT", "AI skills →", "skills")}
              </div>
            </section>
          );
        })
      )}
      <p className="muted small">Omnex checks what's on this computer. Get asks which drive or folder to use, then installs the app with winget (you approve it) or opens the maker's official page for apps winget can't install.</p>
    </div>
  );
}
