// Phone voice update: pair a phone with a 6-digit code when the sync server is down (phone_pair.rs).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../../lib/api";
import { ago } from "../../lib/server";
import { Card, Copy, Line, Prop, Tag } from "./common";

type PairInfo = { code: string | null; expires: number | null; check: string | null; phones: { id: string; name: string; createdAt: number; lastSeen: number }[] };

export function PhonePairCard({ linkOn, addresses }: { linkOn: boolean; addresses: { kind: string; ip: string }[] }) {
  const [info, setInfo] = useState<PairInfo | null>(null);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(Date.now());
  const call = (cmd: string, args?: Record<string, unknown>) =>
    void invoke<PairInfo>(cmd, args)
      .then((i) => {
        setInfo(i);
        setErr("");
      })
      .catch((e) => setErr(errorText(e)));
  useEffect(() => {
    call("phone_pair_status");
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const left = info?.expires ? Math.max(0, Math.round((info.expires - now) / 1000)) : 0;
  const showing = !!info?.code && left > 0;
  return (
    <Card title="Pair a phone by code" icon="phone" badge={info?.phones.length ? <Tag tone="ok">{info.phones.length} paired</Tag> : <Tag tone="off">None</Tag>}>
      <p className="muted small">For when the sync server is down. On the phone: Pair with your PC by code (sign-in screen or Voice). The phone gets its own key; remove it here any time.</p>
      {!linkOn ? (
        <p className="muted small">Turn on the live link first.</p>
      ) : showing ? (
        <>
          <div className="sv-pair-code mono" style={{ fontSize: 32, letterSpacing: 6, fontWeight: 700 }}>
            {info!.code!.slice(0, 3)} {info!.code!.slice(3)}
          </div>
          <Prop k="Works for">{`${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}</Prop>
          {addresses.map((a) => (
            <Prop key={a.ip} k={a.kind === "tailscale" ? "Address (Tailscale)" : "Address (Wi-Fi)"}>
              <Copy text={a.ip} />
            </Prop>
          ))}
          {info?.check && <Prop k="Check">{info.check} (the phone shows the same)</Prop>}
          <button className="btn btn-sm sv-ghost" onClick={() => call("phone_pair_cancel")}>
            Hide the code
          </button>
        </>
      ) : (
        <button className="btn btn-sm btn-primary" onClick={() => call("phone_pair_start")}>
          Pair a phone
        </button>
      )}
      {(info?.phones ?? []).map((p) => (
        <Line
          key={p.id}
          icon="phone"
          label={`${p.name} · paired ${ago(p.createdAt)}`}
          right={
            <button className="btn btn-sm sv-ghost" onClick={() => call("phone_pair_remove", { id: p.id })}>
              Remove
            </button>
          }
        />
      ))}
      {err && <p className="small c-bad">{err}</p>}
    </Card>
  );
}
