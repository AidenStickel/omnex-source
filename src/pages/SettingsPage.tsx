import { useRef, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import type { Page } from "../components/Sidebar";
import { api, errorText, notifyConversationsChanged } from "../lib/api";
import { useSettings, type Theme } from "../lib/settings";
import { playIntroSound } from "../lib/sound";
import { UPDATE_REPO } from "../lib/updater";
import type { UpdaterState } from "../lib/useUpdater";

export function SettingsPage(props: {
  version: string;
  updater: UpdaterState;
  onNavigate: (p: Page) => void;
  onReplayIntro: () => void;
}) {
  const { settings, set } = useSettings();
  const [toast, setToast] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const taps = useRef({ n: 0, last: 0 });
  const u = props.updater;

  // Tap the version 7 times to unlock developer options (same as NestEgg / Android).
  async function tapVersion() {
    const now = Date.now();
    taps.current.n = now - taps.current.last > 2000 ? 1 : taps.current.n + 1;
    taps.current.last = now;
    if (settings.devUnlocked) {
      if (taps.current.n === 1) setToast("Developer options are already unlocked.");
      return;
    }
    const left = 7 - taps.current.n;
    if (left <= 0) {
      taps.current.n = 0;
      await set("devUnlocked", true);
      await set("devMode", true);
      setToast("Developer mode unlocked.");
    } else if (taps.current.n >= 4) {
      setToast(`${left} more tap${left === 1 ? "" : "s"} to unlock developer mode.`);
    }
  }

  async function deleteAll() {
    try {
      const ids = (await api.conversations()).map((c) => c.id);
      const n = await api.conversationDeleteAll();
      await notifyConversationsChanged({ deletedIds: ids });
      setToast(`Deleted ${n} conversation${n === 1 ? "" : "s"}.`);
    } catch (e) {
      setToast(errorText(e));
    }
    setConfirmAll(false);
  }

  return (
    <div className="page">
      <h1>Settings</h1>
      {toast && (
        <div className="alert" role="status" onClick={() => setToast(null)}>
          {toast}
        </div>
      )}

      <div className="card">
        <h3>Appearance</h3>
        <div className="row">
          <label htmlFor="theme">Theme</label>
          <select
            id="theme"
            className="select"
            value={settings.theme}
            onChange={(e) => void set("theme", e.target.value as Theme)}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="oled">OLED black</option>
          </select>
        </div>
      </div>

      <div className="card">
        <h3>Startup intro</h3>
        <label className="row toggle">
          <input type="checkbox" checked={settings.introEnabled} onChange={(e) => void set("introEnabled", e.target.checked)} />
          Show the logo intro when Omnex opens
        </label>
        <label className="row toggle">
          <input
            type="checkbox"
            checked={settings.introSound}
            disabled={!settings.introEnabled}
            onChange={(e) => void set("introSound", e.target.checked)}
          />
          Play the intro sound
        </label>
        <div className="row">
          <label htmlFor="vol">Volume</label>
          <input
            id="vol"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.introVolume}
            onChange={(e) => void set("introVolume", Number(e.target.value))}
          />
          <button className="btn btn-sm" onClick={() => playIntroSound(settings.introVolume)}>
            ▶ Preview sound
          </button>
          <button className="btn btn-sm" onClick={props.onReplayIntro}>
            Replay intro
          </button>
        </div>
      </div>

      <div className="card">
        <h3>Updates</h3>
        <label className="row toggle">
          <input
            type="checkbox"
            checked={settings.updateAutoCheck}
            onChange={(e) => void set("updateAutoCheck", e.target.checked)}
          />
          Check GitHub for updates automatically (on startup and every hour)
        </label>
        <div className="row">
          <button
            className="btn"
            onClick={() => void u.checkNow()}
            disabled={u.phase === "checking" || u.phase === "downloading" || u.phase === "installing"}
          >
            {u.phase === "checking" ? "Checking…" : "Check for updates"}
          </button>
          {u.phase === "available" && u.update && (
            <button className="btn btn-primary" onClick={u.openDialog}>
              Omnex {u.update.version} available: view and install
            </button>
          )}
          {(u.phase === "downloading" || u.phase === "installing") && (
            <span className="muted">{u.phase === "installing" ? "Installing…" : "Downloading…"}</span>
          )}
        </div>
        {u.message && <p className={u.phase === "error" ? "error-text" : "muted"}>{u.message}</p>}
        <p className="muted small">
          Source: github.com/{UPDATE_REPO}/releases. Each update is signature-checked before it installs.
          {settings.updateSkipVersion && ` Skipped version: ${settings.updateSkipVersion}.`}
          {settings.updateLastCheck > 0 && ` Last checked ${new Date(settings.updateLastCheck).toLocaleString()}.`}
        </p>
      </div>

      <div className="card">
        <h3>Data</h3>
        <div className="row">
          <button className="btn btn-danger" onClick={() => setConfirmAll(true)}>
            Delete all conversations
          </button>
          <button className="btn" onClick={() => void api.openDataDir().catch((e) => setToast(errorText(e)))}>
            Open data folder
          </button>
        </div>
      </div>

      <div className="card">
        <h3>About</h3>
        <div className="row">
          <button className="version-tap" onClick={() => void tapVersion()} aria-label="Version">
            Omnex version {props.version}
          </button>
          <button className="btn btn-sm" onClick={() => props.onNavigate("whatsnew")}>
            What's new
          </button>
        </div>
        {settings.devUnlocked && (
          <label className="row toggle">
            <input type="checkbox" checked={settings.devMode} onChange={(e) => void set("devMode", e.target.checked)} />
            Developer mode
          </label>
        )}
      </div>

      {confirmAll && (
        <ConfirmDialog
          title="Delete all conversations?"
          body="Every conversation and message will be permanently deleted. This cannot be undone."
          confirmLabel="Delete all"
          danger
          onConfirm={() => void deleteAll()}
          onCancel={() => setConfirmAll(false)}
        />
      )}
    </div>
  );
}
