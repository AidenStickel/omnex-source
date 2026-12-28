// Autonomy page: the "Floating widget" switch (device.auto.widget, default on). It opens or closes the floating
// Automation widget (src-tauri/src/auto/widget.rs) and follows the widget's own Hide button and voice ("hide the
// automation widget") through the omnex://auto event.
import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, errorText } from "../../lib/api";
import { AUTO_EVENT } from "../../lib/auto/api";
import { widget, widgetOn, WIDGET_KEYS } from "../../lib/auto/widget";

export function WidgetSwitch() {
  const [on, setOn] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const read = useCallback(() => void api.settingsAll().then((s) => setOn(widgetOn(s[WIDGET_KEYS.on]))).catch(() => setOn(true)), []);
  useEffect(() => {
    read();
    const un = listen(AUTO_EVENT, read);
    return () => void un.then((f) => f()).catch(() => {});
  }, [read]);
  const flip = async () => {
    const want = !on;
    setMsg(null);
    try {
      await widget.show(want);
      setOn(want);
    } catch (e) {
      setMsg(errorText(e));
    }
  };
  return (
    <section className="card ss-pnl auto-pnl" aria-label="Floating widget">
      <div className="ss-pnl-h">
        <h3>Floating widget</h3>
        <span className="grow" />
        <button className={"auto-tog" + (on ? " on" : "")} role="switch" aria-checked={!!on} aria-label="Floating widget" disabled={on === null} onClick={() => void flip()}><i /></button>
      </div>
      <p className="muted small">A small Automation button on top of every window: on or off at a glance, a switch, and what it's working on. Drag it to any monitor. Say "show the automation widget" or "hide the automation widget".</p>
      {msg && <p className="small auto-msg">{msg}</p>}
    </section>
  );
}
