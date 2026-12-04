// 5.8.5: pay what you want (owner's picks from docs/Omnex_Support_Popups_and_Pages.pdf).
// - SupportCard: Settings → About. Amounts, Ko-fi (main), PayPal, GitHub Sponsors once approved.
// - SupportNudge (P5 "Corner nudge"): a small corner card from time to time. Never blocks anything.
//   Rules (owner-approved defaults): only after a big update (5.8 → 5.9) or two weeks after the first
//   start, at most once every 60 days, never after "I supported" or "Don't remind me", fades after 20 s.
// Payment always opens in the browser; Omnex never sees card details.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api } from "../lib/api";

const K = {
  supported: "support.supported", // synced: you said you supported (honor system)
  off: "support.nudgeOff", // synced: never show the corner nudge
  last: "device.support.lastNudgeAt",
  lastVersion: "device.support.lastNudgeVersion",
  first: "device.support.firstSeenAt",
};
const DAY = 86_400_000;
export const AMOUNTS = [3, 5, 10, 25];

/** "5.8" from "5.8.4": a big update changes this. */
export const minor = (v: string) => v.split(".").slice(0, 2).join(".");

/** Whether the corner nudge should show now (pure, for tests). */
export function nudgeDue(s: Record<string, string>, version: string, now: number): boolean {
  if (s[K.supported] === "1" || s[K.off] === "1" || !version) return false;
  const last = Number(s[K.last] || 0);
  const first = Number(s[K.first] || now);
  if (now - last < 60 * DAY) return false;
  const bigUpdate = !!s[K.lastVersion] && minor(s[K.lastVersion]) !== minor(version);
  return bigUpdate || now - first >= 14 * DAY;
}

const open = (target: string, amount?: number) => void invoke("open_support_page", { target, amount: amount ?? null }).catch(() => {});

function useOptions() {
  const [o, setO] = useState<{ kofi: boolean; paypal: boolean; sponsors: boolean }>({ kofi: true, paypal: true, sponsors: false });
  useEffect(() => void invoke<typeof o>("support_options").then(setO).catch(() => {}), []);
  return o;
}

const Heart = ({ s = 18 }: { s?: number }) => (
  <svg viewBox="0 0 24 24" width={s} height={s} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
  </svg>
);

export function SupportCard() {
  const opts = useOptions();
  const [amount, setAmount] = useState(5);
  const [other, setOther] = useState("");
  const [monthly, setMonthly] = useState(false);
  const [flags, setFlags] = useState<Record<string, string>>({});
  useEffect(() => void api.settingsAll().then(setFlags).catch(() => {}), []);
  const setFlag = (k: string, on: boolean) => {
    setFlags((f) => ({ ...f, [k]: on ? "1" : "0" }));
    void api.settingsSet(k, on ? "1" : "0").catch(() => {});
  };
  const chosen = other.trim() ? Math.max(1, Math.round(Number(other) || 0)) : amount;
  return (
    <div className="support-card">
      <div className="row support-head">
        <span className="support-icon"><Heart /></span>
        <div className="grow">
          <strong>Omnex is free. Pay what you want.</strong>
          <div className="muted small">Every feature stays free for everyone. If Omnex helps you, chip in whatever feels right. Payment opens in your browser; Omnex never sees your card.</div>
        </div>
        <div className="seg" role="radiogroup" aria-label="How often">
          <button role="radio" aria-checked={!monthly} className={!monthly ? "on" : ""} onClick={() => setMonthly(false)}>One time</button>
          <button role="radio" aria-checked={monthly} className={monthly ? "on" : ""} onClick={() => setMonthly(true)}>Monthly</button>
        </div>
      </div>
      <div className="row wrap support-amounts">
        {AMOUNTS.map((a) => (
          <button key={a} className={"support-amt" + (!other && amount === a ? " on" : "")} onClick={() => { setAmount(a); setOther(""); }}>${a}</button>
        ))}
        <label className="support-other">$<input inputMode="numeric" placeholder="Other" value={other} onChange={(e) => setOther(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))} aria-label="Other amount" /></label>
      </div>
      <div className="row wrap support-pay">
        <button className="btn btn-sm btn-primary" onClick={() => open("kofi", chosen)}>Support with Ko-fi · ${chosen}{monthly ? " a month" : ""}</button>
        {opts.sponsors && <button className="btn btn-sm" onClick={() => open("sponsors")}>GitHub Sponsors</button>}
        <button className="btn btn-sm" onClick={() => open("paypal", monthly ? undefined : chosen)}>PayPal{monthly ? "" : ` · $${chosen}`}</button>
      </div>
      {monthly && <p className="muted small">For monthly, choose "Make this monthly" on Ko-fi{opts.sponsors ? " or use GitHub Sponsors" : ""}. You can cancel there anytime.</p>}
      <label className="row toggle small"><input type="checkbox" checked={flags[K.supported] === "1"} onChange={(e) => setFlag(K.supported, e.target.checked)} />I supported Omnex (stops the reminders; honor system, nothing is checked)</label>
      <label className="row toggle small"><input type="checkbox" checked={flags[K.off] === "1"} onChange={(e) => setFlag(K.off, e.target.checked)} />Don't show support reminders</label>
    </div>
  );
}

/** P5: the occasional corner card. Mount once in the main window after the intro. */
export function SupportNudge({ version }: { version: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!version) return;
    // Wait two minutes so it never greets you on start-up.
    const t = window.setTimeout(async () => {
      try {
        const s = await api.settingsAll();
        const now = Date.now();
        if (!s[K.first]) await api.settingsSet(K.first, String(now));
        if (!s[K.lastVersion]) await api.settingsSet(K.lastVersion, version);
        if (nudgeDue({ ...s, [K.first]: s[K.first] || String(now) }, version, now)) setShow(true);
      } catch { /* settings unavailable */ }
    }, 120_000);
    return () => window.clearTimeout(t);
  }, [version]);
  useEffect(() => {
    if (!show) return;
    void api.settingsSet(K.last, String(Date.now())).catch(() => {});
    void api.settingsSet(K.lastVersion, version).catch(() => {});
    const t = window.setTimeout(() => setShow(false), 20_000);
    return () => window.clearTimeout(t);
  }, [show, version]);
  if (!show) return null;
  return (
    <div className="support-nudge" role="status" aria-label="Support Omnex">
      <button className="nc-btn support-nudge-x" onClick={() => setShow(false)} aria-label="Close">✕</button>
      <div className="row" style={{ alignItems: "flex-start", gap: 10 }}>
        <span className="support-icon small"><Heart s={16} /></span>
        <div>
          <strong>Omnex is free</strong>
          <div className="muted small">Pay what you want, if you want, to keep updates coming.</div>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn btn-sm btn-primary" onClick={() => { open("kofi", 5); setShow(false); }}>Support</button>
            <button className="btn btn-sm" onClick={() => setShow(false)}>Not now</button>
            <button className="link-btn small" onClick={() => { void api.settingsSet(K.off, "1"); setShow(false); }}>Don't remind me</button>
          </div>
        </div>
      </div>
    </div>
  );
}
