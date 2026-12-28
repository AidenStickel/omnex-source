// Installs, Launcher look (owner's pick: Concept 2 "Launcher", docs/Omnex_Installs_5_Concepts.pdf).
// A centered, search-first column: six category tiles, My setup, one-click bundles. A tile slides its
// category up as a sheet (Back or Esc) with a running-servers bar and the downloads bar. Installs go
// through the install-location dialog into one downloads queue (pause, resume, cancel, SHA-256 badge).
// The logic lives in src/lib/installsLauncher.ts (tested in tests/ui/installsLauncher.test.mjs).
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { InstallPlaceDialog } from "../components/InstallPlaceDialog";
import { ItemDetail } from "../components/installs/ItemDetail";
import {
  BundleDialog, BundleRow, Confirm, DownloadsBar, DownloadsPill, ItemCard, JobButtons, QueuePanel, RunningBar, ServicesTable,
  SetupDock, Tile, Toasts,
} from "../components/installs/LauncherParts";
import { MoveDialog } from "../components/installs/MoveDialog";
import { LauncherSheet } from "../components/launcher/Launcher";
import { errorText, NAVIGATE } from "../lib/api";
import { BUNDLES, getAction, INSTALLS } from "../lib/installCatalog";
import { SERVER_INSTALLS, type PlaceInfo } from "../lib/installPlace";
import {
  applyFilters, bundlePlan, bundleSize, categoryItems, filtering, fmtBytes, forThisComputer, HOME, homeSubtitle, isActive,
  modelsFor, mySetup, NO_FILTERS, nextToStart, platformOf, plural, queueReducer, runningSummary, searchGroups, servicesFor,
  servicesInCategory, SIZE_BANDS, sortItems, stateOf, tileCounts, tileTitle, TILES, toastFor, toggle, toItem, updatesOf, viewReducer,
  type Filters, type Item, type Job, type Purpose, type Service, type SizeBand, type Sort, type Status, type TileId, type Toast,
} from "../lib/installsLauncher";
import { openServer, type Progress, type ServerTab } from "../lib/server";
import { INSTALLS_OPEN_KEY } from "../lib/voice/events";
import { INSTALLS_BUNDLE_KEY, readBundleRequest } from "../lib/setupHints";
import { installActions, voiceLab, type InstallRecord } from "../lib/voiceLab";
import "../connections.css";
import "../launcher.css";
import "../installs.css";

/** Catalog items whose page is a Server tab. */
const SERVER_TAB: Record<string, ServerTab> = { docker: "docker", tailscale: "tailscale", "omnex-mobile": "devices" };
const PLATFORM = platformOf(navigator.userAgent);
const BUNDLE_ICON: Record<string, string> = { "local-voice": "🎙", "local-ai": "🤖", "game-dev": "💻", "pc-essentials": "🖥" };
const SERVICE_POLL_MS = 15_000;

export function InstallsPage() {
  const all = useMemo(() => INSTALLS.map(toItem), []);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [memory, setMemory] = useState<Record<number, number>>({});
  const [mine, setMine] = useState<Record<string, InstallRecord>>({});
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sheetQ, setSheetQ] = useState("");
  const [sheetFree, setSheetFree] = useState(false);
  const [sort, setSort] = useState<Sort>("recommended");
  const [view, dispatchView] = useReducer(viewReducer, HOME);
  const [jobs, dispatch] = useReducer(queueReducer, []);
  const [tick, setTick] = useState(0);
  const [placing, setPlacing] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [focusId, setFocusId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [svcBusy, setSvcBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; busy: boolean } | null>(null);
  // Bundle list
  const [bundleId, setBundleId] = useState<string | null>(null);
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [bundleBase, setBundleBase] = useState("");
  const [bundleInfo, setBundleInfo] = useState<Record<string, PlaceInfo> | null>(null);
  const [bundleJobIds, setBundleJobIds] = useState<string[]>([]);
  const [bundleErr, setBundleErr] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const sheetSearchRef = useRef<HTMLInputElement>(null);
  const runningRef = useRef<string | null>(null);
  const toasted = useRef(new WeakSet<Job>());

  const items = useMemo(() => forThisComputer(all, PLATFORM, status), [all, status]);
  const byId = useCallback((id: string) => all.find((i) => i.id === id), [all]);
  const has = (o: string) => view.overlays.includes(o as never);

  // ---------- loading ----------
  const detect = useCallback(async (): Promise<Record<string, Status> | null> => {
    setChecking(true);
    setError(null);
    try {
      const list = await invoke<Status[]>("installs_status");
      // An item detection didn't report counts as not installed (never stuck on "Checking…").
      const map: Record<string, Status> = Object.fromEntries(INSTALLS.map((i) => [i.id, { id: i.id, installed: false, running: null, version: null, path: null, detail: null, applies: true }]));
      for (const s of list) map[s.id] = s;
      setStatus(map);
      return map;
    } catch (e) {
      setError(errorText(e));
      return null;
    } finally {
      setChecking(false);
    }
  }, []);
  const loadMine = useCallback(() => installActions.mine().then(setMine).catch(() => setMine({})), []);
  const loadServices = useCallback(async () => {
    try {
      const list = await voiceLab.services();
      setServices(list);
      const ports = list.filter((s) => s.running).map((s) => s.port);
      const mem = ports.length ? await invoke<Record<string, number>>("services_memory", { ports }) : {};
      setMemory(Object.fromEntries(Object.entries(mem).map(([k, v]) => [Number(k), v])));
    } catch {
      setServices([]);
    }
  }, []);

  useEffect(() => {
    void detect();
    void loadMine();
    void loadServices();
    const t = window.setInterval(() => !document.hidden && void loadServices(), SERVICE_POLL_MS);
    // Voice control's "get the natural voice" (and its Settings button) opens that item's install dialog.
    const id = sessionStorage.getItem(INSTALLS_OPEN_KEY);
    if (id && INSTALLS.some((i) => i.id === id)) setPlacing(id);
    sessionStorage.removeItem(INSTALLS_OPEN_KEY);
    return () => window.clearInterval(t);
  }, [detect, loadMine, loadServices]);

  // ---------- downloads queue: one at a time ----------
  useEffect(() => {
    const next = nextToStart(jobs);
    if (!next || runningRef.current) return;
    runningRef.current = next.id;
    dispatch({ t: "start", id: next.id, now: Date.now() });
    const ch = new Channel<Progress>();
    ch.onmessage = (p) => dispatch({ t: "progress", id: next.id, stage: p.stage, pct: p.pct ?? null, line: p.line, now: Date.now() });
    invoke<string>("installs_install", { id: next.id, base: next.base, remember: next.remember, onProgress: ch })
      .then(() => dispatch({ t: "done", id: next.id }))
      // A paused or cancelled job stays paused or cancelled (the reducer ignores this).
      .catch((e) => dispatch({ t: "fail", id: next.id, error: errorText(e) }))
      .finally(() => {
        runningRef.current = null;
        setTick((n) => n + 1);
      });
  }, [jobs, tick]);

  // A toast when a download finishes or fails; finished installs re-check this computer.
  useEffect(() => {
    let finished = false;
    for (const j of jobs) {
      if ((j.state !== "done" && j.state !== "failed") || toasted.current.has(j)) continue;
      toasted.current.add(j);
      const t = toastFor(j, byId(j.id)?.sizeBytes ?? null);
      if (t) {
        setToasts((list) => [...list.filter((x) => x.key !== t.key), t]);
        window.setTimeout(() => setToasts((list) => list.filter((x) => x.key !== t.key)), 12_000);
      }
      if (j.state === "done") finished = true;
    }
    if (finished) {
      void detect();
      void loadMine();
    }
  }, [jobs, byId, detect, loadMine]);

  const pause = (j: Job) => {
    if (j.state === "running" || j.state === "verifying") void invoke<boolean>("installs_stop", { id: j.id });
    dispatch({ t: "pause", id: j.id });
  };
  const resume = (j: Job) => dispatch({ t: "resume", id: j.id });
  const cancel = (j: Job) => {
    if (j.state === "running" || j.state === "verifying") void invoke<boolean>("installs_stop", { id: j.id });
    dispatch({ t: "cancel", id: j.id });
  };
  const queue = (item: Item, base: string, remember: boolean, stoppable: boolean) => {
    dispatch({ t: "add", items: [{ id: item.id, name: item.name, sizeBytes: item.sizeBytes, stoppable }], base, remember });
    setPlacing(null);
  };
  const jobOf = (id: string) => jobs.find((j) => j.id === id && j.state !== "cancelled");
  const activeJobs = jobs.filter(isActive);

  // ---------- keys: Ctrl+F searches, Esc closes the top layer ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && !placing && !moving) {
        e.preventDefault();
        (view.sheet ? sheetSearchRef : searchRef).current?.focus();
        return;
      }
      // The install and move dialogs close themselves on Esc.
      if (e.key === "Escape" && !placing && !moving && !confirm?.busy) dispatchView({ t: "esc" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view.sheet, placing, moving, confirm]);

  useEffect(() => {
    if (!focusId) return;
    document.getElementById(`ins-item-${focusId}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    setFocusId(null);
  }, [focusId, view.sheet]);

  // ---------- actions ----------
  const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));
  const openSite = (id: string) => void invoke("installs_open", { id }).catch((e) => setError(errorText(e)));
  const goPage = (i: Item) => (i.raw.page?.id === "server" && SERVER_TAB[i.id] ? openServer(SERVER_TAB[i.id]) : i.raw.page && go(i.raw.page.id));
  const reveal = (id: string) => void invoke("installs_reveal", { id }).catch((e) => setError(errorText(e)));
  const openTile = (t: TileId) => {
    setSheetQ("");
    dispatchView({ t: "open", tile: t });
  };
  const openDetail = (id: string) => {
    setDetailId(id);
    dispatchView({ t: "overlay", o: "detail" });
  };
  const showItem = (i: Item) => {
    openTile(i.category);
    setExpanded((s) => new Set(s).add(i.id));
    setFocusId(i.id);
  };
  const runService = async (s: Service, start: boolean) => {
    setSvcBusy(s.key);
    setError(null);
    try {
      await (start ? voiceLab.start(s.key) : voiceLab.stop(s.key));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSvcBusy(null);
      void loadServices();
    }
  };
  const stopAll = async (list: Service[]) => {
    for (const s of list.filter((x) => x.running && x.canStop)) await runService(s, false);
  };
  const uninstall = async (id: string) => {
    setConfirm({ id, busy: true });
    try {
      const msg = await installActions.uninstall(id, true);
      setNotice(`${byId(id)?.name ?? id}: ${msg}`);
      dispatchView({ t: "close", o: "confirm" });
      setConfirm(null);
      void detect();
      void loadMine();
    } catch (e) {
      setError(errorText(e));
      setConfirm(null);
      dispatchView({ t: "close", o: "confirm" });
    }
  };

  // Get: the install dialog, the how-to page, the voice lab's servers or the maker's page.
  const primaryAction = (i: Item) => {
    const how = getAction(i.raw);
    if (how === "howto") return <button className="btn btn-sm" onClick={() => openDetail(i.id)}>How to get it</button>;
    if (how === "status") return <button className="btn btn-sm" onClick={() => setExpanded((s) => toggle(s, i.id))}>Servers</button>;
    if (how === "site") return <button className="btn btn-sm" onClick={() => openSite(i.id)}>Get ↗</button>;
    // npm tools (New PC setup): no folder to choose, straight to the downloads queue.
    if (how === "npm") return <button className="btn btn-sm btn-primary" title={`npm install --global ${i.raw.npm}`} onClick={() => dispatch({ t: "add", base: "", items: [{ id: i.id, name: i.name, sizeBytes: i.sizeBytes, stoppable: false }] })}>⬇ Install</button>;
    return <button className="btn btn-sm btn-primary" onClick={() => setPlacing(i.id)}>⬇ Install</button>;
  };

  const actionsFor = (i: Item) => {
    const s = status[i.id];
    const job = jobOf(i.id);
    const st = stateOf(i, s);
    const rec = mine[i.id];
    if (job && isActive(job)) return { main: <JobButtons job={job} onPause={pause} onResume={resume} onCancel={cancel} />, more: null };
    if (st === "not") {
      return {
        main: primaryAction(i),
        more: (
          <>
            <button className="btn btn-sm" onClick={() => openDetail(i.id)}>Details</button>
            <button className="btn btn-sm" onClick={() => openSite(i.id)}>Official page ↗</button>
          </>
        ),
      };
    }
    if (st === "checking" || st === "unknown") return { main: <button className="btn btn-sm" onClick={() => openDetail(i.id)}>Details</button>, more: null };
    const moveWhy = !rec ? "Omnex didn't install this, so it won't move it." : rec.how !== "download" ? "Apps installed with winget can't be moved. Uninstall it, then install it again on the other drive." : undefined;
    const removeWhy = !rec ? "Omnex didn't install this, so it won't uninstall it. Use Windows Settings → Apps or the app's own uninstaller." : undefined;
    return {
      main: (
        <>
          {i.raw.page && <button className="btn btn-sm" onClick={() => goPage(i)}>Open</button>}
          {s?.path && <button className="btn btn-sm" onClick={() => reveal(i.id)}>📁 Show folder</button>}
          {st === "update" && <button className="btn btn-sm btn-primary" onClick={() => setPlacing(i.id)}>⬆ Update</button>}
        </>
      ),
      more: (
        <>
          <button className="btn btn-sm" onClick={() => openDetail(i.id)}>Details</button>
          <button className="btn btn-sm" disabled={!!moveWhy} title={moveWhy} onClick={() => setMoving(i.id)}>Move to another drive</button>
          <button className="btn btn-sm btn-danger" disabled={!!removeWhy} title={removeWhy} onClick={() => { setConfirm({ id: i.id, busy: false }); dispatchView({ t: "overlay", o: "confirm" }); }}>Uninstall</button>
        </>
      ),
    };
  };

  const card = (i: Item) => {
    const a = actionsFor(i);
    const job = jobOf(i.id);
    const pos = activeJobs.findIndex((j) => j.id === i.id);
    return (
      <div id={`ins-item-${i.id}`} key={i.id}>
        <ItemCard
          item={i}
          status={status[i.id]}
          job={job}
          queuePos={pos >= 0 ? { n: pos + 1, of: activeJobs.length } : undefined}
          services={servicesFor(i.id, services)}
          memory={memory}
          models={modelsFor(i.id, items)}
          expanded={expanded.has(i.id)}
          onToggle={() => setExpanded((s) => toggle(s, i.id))}
          onOpenItem={openDetail}
          onService={(s, start) => void runService(s, start)}
          serviceBusy={svcBusy}
          actions={a.main}
          more={a.more}
        />
      </div>
    );
  };

  // ---------- bundles ----------
  const bundle = BUNDLES.find((b) => b.id === bundleId);
  const openBundle = (id: string) => {
    const b = BUNDLES.find((x) => x.id === id);
    if (!b) return;
    setBundleId(id);
    setUnticked(new Set());
    setBundleInfo(null);
    setBundleJobIds([]);
    setBundleErr(null);
    dispatchView({ t: "overlay", o: "bundle" });
    const ids = b.items.filter((x) => items.some((i) => i.id === x));
    Promise.all(ids.map((x) => invoke<PlaceInfo>("installs_place_info", { id: x }).then((p) => [x, p] as const)))
      .then((list) => {
        setBundleInfo(Object.fromEntries(list));
        setBundleBase((cur) => cur || list[0]?.[1].base || "");
      })
      .catch((e) => {
        setBundleInfo({});
        setBundleErr(errorText(e));
      });
  };
  // New PC setup's "Install the recommended set": this bundle, with the items your PC's tier skips unticked.
  useEffect(() => {
    const req = readBundleRequest(sessionStorage.getItem(INSTALLS_BUNDLE_KEY));
    sessionStorage.removeItem(INSTALLS_BUNDLE_KEY);
    if (!req || !BUNDLES.some((b) => b.id === req.id)) return;
    openBundle(req.id);
    setUnticked(new Set(req.untick));
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const oneClick = (i: Item) => {
    const p = bundleInfo?.[i.id];
    const how = getAction(i.raw);
    return !!p?.omnexInstalls && (how === "dialog" || how === "npm") && !SERVER_INSTALLS.includes(i.id);
  };
  const plan = bundle && bundleInfo ? bundlePlan(bundle, items, status, unticked, oneClick) : null;
  const installBundle = () => {
    if (!plan) return;
    dispatch({ t: "add", base: bundleBase.trim(), items: plan.toInstall.map((i) => ({ id: i.id, name: i.name, sizeBytes: i.sizeBytes, stoppable: !!bundleInfo?.[i.id]?.downloadFrom })) });
    setBundleJobIds(plan.toInstall.map((i) => i.id));
  };
  const browseBundle = async () => {
    try {
      const picked = await invoke<string | null>("installs_pick_folder");
      if (picked) setBundleBase(picked);
    } catch (e) {
      setBundleErr(errorText(e));
    }
  };

  // ---------- pieces ----------
  const setF = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const filterRow = (
    <div className="row ins-filters">
      <div className="seg" role="group" aria-label="Show">
        {(["all", "installed", "not"] as const).map((s) => (
          <button key={s} className={filters.show === s ? "on" : ""} aria-pressed={filters.show === s} onClick={() => setF({ show: s })}>
            {s === "all" ? "All" : s === "installed" ? "Installed" : "Not installed"}
          </button>
        ))}
      </div>
      <button className={`chip ${filters.freeOnly ? "on" : ""}`} aria-pressed={filters.freeOnly} onClick={() => setF({ freeOnly: !filters.freeOnly })}>🛡 Free & open source only</button>
      <select className="input ins-size" aria-label="Size" value={filters.size} onChange={(e) => setF({ size: e.target.value as SizeBand })}>
        {SIZE_BANDS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
      </select>
      <button className="btn btn-sm" onClick={() => { void detect(); void loadServices(); void loadMine(); }} disabled={checking}>{checking ? "Checking…" : "↻ Check again"}</button>
    </div>
  );

  const svcSum = runningSummary(services.map((s) => ({ ...s, memoryBytes: memory[s.port] ?? null })));
  const updates = updatesOf(items, status);
  const tileSub = (t: TileId) => {
    if (t === "services") return svcSum.count ? `${svcSum.count} running${svcSum.memory !== null ? ` · ${fmtBytes(svcSum.memory)}` : ""}` : "None running";
    if (t === "updates") return updates.length ? `${updates.length} ready` : "None found";
    const c = tileCounts(items, t, status);
    return `${plural(c.n, "item")} · ${c.installed} installed`;
  };

  const placingItem = placing ? byId(placing) : undefined;
  const movingItem = moving ? byId(moving) : undefined;
  const detailItem = detailId && has("detail") ? byId(detailId) : undefined;
  const confirmItem = confirm && has("confirm") ? byId(confirm.id) : undefined;
  const alerts = (
    <>
      {error && <div className="alert alert-error" role="alert">{error} <button className="link-btn" onClick={() => setError(null)}>Dismiss</button></div>}
      {notice && <div className="alert alert-ok" role="status">{notice} <button className="link-btn" onClick={() => setNotice(null)}>Dismiss</button></div>}
    </>
  );

  // ---------- the sheet ----------
  const sheet = view.sheet;
  let sheetBody: ReactNode = null;
  let sheetSub = "";
  let sheetServices: Service[] = [];
  if (sheet && sheet !== "services" && sheet !== "updates") {
    const list = categoryItems(items, sheet as Purpose);
    sheetServices = servicesInCategory(services, items, sheet as Purpose);
    const shown = sortItems(applyFilters(list, { q: sheetQ, show: filters.show, freeOnly: sheetFree, size: filters.size }, status), sort);
    const dl = list.filter((i) => jobOf(i.id) && isActive(jobOf(i.id)!)).length;
    const run = sheetServices.filter((s) => s.running).length;
    sheetSub = [plural(list.length, "item"), `${list.filter((i) => status[i.id]?.installed).length} installed`, sheetServices.length ? `${run} ${sheet === "voice" ? "servers" : "services"} running` : "", dl ? `${dl} downloading` : ""].filter(Boolean).join(" · ");
    sheetBody = (
      <>
        {shown.length ? <div className="ins-list">{shown.map(card)}</div> : <p className="muted ins-empty">Nothing here matches. Clear the search or filters.</p>}
        {sheet === "ai" && (
          <div className="row ins-more-links">
            <button className="btn btn-sm" onClick={() => go("aimodels")}>⬢ More models for Ollama and Hugging Face →</button>
            <button className="btn btn-sm" onClick={() => go("skills")}>✦ Skills for your coding AIs →</button>
          </div>
        )}
      </>
    );
  } else if (sheet === "services") {
    sheetServices = services;
    sheetSub = `${svcSum.count} of ${plural(services.length, "service")} running${svcSum.memory !== null ? ` · ${fmtBytes(svcSum.memory)} memory` : ""}`;
    sheetBody = <ServicesTable services={services} items={all} memory={memory} busy={svcBusy} onService={(s, start) => void runService(s, start)} onOpenItem={(id) => { const it = byId(id); if (it) showItem(it); }} />;
  } else if (sheet === "updates") {
    sheetSub = updates.length ? `${plural(updates.length, "update")} ready` : "Everything Omnex can check is up to date";
    sheetBody = updates.length ? <div className="ins-list">{updates.map(card)}</div> : <p className="muted ins-empty">No updates found. Omnex compares the versions it can detect; apps that update themselves (like Docker Desktop and LM Studio) handle it on their own.</p>;
  }
  const stoppable = sheetServices.filter((s) => s.running && s.canStop).length;

  // ---------- page ----------
  const groups = filtering(filters) ? searchGroups(items, filters, status) : [];
  return (
    <div className={`page installs-page ins-launch ${sheet ? "sheet-open" : ""}`}>
      <div className="ins-scroll" aria-hidden={!!sheet}>
        <div className="ins-col">
          <header className="ins-head">
            <h1 className="ss-dup">Installs</h1>
            <button className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "pcsetup" }))}>New PC? Open the New PC setup checklist →</button>
            <p className="muted">{Object.keys(status).length ? homeSubtitle(items, status, services) : "Checking this computer…"}</p>
          </header>
          <div className="ins-search" role="search">
            <span aria-hidden className="ins-search-ico">🔍</span>
            <input ref={searchRef} type="search" className="input" aria-label="Search all installs" placeholder="Search all installs: voice, Godot, whisper…" value={filters.q} onChange={(e) => setF({ q: e.target.value })} />
            <kbd>Ctrl F</kbd>
          </div>
          {filterRow}
          {alerts}
          {filtering(filters) ? (
            <section>
              <div className="row">
                <h3 className="ins-sec grow">{plural(groups.reduce((a, g) => a + g.items.length, 0), "result")}</h3>
                <button className="link-btn" onClick={() => setFilters(NO_FILTERS)}>Clear search and filters</button>
              </div>
              {groups.length ? groups.map((g) => (
                <div key={g.id} className="ins-group">
                  <button className="ins-group-h" onClick={() => openTile(g.id)}>{tileTitle(g.id)} →</button>
                  <div className="ins-list">{g.items.map(card)}</div>
                </div>
              )) : <p className="muted ins-empty">Nothing matches. Try another word or clear the filters.</p>}
            </section>
          ) : (
            <>
              <div className="ins-tiles">
                {TILES.map((t) => <Tile key={t.id} icon={t.icon} title={t.title} sub={tileSub(t.id)} badge={t.id === "updates" && updates.length ? String(updates.length) : undefined} onOpen={() => openTile(t.id)} />)}
              </div>
              <section>
                <h3 className="ins-sec ins-center">My setup <small>installed and running</small></h3>
                <SetupDock items={mySetup(items, status)} status={status} services={services} onOpen={showItem} />
              </section>
              <section>
                <h3 className="ins-sec ins-center">One-click bundles</h3>
                <div className="ins-bundles">
                  {BUNDLES.map((b, k) => {
                    const list = b.items.map((x) => items.find((i) => i.id === x)).filter((i): i is Item => !!i);
                    if (!list.length) return null;
                    const have = list.filter((i) => status[i.id]?.installed).length;
                    return (
                      <BundleRow
                        key={b.id}
                        icon={BUNDLE_ICON[b.id] ?? "⬢"}
                        name={b.name}
                        sub={`${list.slice(0, 4).map((i) => i.name.replace(/^Natural voice: /, "")).join(", ")}${list.length > 4 ? " and more" : ""} · ${have} of ${list.length} installed`}
                        ids={list}
                        count={list.length}
                        size={bundleSize({ ...b, items: list.map((i) => i.id) }, items)}
                        primary={k === 0}
                        done={have === list.length}
                        onList={() => openBundle(b.id)}
                        onInstall={() => openBundle(b.id)}
                      />
                    );
                  })}
                </div>
              </section>
              <p className="muted small ins-center">Only items for this computer are listed. Install asks which drive or folder to use; Omnex checks every download's SHA-256 before using it.</p>
            </>
          )}
        </div>
      </div>

      {!sheet && <DownloadsPill jobs={jobs} onOpen={() => dispatchView({ t: "overlay", o: "queue" })} />}

      {sheet && (
        <LauncherSheet
          id="ins-sheet-title"
          icon={TILES.find((t) => t.id === sheet)?.icon}
          title={tileTitle(sheet)}
          sub={sheetSub}
          onBack={() => dispatchView({ t: "back" })}
          tools={sheet !== "services" && (
            <>
              <input ref={sheetSearchRef} type="search" className="input ins-sheet-search" aria-label={`Search ${tileTitle(sheet)}`} placeholder={`Search ${tileTitle(sheet)}`} value={sheetQ} onChange={(e) => setSheetQ(e.target.value)} />
              <button className={`chip ${sheetFree ? "on" : ""}`} aria-pressed={sheetFree} onClick={() => setSheetFree(!sheetFree)}>🛡 Open source only</button>
              <select className="input ins-size" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="recommended">Recommended first</option>
                <option value="name">Name</option>
                <option value="size">Biggest first</option>
              </select>
            </>
          )}
        >
          <RunningBar
            label={sheet === "voice" ? "voice server" : "service"}
            services={sheetServices}
            memory={memory}
            stoppable={stoppable}
            onStopAll={() => void stopAll(sheetServices)}
            onOpenServices={sheet === "services" ? undefined : () => openTile("services")}
          />
          {alerts}
          <div className="ins-sheet-body">{sheetBody}</div>
          <DownloadsBar jobs={jobs} items={all} onOpen={() => dispatchView({ t: "overlay", o: "queue" })} onPause={pause} onResume={resume} onCancel={cancel} />
        </LauncherSheet>
      )}

      {detailItem && (
        <div className="ins-detail-wrap" onClick={() => dispatchView({ t: "close", o: "detail" })}>
          <div onClick={(e) => e.stopPropagation()}>
            <ItemDetail
              item={detailItem}
              items={items}
              status={status[detailItem.id]}
              onClose={() => dispatchView({ t: "close", o: "detail" })}
              onOpenItem={openDetail}
              onOpenSite={openSite}
              actions={(() => { const a = actionsFor(detailItem); return <>{a.main}{a.more}</>; })()}
            />
          </div>
        </div>
      )}

      {has("queue") && <QueuePanel jobs={jobs} onClose={() => dispatchView({ t: "close", o: "queue" })} onPause={pause} onResume={resume} onCancel={cancel} onClear={() => dispatch({ t: "clear" })} />}

      {bundle && has("bundle") && (
        <BundleDialog
          name={bundle.name}
          about={bundle.about}
          plan={plan}
          base={bundleBase}
          onBase={setBundleBase}
          onBrowse={() => void browseBundle()}
          onToggle={(id) => setUnticked((s) => toggle(s, id))}
          onInstall={installBundle}
          onClose={() => dispatchView({ t: "close", o: "bundle" })}
          jobs={jobs.filter((j) => bundleJobIds.includes(j.id) && j.state !== "cancelled")}
          error={bundleErr}
        />
      )}

      {confirmItem && confirm && (
        <Confirm
          title={`Uninstall ${confirmItem.name}?`}
          body={mine[confirmItem.id]?.how === "download"
            ? `Omnex removes the ${plural(mine[confirmItem.id].files.length, "file")} it placed in ${mine[confirmItem.id].folder}. Other files in that folder stay.`
            : `Omnex runs winget uninstall for ${confirmItem.name}. Windows may ask for permission.`}
          yes="Uninstall"
          danger
          busy={confirm.busy}
          onYes={() => void uninstall(confirmItem.id)}
          onNo={() => { setConfirm(null); dispatchView({ t: "close", o: "confirm" }); }}
        />
      )}

      {placingItem && (
        <InstallPlaceDialog
          item={placingItem.raw}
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
          onQueue={(base, remember, stoppable) => queue(placingItem, base, remember, stoppable)}
        />
      )}

      {movingItem && mine[movingItem.id] && (
        <MoveDialog
          item={movingItem}
          from={mine[movingItem.id].folder}
          onClose={() => setMoving(null)}
          onMoved={(msg) => {
            setMoving(null);
            setNotice(`${movingItem.name}: ${msg}`);
            void detect();
            void loadMine();
          }}
        />
      )}

      <Toasts toasts={toasts} onClose={(key) => setToasts((l) => l.filter((t) => t.key !== key))} onShowFolder={reveal} />
    </div>
  );
}
