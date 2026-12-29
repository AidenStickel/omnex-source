// Companion page: the "Argus mind" card (spec 2026-12-27-argus-jarvis.md, part 5). The face shows memory, the
// self-improvement mode and what waits for the owner; the full view has tabs for Memory (search, view, delete by
// item / day / all), Inbox (email, Discord and texts, calendar; every send waits for an OK), Work (research reports,
// "build me", fix plans, new skills) and Settings. Lazy: loaded only when the Companion page shows the card.
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { MIND_DEFAULTS, type MindSettings } from "../../../lib/argus/mind/settings";
import { loadMind, MIND_CHANGED, setMind } from "../../../lib/argus/mind/api";
import { MIND_STATE, mind } from "../../../lib/argus/mind/state";
import { MODE_LABEL } from "../../../lib/argus/mind/improve";
import { Row, Toggle } from "../../companion/HomeParts";
import { Sel } from "../../companion/p2/P2Parts";
import "./mind.css";

const MindMemory = lazy(() => import("./MindMemory").then((m) => ({ default: m.MindMemory })));
const MindInbox = lazy(() => import("./MindInbox").then((m) => ({ default: m.MindInbox })));
const MindWork = lazy(() => import("./MindWork").then((m) => ({ default: m.MindWork })));

export type MindSet = <K extends keyof MindSettings>(k: K, v: MindSettings[K]) => void;

/** The settings, kept fresh when voice or another view changes them. */
export function useMind(): [MindSettings, MindSet] {
  const [s, setS] = useState<MindSettings>(MIND_DEFAULTS);
  useEffect(() => {
    let live = true;
    const load = () => void loadMind(true).then((r) => live && setS(r.s)).catch(() => {});
    load();
    window.addEventListener(MIND_CHANGED, load);
    return () => {
      live = false;
      window.removeEventListener(MIND_CHANGED, load);
    };
  }, []);
  const set = useCallback<MindSet>((k, v) => {
    setS((o) => ({ ...o, [k]: v }));
    void setMind(k, v).catch(() => {});
  }, []);
  return [s, set];
}

export function useMindState() {
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    window.addEventListener(MIND_STATE, f);
    return () => window.removeEventListener(MIND_STATE, f);
  }, []);
  return mind;
}

const IMPROVE: [MindSettings["selfImprove"], string][] = (["overnight", "auto", "asked"] as const).map((k) => [k, MODE_LABEL[k]]);
const CLOUD: [MindSettings["cloud"], string][] = [["hard", "Local first, cloud for hard ones"], ["never", "Never the cloud"], ["ask", "Ask me first"]];

export function MindShort(props: { onMore: () => void }) {
  const [s, set] = useMind();
  const st = useMindState();
  const waiting = (st.draft ? 1 : 0) + (st.fix ? 1 : 0);
  return (
    <>
      <Row label="Remember conversations" sub="Searchable, on this PC"><Toggle on={s.memory} onChange={(v) => set("memory", v)} label="Remember conversations" /></Row>
      <Row label="Hard questions"><Sel label="Hard questions" value={s.cloud} onChange={(v) => set("cloud", v)} options={CLOUD} /></Row>
      <Row label="Self-improvement"><Sel label="Self-improvement" value={s.selfImprove} onChange={(v) => set("selfImprove", v)} options={IMPROVE} /></Row>
      <button className="btn btn-sm" onClick={props.onMore}>{waiting ? `${waiting} waiting for you · Open` : "Memory, inbox, research…"}</button>
    </>
  );
}

type Tab = "memory" | "inbox" | "work" | "settings";

export function MindFull() {
  const [tab, setTab] = useState<Tab>("memory");
  const [s, set] = useMind();
  return (
    <div className="mind">
      <div className="seg" role="tablist" aria-label="Argus mind">
        {([["memory", "Memory"], ["inbox", "Inbox"], ["work", "Research and build"], ["settings", "Settings"]] as [Tab, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={"btn btn-sm" + (tab === k ? " btn-primary" : "")} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      <Suspense fallback={<p className="muted small">Loading…</p>}>
        {tab === "memory" && <MindMemory s={s} set={set} />}
        {tab === "inbox" && <MindInbox s={s} set={set} />}
        {tab === "work" && <MindWork s={s} />}
        {tab === "settings" && <MindSettingsView s={s} set={set} />}
      </Suspense>
    </div>
  );
}

function MindSettingsView({ s, set }: { s: MindSettings; set: MindSet }) {
  const text = (k: "localModel" | "quickModel" | "cloudModel" | "city" | "projectsDir", label: string, ph: string) => (
    <Row label={label}><TextIn key={`${k}:${s[k]}`} label={label} value={s[k]} ph={ph} onSave={(v) => set(k, v.trim())} /></Row>
  );
  return (
    <>
      <h4>Thinking</h4>
      <Row label="Hard questions" sub="Argus says “I asked Claude for that”"><Sel label="Hard questions" value={s.cloud} onChange={(v) => set("cloud", v)} options={CLOUD} /></Row>
      {text("localModel", "Local model", MIND_DEFAULTS.localModel)}
      {text("quickModel", "Quick model", MIND_DEFAULTS.quickModel)}
      {text("cloudModel", "Cloud model (plan sign-in)", MIND_DEFAULTS.cloudModel)}
      <p className="muted small">Models are “provider::model”. Measured on this PC: qwen4:35b-a3b at 14.2 tokens a second with 10/10 logic for reasoning and reports; qwen3:4b at 66.7 tokens a second with 10/10 logic for quick sorting (qwen3:1.7b: 131.8, 8/10). The cloud uses your Claude or ChatGPT plan sign-in, never an API key.</p>
      <h4>Memory</h4>
      <Row label="Remember conversations"><Toggle on={s.memory} onChange={(v) => set("memory", v)} label="Remember conversations" /></Row>
      <Row label="Search by meaning" sub="Uses the embedding model from Knowledge"><Sel label="Search by meaning" value={s.embed} onChange={(v) => set("embed", v)} options={[["auto", "When a model is set"], ["on", "On"], ["off", "Off"]]} /></Row>
      <h4>Live answers</h4>
      <Row label="Weather, news, scores"><Toggle on={s.live} onChange={(v) => set("live", v)} label="Live answers" /></Row>
      {text("city", "Weather city", "Say “my city is …”")}
      <Row label="Units"><Sel label="Units" value={s.units} onChange={(v) => set("units", v)} options={[["us", "°F, mph"], ["metric", "°C, km/h"]]} /></Row>
      <Row label="News from"><Sel label="News from" value={s.news} onChange={(v) => set("news", v)} options={[["bbc", "BBC"], ["npr", "NPR"], ["google", "Google News"]]} /></Row>
      <h4>Building</h4>
      {text("projectsDir", "Project folder", "Documents\\Omnex Projects")}
      <Row label="Coding agent"><Sel label="Coding agent" value={s.buildAgent} onChange={(v) => set("buildAgent", v)} options={[["claude", "Claude Code"], ["codex", "Codex"]]} /></Row>
      <Row label="Edits"><Sel label="Edits" value={s.buildMode} onChange={(v) => set("buildMode", v)} options={[["acceptEdits", "Accept edits"], ["ask", "Ask first"], ["plan", "Plan first"]]} /></Row>
      <h4>Growing</h4>
      <Row label="Self-improvement"><Sel label="Self-improvement" value={s.selfImprove} onChange={(v) => set("selfImprove", v)} options={IMPROVE} /></Row>
      <Row label="Make its own skills" sub="Drafted, tested, then your OK"><Toggle on={s.ownSkills} onChange={(v) => set("ownSkills", v)} label="Make its own skills" /></Row>
      <p className="muted small">Overnight: while the PC is idle at night (never in Game mode), Argus turns things it couldn't do into new skills and tests them; new skills wait for your OK. Fully automatic: a skill that passes its test turns on by itself (never trusted, never with risky tools). Only when I ask: say “improve yourself”.</p>
    </>
  );
}

/** A text setting saved when you leave the box or press Enter (half-typed values never reach the settings). */
function TextIn(p: { label: string; value: string; ph: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(p.value);
  const save = () => v !== p.value && p.onSave(v);
  return <input className="input cp-in p2-sel" aria-label={p.label} value={v} placeholder={p.ph} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} />;
}
