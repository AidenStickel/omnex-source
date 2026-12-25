// Settings → Voice control → Voice library: every voice Omnex can speak with (Kokoro, the local speech
// servers and the voice lab's library file), with filters, previews, favorites and "Use as main voice".
// Opened by voice too: "open the voice library". The rules live in lib/voice/library.ts.
import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "../lib/api";
import type { VoicePrefs } from "../lib/voice/engines";
import { currentVoiceKey, DEFAULT_LIBRARY_PATH, ENGINE_LABEL, facets, filterVoices, isSlowEngine, LIBRARY_KEYS, quickSid, quickVoiceName, sortVoices, speedHint, VOICE_LIBRARY_OPEN, VOICE_LIBRARY_OPEN_KEY, type LibraryVoice, type VoiceFilter } from "../lib/voice/library";
import { forgetLibraryCache, loadLists, loadVoiceLibrary, playPreview, setFavorite, makeMainVoice, type LoadedLibrary } from "../lib/voice/libraryRuntime";

const PAGE = 48;
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function sourceBadge(v: LibraryVoice): { text: string; cls: string } {
  if (v.original) return { text: "Original", cls: "badge badge-ok" };
  if (v.source === "public-domain") return { text: "Public domain", cls: "badge badge-local" };
  if (v.source === "own") return { text: "Your voice", cls: "badge badge-local" };
  return { text: ENGINE_LABEL[v.engine], cls: "badge" };
}

export function VoiceLibrary(props: { prefs: VoicePrefs; onUsed: (patch: Partial<VoicePrefs>) => void }) {
  const { prefs } = props;
  const [open, setOpen] = useState(false);
  const [lib, setLib] = useState<LoadedLibrary | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState<VoiceFilter>({});
  const [sort, setSort] = useState<"name" | "recent">("name");
  const [favs, setFavs] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [path, setPath] = useState("");
  const root = useRef<HTMLDivElement>(null);

  const load = async (force = false) => {
    setLoading(true);
    try {
      const [l, lists, raw] = await Promise.all([loadVoiceLibrary(prefs.serverUrl, force), loadLists(), api.settingsAll()]);
      setLib(l);
      setFavs(lists.favorites);
      setRecent(lists.recent);
      setPath(raw[LIBRARY_KEYS.path] ?? "");
      setErr(null);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setLoading(false);
    }
  };

  // "open the voice library": open, load and scroll here (also when Settings was opened for it).
  useEffect(() => {
    const show = () => {
      sessionStorage.removeItem(VOICE_LIBRARY_OPEN_KEY);
      setOpen(true);
      window.setTimeout(() => root.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    };
    if (sessionStorage.getItem(VOICE_LIBRARY_OPEN_KEY)) show();
    window.addEventListener(VOICE_LIBRARY_OPEN, show);
    return () => window.removeEventListener(VOICE_LIBRARY_OPEN, show);
  }, []);
  useEffect(() => {
    if (open) void load();
  }, [open, prefs.serverUrl]);

  const voices = lib?.voices ?? [];
  const shown = useMemo(() => sortVoices(filterVoices(voices, f, favs), sort, recent), [voices, f, favs, sort, recent]);
  const fc = useMemo(() => facets(voices), [voices]);
  const curKey = lib ? currentVoiceKey(prefs, lib.kokoroIds) : "";
  const current = voices.find((v) => v.key === curKey);
  const quick = lib ? quickVoiceName(quickSid(prefs, lib.kokoroIds), lib.kokoroIds) : "Kokoro";

  const preview = async (v: LibraryVoice) => {
    setBusy(`p:${v.key}`);
    try {
      await playPreview(v, prefs.naturalSpeed);
    } catch (e) {
      setErr(`${v.name}: ${errorText(e)}`);
    } finally {
      setBusy(null);
    }
  };
  const choose = async (v: LibraryVoice) => {
    setBusy(`u:${v.key}`);
    try {
      props.onUsed(await makeMainVoice(v));
      setRecent((r) => [v.key, ...r.filter((k) => k !== v.key)]);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const star = async (v: LibraryVoice) => {
    try {
      setFavs(await setFavorite(v.key, !favs.includes(v.key)));
    } catch (e) {
      setErr(errorText(e));
    }
  };
  const savePath = async () => {
    try {
      await api.settingsSet(LIBRARY_KEYS.path, path.trim());
      forgetLibraryCache();
      await load(true);
    } catch (e) {
      setErr(errorText(e));
    }
  };
  const sel = (k: keyof VoiceFilter, label: string, options: string[], show: (o: string) => string = cap) => (
    <label className="small">
      {label}{" "}
      <select className="input" value={(f[k] as string) ?? ""} onChange={(e) => { setF({ ...f, [k]: e.target.value || undefined }); setLimit(PAGE); }}>
        <option value="">All</option>
        {options.map((o) => (
          <option key={o} value={o}>{show(o)}</option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="vl-root" id="voice-library" ref={root}>
      <h4>Voice library</h4>
      {!open ? (
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <button className="btn btn-sm" onClick={() => setOpen(true)}>Open the voice library</button>
          <span className="muted small">Character voices, previews and favorites. Or say “open the voice library”.</span>
        </div>
      ) : (
        <>
          <p className="small">
            Main voice: <b>{current?.name ?? (prefs.speaking === "server" ? prefs.serverVoice : "not a library voice")}</b>
            {current && <span className="muted"> · {ENGINE_LABEL[current.engine]}, {speedHint(current.engine)}</span>}
            {current && isSlowEngine(current.engine) && (
              <span className="muted">
                {" "}· {prefs.fastQuick ? `quick replies use ${quick} (instant); answers read aloud use ${current.name}.` : `every reply uses ${current.name}, so short replies wait for it.`}
              </span>
            )}
          </p>
          <div className="row vl-filters" style={{ gap: 8, flexWrap: "wrap" }}>
            <input className="input" style={{ width: 200 }} value={f.q ?? ""} onChange={(e) => { setF({ ...f, q: e.target.value }); setLimit(PAGE); }} placeholder="Search voices…" aria-label="Search voices" />
            {sel("gender", "Gender", fc.genders)}
            {sel("accent", "Accent", fc.accents, (o) => o)}
            {sel("style", "Style", fc.styles)}
            {sel("engine", "Engine", fc.engines, (o) => ENGINE_LABEL[o as LibraryVoice["engine"]] ?? o)}
            <label className="row toggle small">
              <input type="checkbox" checked={!!f.favorites} onChange={(e) => setF({ ...f, favorites: e.target.checked || undefined })} />
              Favorites
            </label>
            <label className="small">
              Sort{" "}
              <select className="input" value={sort} onChange={(e) => setSort(e.target.value as "name" | "recent")}>
                <option value="name">Name</option>
                <option value="recent">Recently used</option>
              </select>
            </label>
            <button className="btn btn-sm" disabled={loading} onClick={() => void load(true)}>{loading ? "…" : "Check again"}</button>
          </div>
          {lib?.notes.map((n, i) => <p key={i} className="small tone-warn">{n}</p>)}
          {err && <p className="small tone-warn">{err}</p>}
          <p className="muted small">
            {lib ? `${shown.length} of ${voices.length} voices · ${voices.filter((v) => v.available).length} can speak now.` : "Loading…"} Kokoro is instant. Orpheus and Chatterbox sound more real but take a few seconds.
          </p>
          <div className="vs-voices vl-grid">
            {shown.slice(0, limit).map((v) => {
              const b = sourceBadge(v);
              const fav = favs.includes(v.key);
              return (
                <div key={v.key} className={"vs-voice vl-card" + (v.key === curKey ? " vl-current" : "") + (v.available ? "" : " vl-off")}>
                  <div className="row" style={{ gap: 6, alignItems: "center" }}>
                    <b className="vl-name">{v.name}</b>
                    {v.key === curKey && <span className="badge badge-live">Main</span>}
                    <span className={b.cls}>{b.text}</span>
                    <button className={"link-btn vl-star" + (fav ? " on" : "")} title={fav ? "Remove from favorites" : "Add to favorites"} aria-label={fav ? `Remove ${v.name} from favorites` : `Add ${v.name} to favorites`} aria-pressed={fav} onClick={() => void star(v)}>
                      {fav ? "★" : "☆"}
                    </button>
                  </div>
                  <p className="muted small">
                    {[cap(v.gender), v.accent, ENGINE_LABEL[v.engine], speedHint(v.engine)].filter(Boolean).join(" · ")}
                    {v.effect ? ` · effect: ${v.effect}` : ""}
                  </p>
                  {v.styles.length > 0 && (
                    <div className="chips">
                      {v.styles.map((s) => (
                        <button key={s} className="chip static" onClick={() => setF({ ...f, style: s })} title={`Show ${s} voices`}>{s}</button>
                      ))}
                    </div>
                  )}
                  {v.description && <p className="small">{v.description}</p>}
                  <p className="muted small">{v.credits}</p>
                  {v.likeness && <p className="muted small vl-likeness">{v.likeness}</p>}
                  {!v.available && <p className="small tone-warn">{v.engine === "kokoro" ? "The natural voice isn't set up yet." : `${ENGINE_LABEL[v.engine]} isn't running.`}</p>}
                  <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: "auto" }}>
                    <button className="btn btn-sm" disabled={busy !== null || (!v.available && !v.preview)} onClick={() => void preview(v)}>{busy === `p:${v.key}` ? "…" : "▶ Preview"}</button>
                    <button className="btn btn-sm btn-primary" disabled={busy !== null || v.key === curKey} onClick={() => void choose(v)}>{v.key === curKey ? "Main voice" : busy === `u:${v.key}` ? "…" : "Use as main voice"}</button>
                  </div>
                </div>
              );
            })}
          </div>
          {shown.length > limit && <button className="btn btn-sm" onClick={() => setLimit(limit + PAGE)}>Show more ({shown.length - limit} left)</button>}
          {lib && !shown.length && <p className="muted small">No voices match. Clear a filter or search for something else.</p>}
          <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            <label className="small">
              Library file{" "}
              <input className="input" style={{ width: 360 }} value={path} onChange={(e) => setPath(e.target.value)} placeholder={DEFAULT_LIBRARY_PATH} aria-label="Voice library file" />
            </label>
            <button className="btn btn-sm" onClick={() => void savePath()}>Save</button>
            <span className="muted small">{lib ? (lib.found ? `Read from ${lib.path}` : lib.libraryError ?? `No library file at ${lib.path || "the default place"} yet.`) : ""}</span>
          </div>
          <p className="muted small">The voice lab writes this file (one per computer). Designed voices are marked Original. Public-domain reader voices show their credits; they aren't meant to sound like the reader or anyone else. Omnex never offers copies of real actors or celebrities.</p>
        </>
      )}
    </div>
  );
}
