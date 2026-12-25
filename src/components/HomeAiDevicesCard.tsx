// N206: Home AI on every device (src-tauri/src/home_queue.rs). Your phone and laptop ask the home AI
// through Omnex (signed in, private addresses only); this card shows the queue and sets the limits per
// device. Loaded lazily.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import { cleanLimits, queueSummary, type HomeQueueView } from "../lib/homeQueue";

export default function HomeAiDevicesCard() {
  const [v, setV] = useState<HomeQueueView | null>(null);
  const [form, setForm] = useState({ slots: "1", perDeviceOpen: "2", perDeviceHour: "60" });
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let first = true;
    const load = () => void invoke<HomeQueueView>("home_ai_queue").then((x) => {
      setV(x);
      if (first) setForm({ slots: String(x.limits.slots), perDeviceOpen: String(x.limits.perDeviceOpen), perDeviceHour: String(x.limits.perDeviceHour) });
      first = false;
    }).catch((e) => setMsg(errorText(e)));
    load();
    const t = window.setInterval(load, 5000);
    return () => window.clearInterval(t);
  }, []);
  const save = async () => {
    setMsg(null);
    try {
      const x = await invoke<HomeQueueView>("home_ai_limits_set", { limits: cleanLimits(form) });
      setV(x);
      setForm({ slots: String(x.limits.slots), perDeviceOpen: String(x.limits.perDeviceOpen), perDeviceHour: String(x.limits.perDeviceHour) });
      setMsg("Saved.");
    } catch (e) { setMsg(errorText(e)); }
  };
  const field = (k: keyof typeof form, label: string) => (
    <label className="ws-edit-field" style={{ maxWidth: 220 }}><span>{label}</span><input className="input" inputMode="numeric" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value.replace(/\D/g, "") })} /></label>
  );
  return (
    <div className="card connectors-card">
      <h3>Home AI for your devices</h3>
      <p className="muted small">Your phone and laptop use this PC's home AI through Omnex: signed in to your account, over Tailscale or home Wi-Fi, never an open port. On mobile data with the PC asleep, the question waits on your sync server (up to 12 hours) and the PC answers when it wakes. The phone can wake the PC from the same Wi-Fi when wake-on-LAN is on in this PC's network card settings.</p>
      {v && <p className="small">{queueSummary(v)}</p>}
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        {field("slots", "Answers at once (1-4)")}
        {field("perDeviceOpen", "Open questions per device")}
        {field("perDeviceHour", "Questions per device per hour")}
      </div>
      <div className="row" style={{ gap: 8 }}><span className="grow" /><button className="btn btn-sm btn-primary" onClick={() => void save()}>Save limits</button></div>
      {msg && <p className="small muted">{msg}</p>}
    </div>
  );
}
