// Tune everything (owner, 2026-12-26: "I want every single part of the companion and its systems to be fully tunable
// to however i want"): the Companion page card and its full-page panel. Search across label, help and group;
// groups that fold open (only open groups draw their rows, so 700+ items stay fast); each item's value, default and
// ↺ reset; reset per group and for everything; named presets (3 built in, save / load / delete your own); export
// and import as a JSON file. Changes show at once and are saved a moment later (tuneLive.ts). Loaded lazily.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askYes } from "../../../lib/ask";
import { cleanValue, exportTune, importTune, onTune, tuneDef, TUNABLES, tuneValues, type TuneValues } from "../../../lib/companion/tune";
import { TUNE_GROUPS, type AnyDef, type TuneGroup } from "../../../lib/companion/tuneKit";
import { BUILTIN_PRESETS, parsePresets, presetValues, withPreset, withoutPreset } from "../../../lib/companion/tunePresets";
import { loadPresetStore, previewTune, savePresetStore, saveTune, startTuneLive } from "../../../lib/companion/tuneLive";
import { fmtValue, TuneRow } from "./TuneRow";
import "./tune.css";

const SAVE_MS = 350;
const SHOW_MAX = 150;

/** The owner's values, kept in step with tune.ts (both windows' saves and loads). */
function useTuneValues(): [TuneValues, (next: TuneValues) => void] {
  const [values, setValues] = useState<TuneValues>(() => tuneValues());
  const timer = useRef(0);
  const pending = useRef<TuneValues | null>(null);
  useEffect(() => {
    startTuneLive();
    const un = onTune(() => setValues(tuneValues()));
    return () => {
      un();
      if (pending.current) void saveTune(pending.current);
      window.clearTimeout(timer.current);
    };
  }, []);
  const set = useCallback((next: TuneValues) => {
    setValues(next);
    previewTune(next);
    pending.current = next;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const p = pending.current;
      pending.current = null;
      if (p) void saveTune(p);
    }, SAVE_MS);
  }, []);
  return [values, set];
}

const valueOf = (values: TuneValues, d: AnyDef) => (values as Record<string, unknown>)[d.key] ?? d.default;

/** The card on the Companion page: how much is changed, the lyrics timing offset (the most-wanted knob) and presets. */
export function TuneShort(props: { onOpen: () => void }) {
  const [values, set] = useTuneValues();
  const changed = Object.keys(values).length;
  const off = tuneDef("lyrics.offsetMs") as AnyDef;
  const offV = Number(valueOf(values, off));
  return (
    <>
      <p className="muted small tn-short-line">{TUNABLES.length} settings for every part of him: moves, music, lyrics, lines, camera, games. {changed ? `${changed} changed.` : "All at their defaults."}</p>
      <div className="tn-short-row">
        <span>Lyrics timing</span>
        <input type="range" className="p2-range" min={-3000} max={3000} step={50} value={offV} aria-label="Lyrics timing offset" aria-valuetext={fmtValue(off, offV)} onChange={(e) => set(withValue(values, off, Number(e.target.value)))} />
        <small>{fmtValue(off, offV)}</small>
      </div>
      <div className="tn-short-row">
        <span>Preset</span>
        {BUILTIN_PRESETS.map((p) => <button key={p.name} className="btn btn-sm" title={p.help} onClick={() => void loadPreset(p.name, p.values, set)}>{p.name}</button>)}
        <button className="btn btn-sm btn-primary tn-open" onClick={props.onOpen}>Tune everything</button>
      </div>
    </>
  );
}

function withValue(values: TuneValues, d: AnyDef, v: unknown): TuneValues {
  const next = { ...values } as Record<string, unknown>;
  const c = v === undefined ? undefined : cleanValue(d, v);
  if (c === undefined) delete next[d.key];
  else next[d.key] = c;
  return next as TuneValues;
}

async function loadPreset(name: string, values: Record<string, unknown>, set: (v: TuneValues) => void) {
  if (await askYes(`Load the “${name}” preset? Every setting it doesn't name goes back to its default.`)) set(presetValues(values));
}

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function Presets(props: { values: TuneValues; set: (v: TuneValues) => void; note: (s: string) => void }) {
  const [saved, setSaved] = useState<Record<string, TuneValues>>({});
  const [pick, setPick] = useState("");
  const [name, setName] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => void loadPresetStore().then((j) => setSaved(parsePresets(j))), []);
  const store = (json: string) => (setSaved(parsePresets(json)), void savePresetStore(json));
  const builtin = BUILTIN_PRESETS.find((p) => p.name === pick);
  const mine = pick.startsWith("mine:") ? pick.slice(5) : "";
  const load = () => {
    if (builtin) void loadPreset(builtin.name, builtin.values, props.set);
    else if (mine && saved[mine]) void loadPreset(mine, saved[mine] as Record<string, unknown>, props.set);
  };
  const save = () => {
    const n = name.trim();
    if (!n) return;
    store(withPreset(saved, n, props.values));
    setPick(`mine:${n}`);
    setName("");
    props.note(`Saved “${n}”.`);
  };
  const del = async () => {
    if (mine && (await askYes(`Delete the preset “${mine}”?`))) (store(withoutPreset(saved, mine)), setPick(""));
  };
  const imp = async (f: File | undefined) => {
    if (!f) return;
    const { values, skipped } = importTune(await f.text());
    const n = Object.keys(values).length;
    if (!n) return props.note("That file has no settings Omnex knows.");
    if (await askYes(`Import ${n} setting${n === 1 ? "" : "s"}${skipped ? ` (${skipped} skipped)` : ""}? Every setting the file doesn't name goes back to its default.`)) (props.set(values), props.note(`Imported ${n}.`));
  };
  return (
    <div className="tn-presets">
      <select className="input tn-sel" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Preset">
        <option value="">Presets…</option>
        <optgroup label="Built in">{BUILTIN_PRESETS.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}</optgroup>
        {Object.keys(saved).length > 0 && <optgroup label="Mine">{Object.keys(saved).map((n) => <option key={n} value={`mine:${n}`}>{n}</option>)}</optgroup>}
      </select>
      <button className="btn btn-sm" disabled={!pick} onClick={load} title={builtin?.help}>Load</button>
      <button className="btn btn-sm" disabled={!mine} onClick={() => void del()}>Delete</button>
      <input className="input tn-pname" value={name} maxLength={40} placeholder="Name this setup" aria-label="Preset name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
      <button className="btn btn-sm" disabled={!name.trim()} onClick={save}>Save current</button>
      <span className="grow" />
      <button className="btn btn-sm" onClick={() => download("omnex-companion-tune.json", exportTune(props.values))}>Export</button>
      <button className="btn btn-sm" onClick={() => file.current?.click()}>Import</button>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => (void imp(e.target.files?.[0]), (e.target.value = ""))} />
    </div>
  );
}

/** The full panel, over the page. Esc closes it. */
export function TunePanel(props: { onClose: () => void }) {
  const [values, set] = useTuneValues();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Set<TuneGroup>>(() => new Set());
  const [more, setMore] = useState(false);
  const [msg, setMsg] = useState("");
  const vref = useRef(values);
  vref.current = values;
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [props.onClose]);
  const note = useCallback((s: string) => (setMsg(s), window.setTimeout(() => setMsg(""), 3000)), []);
  const onSet = useCallback((key: string, v: unknown) => {
    const d = tuneDef(key);
    if (d) set(withValue(vref.current, d, v));
  }, [set]);
  const groups = useMemo(() => TUNE_GROUPS.map((g) => ({ g, items: TUNABLES.filter((d) => d.group === g) })).filter((x) => x.items.length), []);
  const words = useMemo(() => q.trim().toLowerCase().split(/\s+/).filter(Boolean), [q]);
  const hits = useMemo(() => (words.length ? TUNABLES.filter((d) => words.every((w) => `${d.label} ${d.help} ${d.group} ${d.key}`.toLowerCase().includes(w))) : []), [words]);
  const isChanged = (d: AnyDef) => d.key in values;
  const changed = Object.keys(values).length;
  const resetGroup = async (g: TuneGroup, items: AnyDef[]) => {
    const n = items.filter(isChanged).length;
    if (!n || !(await askYes(`Put the ${n} changed “${g}” setting${n === 1 ? "" : "s"} back to the defaults?`))) return;
    const next = { ...values } as Record<string, unknown>;
    for (const d of items) delete next[d.key];
    set(next as TuneValues);
  };
  const resetAll = async () => {
    if (changed && (await askYes(`Put all ${changed} changed settings back to the defaults? Saved presets stay.`))) set({});
  };
  const row = (d: AnyDef) => <TuneRow key={d.key} d={d} value={valueOf(values, d)} changed={isChanged(d)} onSet={onSet} />;
  const toggle = (g: TuneGroup) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(g)) n.delete(g);
    else n.add(g);
    return n;
  });
  return (
    <div className="p2-scrim" onClick={props.onClose}>
      <aside className="tn-panel" role="dialog" aria-modal="true" aria-label="Tune everything" onClick={(e) => e.stopPropagation()}>
        <div className="tn-top">
          <b>Tune everything</b>
          <small className="muted">{TUNABLES.length} settings · {changed} changed · changes apply at once</small>
          <span className="grow" />
          {msg && <small className="tn-msg" role="status">{msg}</small>}
          <button className="btn btn-sm" disabled={!changed} onClick={() => void resetAll()}>Reset everything</button>
          <button className="btn btn-sm btn-ghost" onClick={props.onClose} aria-label="Close">✕</button>
        </div>
        <div className="tn-bar">
          <input className="input tn-search" autoFocus value={q} onChange={(e) => (setQ(e.target.value), setMore(false))} placeholder="Search: lyrics, walk speed, dance, camera, lines…" aria-label="Search settings" />
          <Presets values={values} set={set} note={note} />
        </div>
        <div className="tn-body">
          {words.length ? (
            <>
              <p className="muted small">{hits.length ? `${hits.length} match${hits.length === 1 ? "" : "es"}` : "Nothing matches. Try fewer words."}</p>
              {(more ? hits : hits.slice(0, SHOW_MAX)).map((d) => (
                <div key={d.key}><small className="tn-ingroup">{d.group}</small>{row(d)}</div>
              ))}
              {!more && hits.length > SHOW_MAX && <button className="btn btn-sm" onClick={() => setMore(true)}>Show all {hits.length}</button>}
            </>
          ) : (
            groups.map(({ g, items }) => {
              const n = items.filter(isChanged).length;
              const isOpen = open.has(g);
              return (
                <section key={g} className={`tn-group${isOpen ? " open" : ""}`}>
                  <div className="tn-gh">
                    <button className="tn-fold" aria-expanded={isOpen} onClick={() => toggle(g)}>
                      <span className="tn-chev" aria-hidden>{isOpen ? "▾" : "▸"}</span>
                      <b>{g}</b>
                      <small className="muted">{items.length}</small>
                      {n > 0 && <small className="tn-gchanged"><i className="tn-dot" />{n} changed</small>}
                    </button>
                    <button className="btn btn-sm btn-ghost" disabled={!n} onClick={() => void resetGroup(g, items)}>Reset group</button>
                  </div>
                  {isOpen && <div className="tn-rows">{items.map(row)}</div>}
                </section>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
