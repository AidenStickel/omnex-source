// Settings → Gloves (spec docs/superpowers/specs/2026-12-27-gloves.md): found and paired DIY smart gloves, live
// finger bars, battery and signal, Calibrate, a buzz test, Unpair, Gloves over Wi-Fi and "Simulate a glove" for
// testing without hardware. Loaded on demand (start-up budget). Rust: src-tauri/src/gloves; logic: src/lib/gloves.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api, errorText } from "../../lib/api";
import { decodeCalib, FINGER_NAMES, type Calib } from "../../lib/gloves/calib";
import { GloveReader } from "../../lib/gloves/fusion";
import { CALIBRATE_EVENT, CALIBRATE_KEY, FRAME_EVENT, framesOf, KEYS, LIST_EVENT, PORT, signalText, type GloveFrame, type GloveInfo, type GloveStatus } from "../../lib/gloves/protocol";

const GloveCalibrate = lazy(() => import("./GloveCalibrate"));

const handName = (h: string) => (h === "L" ? "Left glove" : "Right glove");
const label = (g: GloveInfo) => (g.sim ? `Simulated ${handName(g.hand).toLowerCase()}` : g.name || g.id);

export default function GlovesCard(props: { calibrateSpeed?: number }) {
  const [st, setSt] = useState<GloveStatus | null>(null);
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [frames, setFrames] = useState<Record<string, GloveFrame>>({});
  const [cal, setCal] = useState<GloveInfo | null>(null);
  const [msg, setMsg] = useState("");
  const latest = useRef<Record<string, GloveFrame>>({});
  const readers = useRef<Record<string, GloveReader>>({});
  const subs = useRef(new Set<(f: GloveFrame) => void>());
  const pendingCal = useRef<string | null>(null);

  useEffect(() => {
    let timer = 0;
    void invoke<GloveStatus>("gloves_status").then(setSt).catch((e) => setMsg(errorText(e)));
    void api.settingsAll().then(setRaw).catch(() => {});
    const unList = listen<GloveStatus>(LIST_EVENT, (e) => setSt(e.payload));
    // Live bars: every frame goes to calibration at once; the bars redraw at most 10 times a second.
    const unFrames = listen(FRAME_EVENT, (e) => {
      for (const f of framesOf(e.payload)) {
        latest.current[f.id] = f;
        subs.current.forEach((s) => s(f));
      }
      if (!timer) timer = window.setTimeout(() => ((timer = 0), setFrames({ ...latest.current })), 100);
    });
    const want = (hand: string) => (pendingCal.current = hand || "any");
    try {
      const asked = localStorage.getItem(CALIBRATE_KEY);
      if (asked) (localStorage.removeItem(CALIBRATE_KEY), want(asked === "any" ? "" : asked));
    } catch {
      /* no storage */
    }
    const onAsk = (e: Event) => want(String((e as CustomEvent).detail ?? ""));
    window.addEventListener(CALIBRATE_EVENT, onAsk);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(CALIBRATE_EVENT, onAsk);
      void unList.then((f) => f());
      void unFrames.then((f) => f());
    };
  }, []);

  // "Calibrate my gloves": start on the first usable glove of the asked hand once the list has one.
  useEffect(() => {
    const want = pendingCal.current;
    if (!want || !st || cal) return;
    const g = st.gloves.find((x) => x.paired && (want === "any" || x.hand === want));
    if (g) (pendingCal.current = null), setCal(g);
    else if (st.gloves.length || st.listening) setMsg("Pair a glove first, then say “calibrate my gloves” again (or press Calibrate).");
  }, [st, cal]);

  const set = async (p: { on?: boolean; wifi?: boolean; sim?: boolean }) => {
    try {
      setSt(await invoke<GloveStatus>("gloves_set", p));
    } catch (e) {
      setMsg(errorText(e));
    }
  };
  const save = async (key: string, value: string) => {
    setRaw((r) => ({ ...r, [key]: value }));
    await api.settingsSet(key, value).catch((e) => setMsg(errorText(e)));
    void import("../../lib/gloves/runtime").then((m) => m.reloadGloveSettings()).catch(() => {});
  };
  const pair = async (g: GloveInfo, on: boolean) => {
    try {
      setSt(await invoke<GloveStatus>(on ? "gloves_pair" : "gloves_unpair", on ? { id: g.id, name: handName(g.hand) } : { id: g.id }));
      setMsg(on ? `Paired ${g.name || g.id}. It should buzz once.` : `Unpaired ${g.name || g.id}. It can't control this PC now.`);
    } catch (e) {
      setMsg(errorText(e));
    }
  };
  const test = async (g: GloveInfo) => {
    const n = await invoke<number>("gloves_buzz", { target: g.id, ms: 200, strength: 0.9 }).catch((e) => (setMsg(errorText(e)), -1));
    if (n === 0) setMsg(`${label(g)} didn't get the buzz. Is it on and sending?`);
    else if (n > 0) setMsg(`Buzz sent to ${label(g)}.`);
  };
  const saveCal = async (g: GloveInfo, c: Calib) => {
    await save(KEYS.calib(g.id), JSON.stringify(c));
    void invoke("gloves_buzz", { target: g.id, pattern: "ok" }).catch(() => {});
    setCal(null);
    setMsg(`Saved the calibration for ${label(g)}.`);
  };
  const subscribe = useCallback((id: string) => (f: (fr: GloveFrame) => void) => {
    const s = (fr: GloveFrame) => fr.id === id && f(fr);
    subs.current.add(s);
    return () => void subs.current.delete(s);
  }, []);

  const flag = (k: string, d: boolean) => (raw[k] === undefined ? d : raw[k] === "1");
  const on = st?.on ?? true;
  const where = !st ? "Checking…" : st.error ? st.error : !st.on ? "Gloves are off." : st.wifi ? `Listening on your network (port ${PORT}).` : `Listening on this PC only (port ${PORT}). Turn on Gloves over Wi-Fi for real gloves.`;

  return (
    <div className="card">
      <h3>Smart gloves</h3>
      <p className="muted small">DIY gloves tell Omnex what your fingers do; the camera still tracks where your hands are. Build guide: Omnex Smart Glove Guide (PDF).</p>
      <label className="row toggle">
        <input type="checkbox" checked={on} onChange={(e) => void set({ on: e.target.checked })} />
        Use smart gloves
      </label>
      <label className="row toggle" style={{ marginLeft: 18 }}>
        <input type="checkbox" checked={!!st?.wifi} disabled={!on} onChange={(e) => void set({ wifi: e.target.checked })} />
        Gloves over Wi-Fi
        <span className="muted small"> Listens on your home network. Windows may ask once to allow Omnex through the firewall: allow Private networks only.</span>
      </label>
      <label className="row toggle" style={{ marginLeft: 18 }}>
        <input type="checkbox" checked={!!st?.sim} disabled={!on} onChange={(e) => void set({ sim: e.target.checked })} />
        Simulate a glove
        <span className="muted small"> Two pretend gloves that open, pinch and make a fist, for testing without hardware.</span>
      </label>
      <label className="row toggle" style={{ marginLeft: 18 }}>
        <input type="checkbox" checked={flag(KEYS.use, true)} disabled={!on} onChange={(e) => void save(KEYS.use, e.target.checked ? "1" : "0")} />
        Use glove fingers for gestures and the mouse
      </label>
      <label className="row toggle" style={{ marginLeft: 18 }}>
        <input type="checkbox" checked={flag(KEYS.haptics, true)} disabled={!on} onChange={(e) => void save(KEYS.haptics, e.target.checked ? "1" : "0")} />
        Buzz on grab, click and drop
      </label>
      <label className="row toggle" style={{ marginLeft: 18 }}>
        <input type="checkbox" checked={flag(KEYS.swap, false)} disabled={!on} onChange={(e) => void save(KEYS.swap, e.target.checked ? "1" : "0")} />
        Swap left and right
        <span className="muted small"> Turn on if your left glove moves your right hand on screen.</span>
      </label>
      <p className="small">{where}</p>
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
      {cal ? (
        <Suspense fallback={<p className="muted small">Loading calibration…</p>}>
          <GloveCalibrate id={cal.id} label={label(cal)} subscribe={subscribe(cal.id)} onSave={(c) => saveCal(cal, c)} onCancel={() => setCal(null)} speed={props.calibrateSpeed} />
        </Suspense>
      ) : null}
      <h3>Gloves</h3>
      {!st?.gloves.length ? (
        <p className="muted small">No gloves found yet. Turn a glove on (or Simulate a glove). Gloves on your network need Gloves over Wi-Fi.</p>
      ) : (
        st.gloves.map((g) => {
          const f = frames[g.id];
          const live = (g.paired || g.sim) && f;
          const fingers = live ? (readers.current[g.id] ??= new GloveReader()).update(f.fingers, f.touch, decodeCalib(raw[KEYS.calib(g.id)])) : null;
          return (
            <div key={g.id} className="card" style={{ marginTop: 6 }}>
              <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                <span>
                  <b>{label(g)}</b> <span className="muted small">{handName(g.hand)} · {g.sim ? "Simulated" : g.paired ? "Paired" : "Found, not paired"}</span>
                </span>
                <span className="small">
                  {g.battery != null ? `Battery ${g.battery}% · ` : ""}
                  {signalText(g)}
                </span>
              </div>
              {fingers && (
                <div className="row" style={{ gap: 6, alignItems: "flex-end", margin: "6px 0" }} aria-label={`${label(g)} fingers`}>
                  {fingers.curl.map((c, i) => (
                    <div key={i} title={`${FINGER_NAMES[i]} ${Math.round(c * 100)}%`} style={{ width: 22, textAlign: "center" }}>
                      <div style={{ height: 40, background: "var(--panel-2, #2a2e37)", borderRadius: 3, position: "relative", overflow: "hidden" }}>
                        <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: `${Math.round(c * 100)}%`, background: "var(--accent, #5b8def)" }} />
                      </div>
                      <span className="small muted">{FINGER_NAMES[i][0].toUpperCase()}</span>
                    </div>
                  ))}
                  <span className="small" style={{ marginLeft: 8 }}>
                    {fingers.fist ? "Fist" : fingers.pinch.some(Boolean) ? `Pinch (${FINGER_NAMES[fingers.pinch.indexOf(true) + 1]})` : fingers.open ? "Open" : "Relaxed"}
                  </span>
                </div>
              )}
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {!g.paired && !g.sim && (
                  <button className="btn btn-sm btn-primary" onClick={() => void pair(g, true)}>
                    Pair
                  </button>
                )}
                {(g.paired || g.sim) && (
                  <>
                    <button className="btn btn-sm" disabled={!!cal} onClick={() => setCal(g)}>
                      Calibrate
                    </button>
                    <button className="btn btn-sm" onClick={() => void test(g)}>
                      Test buzz
                    </button>
                  </>
                )}
                {g.paired && !g.sim && (
                  <button className="btn btn-sm" onClick={() => void pair(g, false)}>
                    Unpair
                  </button>
                )}
              </div>
              {g.sim && st.simBuzz ? <p className="muted small">The simulated gloves last felt: {st.simBuzz}</p> : null}
            </div>
          );
        })
      )}
      <p className="muted small">Only paired gloves can control this PC. Say “calibrate my gloves” to calibrate by voice.</p>
    </div>
  );
}
