// 5.5: keeps all your Omnex installs on the same version.
// - When this computer is up to date and others are behind, it asks once per
//   version whether to update them too, then writes a synced update request.
// - When a request targets this computer, it installs the update itself
//   (signed GitHub update, same as Settings → Updates) and restarts.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { checkForUpdate, downloadAndInstall, formatMB, friendlyUpdateError } from "../lib/updater";
import type { UpdaterState } from "../lib/useUpdater";

export interface FleetDevice {
  id: string;
  name: string;
  platform: string;
  version: string;
  at: number;
  me: boolean;
}
export interface FleetStatus {
  me: string;
  version: string;
  devices: FleetDevice[];
  request: { version: string; from: string; fromName: string; at: number; targets: string[] } | null;
  handled: number;
}

/** Numeric dotted-version compare: newer("5.10.0", "5.4.0") === true. */
export function newer(a: string, b: string): boolean {
  const p = (s: string) => s.replace(/^v/, "").split(/[.+-]/).slice(0, 3).map((x) => Number(x) || 0);
  const [x, y] = [p(a), p(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

const ACTIVE_MS = 30 * 24 * 3600_000;
export const platformLabel = (p: string) => ({ windows: "Windows", mac: "Mac", android: "Android phone", linux: "Linux" })[p] ?? p;

/** Devices seen in the last 30 days that are on an older version than `version`. */
export function behind(s: FleetStatus, version: string): FleetDevice[] {
  return s.devices.filter((d) => !d.me && Date.now() - d.at < ACTIVE_MS && newer(version, d.version));
}

export function FleetPrompt({ updater, version }: { updater: UpdaterState; version: string }) {
  const [status, setStatus] = useState<FleetStatus | null>(null);
  const [offer, setOffer] = useState<FleetDevice[] | null>(null);
  const [selfUpdate, setSelfUpdate] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    const load = () => void invoke<FleetStatus>("fleet_status").then(setStatus).catch(() => {});
    load();
    const t = window.setInterval(load, 120_000);
    const un = listen("omnex://settings-changed", load);
    return () => {
      window.clearInterval(t);
      void un.then((f) => f());
    };
  }, []);

  // A request from another device that targets this computer: install it.
  // 5.12 (SRV-16): the request stays pending until the install starts. When the version isn't out
  // for this computer yet (Windows publishes first), it checks again every 30 minutes.
  const waiting = useRef<{ at: number; checked: number } | null>(null);
  useEffect(() => {
    const r = status?.request;
    if (!status || !r || !version || busy.current) return;
    if (!r.targets.includes(status.me) || r.at <= status.handled || !newer(r.version, version)) return;
    const w = waiting.current;
    if (w && w.at === r.at && Date.now() - w.checked < 30 * 60_000) return;
    busy.current = true;
    if (!w || w.at !== r.at) setSelfUpdate(`Updating to Omnex ${r.version}, as asked from ${r.fromName}…`);
    void (async () => {
      try {
        const u = await checkForUpdate();
        if (!u || newer(r.version, u.version)) {
          setSelfUpdate(null);
          if (!w || w.at !== r.at) setMsg(`${r.fromName} asked this computer to update to ${r.version}, but that version isn't available here yet. It will update when it is.`);
          waiting.current = { at: r.at, checked: Date.now() };
          return;
        }
        waiting.current = null;
        await invoke("fleet_mark_handled", { at: r.at });
        await downloadAndInstall(
          u,
          (p) => setSelfUpdate(`Updating to Omnex ${u.version} (asked from ${r.fromName}): ${formatMB(p.received)}${p.total ? ` of ${formatMB(p.total)}` : ""}`),
          () => setSelfUpdate(`Installing Omnex ${u.version}. Omnex restarts by itself.`),
        );
      } catch (e) {
        setSelfUpdate(null);
        waiting.current = { at: r.at, checked: Date.now() };
        setMsg(`Couldn't update as ${r.fromName} asked: ${friendlyUpdateError(e)}`);
      } finally {
        busy.current = false;
      }
    })();
  }, [status, version]);

  // Up to date here, others behind: ask once per version.
  useEffect(() => {
    if (!status || !version || updater.phase === "available" || selfUpdate) return;
    const late = behind(status, version);
    const asked = status.request && status.request.version === version ? status.request.targets : [];
    const todo = late.filter((d) => !asked.includes(d.id));
    const key = `omnex.fleetAsked.${version}`;
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(key) === "1";
    } catch {
      /* ignore */
    }
    setOffer(todo.length && !dismissed ? todo : null);
  }, [status, version, updater.phase, selfUpdate]);

  const dismiss = () => {
    try {
      localStorage.setItem(`omnex.fleetAsked.${version}`, "1");
    } catch {
      /* ignore */
    }
    setOffer(null);
  };

  const updateAll = async () => {
    if (!offer) return;
    try {
      await invoke("fleet_request_update", { version, targets: offer.map((d) => d.id) });
      setMsg(`Asked ${offer.length === 1 ? offer[0].name : `${offer.length} devices`} to update to ${version}. Computers install it on their own when Omnex is open; phones show an Update button.`);
      dismiss();
      void invoke<FleetStatus>("fleet_status").then(setStatus);
    } catch (e) {
      setMsg(friendlyUpdateError(e));
    }
  };

  return (
    <>
      {selfUpdate && (
        <div className="update-banner" role="status">
          <span>{selfUpdate}</span>
        </div>
      )}
      {msg && (
        <div className="update-banner" role="status">
          <span>{msg}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => setMsg(null)}>
            OK
          </button>
        </div>
      )}
      {offer && (
        <div className="update-banner fleet-offer" role="alertdialog" aria-label="Update your other devices">
          <span>
            This computer has Omnex <strong>{version}</strong>. Your other devices are behind:{" "}
            {offer.map((d) => `${d.name} (${platformLabel(d.platform)}, ${d.version})`).join(", ")}. Update them too?
          </span>
          <button className="btn btn-primary btn-sm" onClick={() => void updateAll()}>
            Update all
          </button>
          <button className="btn btn-ghost btn-sm" onClick={dismiss}>
            Not now
          </button>
        </div>
      )}
    </>
  );
}
