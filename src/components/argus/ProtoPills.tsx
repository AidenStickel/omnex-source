// Pill Tabs Argus hub: the protocols as big pills under the Live stage (docs/overhaul-looks/preview/r2-cs-a.js).
// A press runs the protocol (the same runner as "engage gaming protocol"); the last pill opens the Control card's
// editor, where a protocol can also be described in words. Every protocol, its steps and its editor stay in the
// Control card's "All settings".
import { useState } from "react";
import { describeStep, readBack } from "../../lib/argus/control/protocols";
import { LineIco, protoIcon } from "./LineIco";
import { useControl } from "./useControl";

type Step = Parameters<typeof describeStep>[0];
/** A step in two or three words for a pill ("GPU to games", "Neon Shift lights"); "" for ones a pill skips. */
function shortStep(s: Step): string {
  const v = s.value ?? "";
  switch (s.kind) {
    case "perf_mode": return v === "gaming" ? "GPU to games" : "GPU to the AI";
    case "rgb_effect": return `${v} lights`;
    case "rgb_color": return describeStep(s).replace("set the lights to ", "") + " lights";
    case "rgb_off": return "lights off";
    case "dnd": return v === "on" ? "Do Not Disturb" : "";
    case "quiet": return v === "on" ? "companion quiet" : "";
    case "volume": return `volume ${v}%`;
    case "media": return v === "play" ? "music on" : "music paused";
    case "open_app": return `opens ${v}`;
    case "close_app": return `closes ${v}`;
    case "open_url": return describeStep(s).replace("open ", "opens ");
    case "say": case "wait": case "rgb_brightness": case "rgb_on": case "companion_mode": return "";
    default: return describeStep(s);
  }
}

/** A short line for a pill: its first two steps that say what it does ("GPU to games, Neon Shift lights"). */
export function protoLine(steps: Step[]): string {
  const t = [...new Set(steps.map(shortStep).filter(Boolean))].slice(0, 2).join(", ");
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "No steps yet";
}

export function ProtoPills(props: { onNew: () => void; max?: number }) {
  const c = useControl();
  const [msg, setMsg] = useState("");
  const run = (name: string) => {
    setMsg(`Running ${name}…`);
    void import("../../lib/argus/control/ops").then((m) => m.runNamed(name)).then((r) => setMsg(r.say), (e) => setMsg(String(e)));
  };
  const list = c.list.slice(0, props.max ?? 4);
  return (
    <div className="agx-protos-wrap">
      <div className="agx-protos" role="group" aria-label="Protocols">
        {list.map((p) => (
          <button key={p.id} className="agx-pp" onClick={() => run(p.name)} title={`${readBack(p)} Say “engage ${p.name.toLowerCase()} protocol”.`} aria-label={`Run the ${p.name} protocol`}>
            <LineIco n={protoIcon(p.id)} />
            <b>{p.name}</b>
            <small>{protoLine(p.steps)}</small>
          </button>
        ))}
        <button className="agx-pp add" onClick={props.onNew} title="Opens Control, where you can add, edit or describe a protocol">
          <LineIco n="mic" />
          <b>New by voice</b>
          <small>Say “create a protocol called…”</small>
        </button>
      </div>
      {msg && <small className="muted agx-msg" role="status">{msg}</small>}
    </div>
  );
}
