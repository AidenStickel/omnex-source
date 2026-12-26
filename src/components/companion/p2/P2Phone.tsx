// Companion page P2: the Phone card (row 9 of the camera / companion spec). Where CRT Bot is (this PC or the phone),
// and the three phone switches: the hand-off ("he walks over to your phone"), pokes from the phone, and his alerts on
// the phone. The full panel adds how it works and the phone camera. Status comes from companion_phone_status (the
// same check-in the phone reads over the live link).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { CompanionSettings } from "../../../lib/companion/settings";
import { NAVIGATE } from "../../../lib/api";
import { Row, Toggle, type SetFn } from "../HomeParts";

interface Check { on: boolean; where: "pc" | "phone"; doing: string; lastPoke: { at: number; op: string } | null }

const ago = (at: number) => {
  const m = Math.round((Date.now() - at) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

/** "On your PC · Typing along while you work · poked from the phone 3 min ago" (pure). */
export function phoneStatusLine(c: Check | null): string {
  if (!c) return "Checking…";
  if (!c.on) return "Turn CRT Bot on to use him on the phone.";
  const where = c.where === "phone" ? "On your phone" : "On your PC";
  const poke = c.lastPoke ? ` · ${c.lastPoke.op === "poke" ? "poked" : c.lastPoke.op === "wave" ? "waved at" : "said hi"} from the phone ${ago(c.lastPoke.at)}` : "";
  return `${where} · ${c.doing}${poke}`;
}

function useCheck(): Check | null {
  const [c, setC] = useState<Check | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = () => void invoke<Check>("companion_phone_status").then((v) => alive && setC(v)).catch(() => {});
    tick();
    const t = window.setInterval(tick, 5000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);
  return c;
}

export function PhoneShort(props: { s: CompanionSettings; set: SetFn }) {
  const { s, set } = props;
  const c = useCheck();
  return (
    <>
      <small className="muted" role="status">{phoneStatusLine(c)}</small>
      <Row label="Goes to my phone"><Toggle on={s.phoneHandoff} onChange={(v) => set("phoneHandoff", v)} label="Goes over to my phone" /></Row>
      <Row label="Pokes from the phone"><Toggle on={s.phonePokes} onChange={(v) => set("phonePokes", v)} label="Pokes from the phone" /></Row>
      <Row label="Alerts on the phone"><Toggle on={s.phoneAlerts} onChange={(v) => set("phoneAlerts", v)} label="Alerts on the phone" /></Row>
    </>
  );
}

export function PhoneFull(props: { s: CompanionSettings; set: SetFn }) {
  return (
    <>
      <PhoneShort s={props.s} set={props.set} />
      <h4>How it works</h4>
      <p className="muted small">Open Omnex on your phone and tap CRT Bot. He has the same moves and moods there, and a home-screen widget. When you're away from the PC and open him on the phone, he walks off this screen and shows up on the phone; he comes back when you use the PC again.</p>
      <p className="muted small">From the phone you can see what he's doing, when you were last at the desk, and his alerts, and poke him, wave or say hi. Everything goes over your private link (Tailscale or home Wi-Fi), only to your own paired phone.</p>
      <p className="muted small">Camera games run on the phone's own camera. The phone can also be this PC's camera: <button className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "camera" }))}>Camera page</button> → Camera source → Phone camera.</p>
    </>
  );
}
