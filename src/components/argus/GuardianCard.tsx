// Companion page: the Argus Guardian card (spec 2026-12-27-argus-jarvis.md, answers 7a, 7b, 12, 17). The face shows
// the PC line, graphics-memory hogs with a Close button (asks first unless the program is on your allow list) and
// the four switches; "All settings" (GuardianFull.tsx) has the limits, the allow list, security, away and the log.
// Loaded lazily with the Companion page.
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { askYes } from "../../lib/ask";
import { guardianApi } from "../../lib/argus/guardian/api";
import { findHogs, gb, shown } from "../../lib/argus/guardian/rules";
import { decodeGuardian, encodeGuardian, GUARDIAN_CHANGED, GUARDIAN_DEFAULTS, guardianKey, progKey, proactivityOf, type GuardianCfg, type Proactivity } from "../../lib/argus/guardian/settings";
import { pcLine } from "../../lib/argus/guardian/summary";
import type { Health, Hog } from "../../lib/argus/guardian/types";
import { Check, Row, Toggle } from "../companion/HomeParts";

export type GSet = <K extends keyof GuardianCfg>(k: K, v: GuardianCfg[K]) => void;

/** The Guardian's settings, saved as raw `device.guardian.*` keys; the watch reloads on GUARDIAN_CHANGED. */
export function useGuardian(): { cfg: GuardianCfg; pro: Proactivity; set: GSet } {
  const [cfg, setCfg] = useState<GuardianCfg>(GUARDIAN_DEFAULTS);
  const [pro, setPro] = useState<Proactivity>("matters");
  useEffect(() => {
    let live = true;
    void api.settingsAll().then((raw) => {
      if (!live) return;
      setCfg(decodeGuardian(raw));
      setPro(proactivityOf(raw));
    }).catch(() => {});
    return () => void (live = false);
  }, []);
  const set: GSet = useCallback((k, v) => {
    setCfg((c) => ({ ...c, [k]: v }));
    void api.settingsSet(guardianKey(k), encodeGuardian(v)).then(() => window.dispatchEvent(new Event(GUARDIAN_CHANGED))).catch(() => {});
  }, []);
  return { cfg, pro, set };
}

/** A fresh snapshot every 10 s while the card shows. */
export function useHealth(): [Health | null, () => void] {
  const [h, setH] = useState<Health | null>(null);
  const read = useCallback(() => void guardianApi.health().then(setH).catch(() => {}), []);
  useEffect(() => {
    read();
    const t = window.setInterval(read, 10_000);
    return () => window.clearInterval(t);
  }, [read]);
  return [h, read];
}

/** Closes a hog: at once when it's on the allow list, else after "Close …?" is answered yes. */
export async function closeHog(p: Hog): Promise<string> {
  if (!p.allowed && !(await askYes(`Close ${shown(p.name)}? It holds ${gb(p.mb)} GB of graphics memory. Anything unsaved in it may be lost.`))) return "";
  return guardianApi.close(p.pid, p.name, true).catch((e) => `Couldn't close ${shown(p.name)}: ${String(e)}`);
}

export function Hogs(props: { h: Health | null; cfg: GuardianCfg; set?: GSet; onDone: () => void }) {
  const [msg, setMsg] = useState("");
  const hogs = props.h ? findHogs(props.h, props.cfg) : [];
  if (!hogs.length) return <p className="muted small">{props.h ? "Nothing is hogging the graphics card." : "Reading…"}{msg ? ` ${msg}` : ""}</p>;
  return (
    <div className="g-hogs">
      {hogs.map((p) => (
        <Row key={p.pid} label={shown(p.name)} sub={`${gb(p.mb)} GB of graphics memory${p.allowed ? " · may close without asking" : ""}`}>
          <span>
            <button className="btn btn-sm" onClick={() => void closeHog(p).then((m) => (setMsg(m), props.onDone()))}>Close</button>
            {props.set && !p.allowed && <button className="btn btn-sm btn-ghost" onClick={() => props.set?.("allowClose", [...props.cfg.allowClose, progKey(p.name)])}>Always allow</button>}
          </span>
        </Row>
      ))}
      {msg && <p className="muted small" role="status">{msg}</p>}
    </div>
  );
}

const PRO: Record<Proactivity, string> = { matters: "speaks up when it matters", very: "very proactive", asked: "only when asked" };

export function GuardianShort() {
  const { cfg, pro, set } = useGuardian();
  const [h, read] = useHealth();
  return (
    <>
      <Row label="Guardian" sub={cfg.on ? `Argus ${PRO[pro]}` : "Off"}><Toggle on={cfg.on} onChange={(v) => set("on", v)} label="Guardian" /></Row>
      <p className="small g-pc">{h ? pcLine(h) : "Reading the PC…"}</p>
      <Hogs h={h} cfg={cfg} onDone={read} />
      <div className="g-checks">
        <Check on={cfg.health} label="Health" onChange={(v) => set("health", v)} />
        <Check on={cfg.security} label="Security" onChange={(v) => set("security", v)} />
        <Check on={cfg.away} label="Brief me when I'm back" onChange={(v) => set("away", v)} />
        <Check on={cfg.gaming} label="Watch games" onChange={(v) => set("gaming", v)} />
      </div>
    </>
  );
}
