// Companion page P2: the "Desktop and screen" card (owner's answers 4 and 6, 2026-12-26). Climb on windows (off / the
// window you use / any window), several screens (follow me / all screens / this screen only), screen awareness (off /
// app reactions only / reactions + help on ask) with what "what's this?" reads, your own app list (program → kind,
// before the built-in one) and "never react to these apps". Loaded only when the Companion page shows (lazy).
import { useState } from "react";
import { appKind, exeName, formatAppMap, KIND_LABELS, parseAppMap, parseNever, type AppKind, type AppRow } from "../../../lib/companion/appKinds";
import { screenFlags } from "../../../lib/companion/screenHelp";
import type { ClimbOn, CompanionSettings, ScreenAware, ScreenMode } from "../../../lib/companion/settings";
import { Options, Row, Seg, Toggle, type SetFn } from "../HomeParts";
import { Sel } from "./P2Parts";

const CLIMB: [ClimbOn, string, string?][] = [["off", "Off"], ["active", "The window I'm using", "Stands on its title bar and rides it when you drag it"], ["any", "Any window"]];
const SCREENS: [ScreenMode, string, string?][] = [["follow", "Follow me", "Goes to the screen with your mouse, or the window you use"], ["all", "All screens", "Wanders across every screen"], ["stay", "This screen only"]];
const AWARE: [ScreenAware, string, string?][] = [
  ["off", "Off"],
  ["react", "App reactions only", "Reacts to the app in front; never reads the screen"],
  ["help", "Reactions + help on ask", "Also reads your screen with the local AI when you ask “what's this?”"],
];
const short = (o: [string, string, string?][]) => o.map(([v, t]) => [v, t] as [string, string]);

/** Saves the setting and, for screen awareness, the main window's phrase flag at once. */
function useSet(set: SetFn): SetFn {
  return (k, v) => {
    if (k === "screenAware") screenFlags.help = v === "help";
    set(k, v);
  };
}

export function DesktopShort(props: { s: CompanionSettings; set: SetFn }) {
  const { s } = props;
  const set = useSet(props.set);
  return (
    <>
      <Row label="Climb on windows"><Sel label="Climb on windows" value={s.climbOn} onChange={(v) => set("climbOn", v as ClimbOn)} options={short(CLIMB)} /></Row>
      <Row label="Screens"><Sel label="Screens" value={s.screens} onChange={(v) => set("screens", v as ScreenMode)} options={short(SCREENS)} /></Row>
      <Row label="Screen awareness"><Sel label="Screen awareness" value={s.screenAware} onChange={(v) => set("screenAware", v as ScreenAware)} options={short(AWARE)} /></Row>
      <small className="muted">Say “what's this?” or “explain this error”. Screenshots stay on this PC and are never saved.</small>
    </>
  );
}

/** One row of your own app list. */
function AppLine(props: { row: AppRow; onChange: (r: AppRow) => void; onRemove: () => void }) {
  const { row } = props;
  return (
    <div className="cp-r p2-app" role="listitem" aria-label={`App ${row.exe || "new"}`}>
      <input className="input cp-in p2-sel" value={row.exe} placeholder="program (e.g. obs64)" aria-label="Program name" onChange={(e) => props.onChange({ ...row, exe: e.target.value })} />
      <span className="cp-btns">
        <Sel label={`Kind of ${row.exe || "app"}`} value={row.kind} onChange={(v) => props.onChange({ ...row, kind: v as AppKind })} options={KIND_LABELS} />
        <button className="btn btn-sm btn-ghost" onClick={props.onRemove} aria-label={`Remove ${row.exe || "app"}`}>Remove</button>
      </span>
    </div>
  );
}

function AppList(props: { s: CompanionSettings; set: SetFn }) {
  // Rows being typed may be half done ("", or no kind yet): kept here, saved as "program = kind" lines.
  const [rows, setRows] = useState<AppRow[]>(() => parseAppMap(props.s.appMap));
  const [probe, setProbe] = useState("");
  const save = (next: AppRow[]) => {
    setRows(next);
    props.set("appMap", formatAppMap(next.map((r) => ({ ...r, exe: exeName(r.exe) })).filter((r) => r.exe)));
  };
  const mine = parseAppMap(props.s.appMap);
  const probeKind = probe.trim() ? appKind(probe, "", mine) : null;
  return (
    <>
      <p className="muted small">Your list comes before the built-in one. The program name is the file name without “.exe”.</p>
      <div role="list" aria-label="Your apps">
        {rows.map((r, i) => (
          <AppLine key={i} row={r} onChange={(n) => save(rows.map((x, j) => (j === i ? n : x)))} onRemove={() => save(rows.filter((_, j) => j !== i))} />
        ))}
      </div>
      <button className="btn btn-sm" onClick={() => setRows([...rows, { exe: "", kind: "game" }])}>Add an app</button>
      <Row label="Check a program" sub={probeKind ? `${probe.trim()} counts as: ${KIND_LABELS.find(([k]) => k === probeKind)?.[1]}` : "Type a program name to see its kind"}>
        <input className="input cp-in p2-sel" value={probe} onChange={(e) => setProbe(e.target.value)} placeholder="e.g. spotify" aria-label="Check a program" />
      </Row>
    </>
  );
}

function NeverList(props: { s: CompanionSettings; set: SetFn }) {
  const [add, setAdd] = useState("");
  const list = parseNever(props.s.appNever);
  const put = (next: string[]) => props.set("appNever", next.join("\n"));
  return (
    <>
      <div className="cp-btns" role="list" aria-label="Never react to">
        {list.length ? list.map((n) => (
          <span key={n} role="listitem" className="chip">
            {n} <button className="link-btn" onClick={() => put(list.filter((x) => x !== n))} aria-label={`Stop ignoring ${n}`}>✕</button>
          </span>
        )) : <small className="muted">None yet</small>}
      </div>
      <form className="cp-r" onSubmit={(e) => { e.preventDefault(); if (exeName(add)) put([...list, exeName(add)]); setAdd(""); }}>
        <input className="input cp-in p2-sel" value={add} onChange={(e) => setAdd(e.target.value)} placeholder="program (e.g. teams)" aria-label="Never react to this program" />
        <button className="btn btn-sm" type="submit">Add</button>
      </form>
    </>
  );
}

export function DesktopFull(props: { s: CompanionSettings; set: SetFn }) {
  const { s } = props;
  const set = useSet(props.set);
  return (
    <div className="cp-col">
      <h4>Windows</h4>
      <Options label="Climb on windows" value={s.climbOn} onChange={(v) => set("climbOn", v)} options={CLIMB} />
      <p className="muted small">He climbs up, stands on the title bar and rides it when you drag the window; when it closes or minimizes he drops softly to the next window or the taskbar. Never over a full-screen game or video. How often: Tune everything, Desk and windows.</p>
      <Row label="Push small windows" sub="A few pixels now and then; never the one you're typing in">
        <Toggle on={s.pushWindows} onChange={(v) => set("pushWindows", v)} label="Push small windows" />
      </Row>
      <h4>Screens</h4>
      <Options label="Screens" value={s.screens} onChange={(v) => set("screens", v)} options={SCREENS} />
      {s.screens === "stay" && (
        <Row label="Which screen">
          <select className="input cp-in" value={s.screenPick} onChange={(e) => set("screenPick", Number(e.target.value))} aria-label="Which screen">
            <option value={-1}>The one he's on</option>
            {[0, 1, 2, 3].map((i) => <option key={i} value={i}>Screen {i + 1}</option>)}
          </select>
        </Row>
      )}
      <p className="muted small">Screens side by side: he walks across (a little hop when one is higher). A gap or a screen above: he pops over.</p>
      <h4>Screen awareness</h4>
      <Options label="Screen awareness" value={s.screenAware} onChange={(v) => set("screenAware", v)} options={AWARE} />
      {s.screenAware === "help" && (
        <Row label="“What's this?” reads" sub="The local vision model in Settings, Local AI. Never uploaded, never saved.">
          <Seg label="What's this reads" value={s.screenScope} onChange={(v) => set("screenScope", v)} options={[["window", "The window in front"], ["screen", "The whole screen"]]} />
        </Row>
      )}
      <p className="muted small">Games: a cheer, then he goes quiet. Videos: he sits and watches, and dozes off in a long one. How much he says follows “How much it talks”.</p>
      <h4>Your apps</h4>
      <AppList s={s} set={set} />
      <h4>Never react to</h4>
      <NeverList s={s} set={set} />
    </div>
  );
}
