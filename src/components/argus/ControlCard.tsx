// Argus Control on the Companion page (owner's answers 5, 11, 7c, 12): the "Control" card (lazy, like the other
// P2 cards). The face has SignalRGB, protocol buttons and the game auto-switch; "All settings" adds the lights'
// quick buttons and voice pulse, every protocol with its editor, performance modes, and Home Assistant.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { COLORS } from "../../lib/argus/control/colors";
import { BUILTIN_EFFECTS } from "../../lib/argus/control/signalrgb";
import { controlLive } from "../../lib/argus/control/state";
import type { HaEntity } from "../../lib/argus/control/homeAssistant";
import { Check, Row, Toggle } from "../companion/HomeParts";
import { Sel } from "../companion/p2/P2Parts";
import { ProtocolsPanel } from "./ProtocolsPanel";
import { useControl, type ControlState } from "./useControl";
import "./argusControl.css";

const op = async (a: Record<string, string>) => (await import("../../lib/argus/control/ops")).controlOp(a).then((r) => r.say, (e) => String(e));

function useRgbInfo(on: boolean) {
  const [info, setInfo] = useState<{ installed: boolean; effects: string[] } | null>(null);
  useEffect(() => {
    if (!on) return;
    void invoke<{ installed: boolean; effects: string[] }>("argus_rgb_info").then((i) => {
      setInfo(i);
      if (i?.effects?.length) controlLive.effects = i.effects;
    }).catch(() => setInfo({ installed: false, effects: [] }));
  }, [on]);
  return info;
}

const QUICK: [string, string][] = [["Red", COLORS.red], ["Blue", COLORS.blue], ["Purple", COLORS.purple], ["Warm white", COLORS["warm white"]], ["Argus blue", COLORS["argus blue"]]];

function Lights(props: { c: ControlState; all?: boolean }) {
  const { s, set } = props.c;
  const info = useRgbInfo(s.rgbOn);
  const [msg, setMsg] = useState("");
  const [fx, setFx] = useState("Rainbow");
  const [bright, setBright] = useState(70);
  const say = (p: Promise<string>) => void p.then(setMsg);
  const effects = info?.effects?.length ? info.effects : BUILTIN_EFFECTS;
  return (
    <>
      <Row label="SignalRGB by voice" sub={info ? (info.installed ? "Installed on this PC" : "Not found on this PC") : undefined}><Toggle on={s.rgbOn} onChange={(v) => set("rgbOn", v)} label="SignalRGB by voice" /></Row>
      {props.all && s.rgbOn && (
        <>
          <div className="ac-chips" role="group" aria-label="Light colors">
            {QUICK.map(([n, hex]) => <button key={n} className="btn btn-sm" onClick={() => say(op({ op: "rgb_color", arg: hex }))}><i className="ac-dot" style={{ background: hex }} />{n}</button>)}
            <button className="btn btn-sm" onClick={() => say(op({ op: "rgb_off" }))}>Lights off</button>
            <button className="btn btn-sm" onClick={() => say(op({ op: "rgb_on" }))}>Lights on</button>
          </div>
          <Row label="Effect"><span className="ac-line"><Sel label="Effect" value={fx} onChange={setFx} options={effects.map((e) => [e, e] as [string, string])} /><button className="btn btn-sm" onClick={() => say(op({ op: "rgb_effect", arg: fx }))}>Use</button></span></Row>
          <Row label="Brightness" sub={`${bright}%`}><input type="range" min={0} max={100} step={5} value={bright} aria-label="Light brightness" onChange={(e) => setBright(Number(e.target.value))} onPointerUp={() => say(op({ op: "rgb_bright", arg: String(bright) }))} onKeyUp={() => say(op({ op: "rgb_bright", arg: String(bright) }))} /></Row>
          <Row label="Pulse with Argus's voice" sub="The lights' brightness follows Argus while it speaks (needs SignalRGB's API)"><Toggle on={s.rgbPulse} onChange={(v) => set("rgbPulse", v)} label="Pulse with Argus's voice" /></Row>
          {s.rgbPulse && <Row label="Lowest brightness" sub={`${s.rgbPulseFloor}%`}><input type="range" min={0} max={90} step={5} value={s.rgbPulseFloor} aria-label="Lowest brightness while pulsing" onChange={(e) => set("rgbPulseFloor", Number(e.target.value))} /></Row>}
          <Row label="API port" sub="SignalRGB → Settings → turn on its local API. Without it, colors and effects still work; brightness darkens the color."><input className="input cp-in p2-sel" type="number" min={1024} max={65535} value={s.rgbPort} aria-label="SignalRGB API port" onChange={(e) => set("rgbPort", Number(e.target.value) || 16038)} /></Row>
          <small className="muted">Say “Argus, set the lights to red”, “rainbow mode”, “dim the lights”, “lights off”.</small>
        </>
      )}
      {msg && <small className="muted ac-msg" role="status">{msg}</small>}
    </>
  );
}

function Performance(props: { c: ControlState; all?: boolean }) {
  const { s, set } = props.c;
  const [mode, setMode] = useState<string>("");
  const [scan, setScan] = useState<{ roots: string[]; running: { name: string } | null } | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (props.all) void invoke<{ mode: string }>("gpu_mode_get").then((g) => setMode(g?.mode === "game" ? "Gaming" : "AI")).catch(() => {});
  }, [props.all]);
  const sw = (m: "gaming" | "ai") => void op({ op: "perf", arg: m }).then((t) => (setMsg(t), setMode(m === "gaming" ? "Gaming" : "AI")));
  return (
    <>
      <Row label="Gaming when a game starts" sub={props.all ? "Steam, Epic, Riot, EA and GOG games; back to AI when it closes" : undefined}><Toggle on={s.autoPerf} onChange={(v) => set("autoPerf", v)} label="Switch to Gaming performance when a game starts" /></Row>
      {props.all && (
        <>
          <Row label="Performance mode" sub={mode ? `${mode} is on` : undefined}><span className="ac-line"><button className="btn btn-sm" onClick={() => sw("gaming")}>Gaming</button><button className="btn btn-sm" onClick={() => sw("ai")}>AI</button></span></Row>
          <Check on={s.autoProtocol} label="Also run the Gaming protocol when a game starts" onChange={(v) => set("autoProtocol", v)} />
          <Check on={s.unloadOllama} label="Gaming unloads the Ollama models" onChange={(v) => set("unloadOllama", v)} />
          <Check on={s.pauseVoice} label="Gaming pauses the Orpheus voice servers (Argus's voice falls back until AI mode)" onChange={(v) => set("pauseVoice", v)} />
          <label className="ac-field">More game folders (one per line)<textarea className="input cp-txt" value={s.gameFolders.join("\n")} aria-label="More game folders" onChange={(e) => set("gameFolders", e.target.value.split("\n"))} placeholder="D:\Games" /></label>
          <label className="ac-field">Never count as a game (program names)<input className="input" value={s.ignoreGames.join(", ")} aria-label="Programs that are not games" onChange={(e) => set("ignoreGames", e.target.value.split(/,\s*/))} placeholder="obs64.exe" /></label>
          <span className="ac-line"><button className="btn btn-sm" onClick={() => void invoke<{ roots: string[]; running: { name: string } | null }>("argus_game_scan", { extra: s.gameFolders, ignore: s.ignoreGames }).then(setScan).catch((e) => setMsg(String(e)))}>Check for games now</button></span>
          {scan && <small className="muted" role="status">{scan.running ? `${scan.running.name} is running.` : "No game is running."} Watching {scan.roots.length} folder{scan.roots.length === 1 ? "" : "s"}.</small>}
          <small className="muted">Say “gaming performance”, “give the graphics card back to the AI”.</small>
        </>
      )}
      {msg && <small className="muted ac-msg" role="status">{msg}</small>}
    </>
  );
}

function SmartHome(props: { c: ControlState }) {
  const { s, set } = props.c;
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [saved, setSaved] = useState(false);
  const [msg, setMsg] = useState("");
  const [devices, setDevices] = useState<HaEntity[]>([]);
  useEffect(() => {
    void invoke<{ url: string; saved: boolean }>("argus_ha_status").then((h) => (setSaved(!!h?.saved), setUrl(h?.url ?? ""))).catch(() => {});
  }, []);
  const connect = () => {
    setMsg("Checking…");
    void invoke<{ url: string; saved: boolean }>("argus_ha_connect", { url, token }).then((h) => {
      setToken("");
      setSaved(!!h?.saved);
      setMsg(h?.saved ? "Connected. The token is in Windows' credential store." : "Forgotten.");
      if (h?.saved && !s.haOn) set("haOn", true);
    }).catch((e) => setMsg(String(e)));
  };
  const find = () => void import("../../lib/argus/control/homeAssistant").then((m) => m.refreshHa((c, a) => invoke(c, a))).then((l) => (setDevices(l), setMsg(`${l.length} device${l.length === 1 ? "" : "s"}.`))).catch((e) => setMsg(String(e)));
  return (
    <>
      <p className="muted small">Not tested yet with a real hub. Lights, switches, fans, scenes, TVs and speakers only; locks, garage doors and alarms are left out.</p>
      <Row label="Home Assistant by voice"><Toggle on={s.haOn} onChange={(v) => set("haOn", v)} label="Home Assistant by voice" /></Row>
      <label className="ac-field">Hub address<input className="input" value={url} aria-label="Home Assistant address" placeholder="http://homeassistant.local:8123" onChange={(e) => setUrl(e.target.value)} /></label>
      <label className="ac-field">Long-lived access token<input className="input" type="password" autoComplete="off" value={token} aria-label="Home Assistant token" placeholder={saved ? "Saved (enter a new one to replace it)" : "From your profile in Home Assistant"} onChange={(e) => setToken(e.target.value)} /></label>
      <span className="ac-line">
        <button className="btn btn-sm btn-primary" disabled={!url.trim() || !token.trim()} onClick={connect}>Connect</button>
        {saved && <button className="btn btn-sm" onClick={find}>Find devices</button>}
        {saved && <button className="btn btn-sm btn-ghost" onClick={() => (setToken(""), void invoke("argus_ha_connect", { url: "", token: "" }).then(() => (setSaved(false), setMsg("Forgotten."))).catch((e) => setMsg(String(e))))}>Forget</button>}
      </span>
      {devices.length > 0 && <ul className="ac-devs">{devices.slice(0, 40).map((d) => <li key={d.id}>{d.name} <small className="muted">{d.domain.replace("_", " ")} · {d.state}</small></li>)}</ul>}
      {msg && <small className="muted ac-msg" role="status">{msg}</small>}
      <small className="muted">Say “turn on the desk lamp”, “pause the living room TV”, “set the TV volume to 20”.</small>
    </>
  );
}

/** The card face. */
export function ControlShort() {
  const c = useControl();
  return (
    <>
      <Lights c={c} />
      <ProtocolsPanel c={c} compact />
      <Performance c={c} />
    </>
  );
}

/** "All settings". */
export function ControlFull() {
  const c = useControl();
  return (
    <div className="ac-full">
      <h4>Lights (SignalRGB)</h4>
      <Lights c={c} all />
      <h4>Protocols</h4>
      <ProtocolsPanel c={c} />
      <Row label="Dramatic protocols" sub="“Initiating House Party protocol, sir.”, a HUD card that ticks off each step, and a light accent"><Toggle on={c.s.dramatic} onChange={(v) => c.set("dramatic", v)} label="Dramatic protocols" /></Row>
      {c.s.dramatic && <Check on={c.s.protoSound} label="Play a short sound when a protocol starts" onChange={(v) => c.set("protoSound", v)} />}
      <Row label="Understanding new protocols" sub="Built-in rules first; this AI only for the parts they don't know"><Sel label="AI for new protocols" value={c.s.parseModel} onChange={(v) => c.set("parseModel", v)} options={[["quality", "Best (qwen4)"], ["fast", "Fastest (qwen3 1.7b)"], ["auto", "Voice control's home AI"]]} /></Row>
      <h4>Performance</h4>
      <Performance c={c} all />
      <h4>Smart home</h4>
      <SmartHome c={c} />
    </div>
  );
}
