// Camera page → Settings (Part 6: one category at a time on its own row of sub-tabs; the last one is remembered on
// this PC). The categories live in SettingsParts.tsx; Tracking is TrackingPanel (with setups and the self-improver);
// Hands-free mouse is MouseSettings; Privacy & cloud starts with People (more than one person, face recognition).
import { useState } from "react";
import { TrackingPanel } from "./TrackingPanel";
import { MouseSettings } from "./MouseSettings";
import { ComingLater, GeneralSettings, PrivacySettings, ReactionSettings, StorageSettings, type SettingsProps } from "./SettingsParts";

export const SETTINGS_TABS = [
  ["general", "General"],
  ["tracking", "Tracking"],
  ["mouse", "Hands-free mouse"],
  ["privacy", "Privacy & cloud"],
  ["storage", "Storage & models"],
  ["reactions", "Companion reactions"],
  ["later", "Coming later"],
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number][0];
export const SETTINGS_TAB_KEY = "omnex.camera.settingsTab";

const isTab = (v: unknown): v is SettingsTab => SETTINGS_TABS.some(([id]) => id === v);
function lastTab(): SettingsTab {
  try {
    const v = localStorage.getItem(SETTINGS_TAB_KEY);
    return isTab(v) ? v : "general";
  } catch {
    return "general";
  }
}

export function SettingsPanel(props: SettingsProps & { tab?: SettingsTab }) {
  const [tab, setTabState] = useState<SettingsTab>(() => props.tab ?? lastTab());
  const setTab = (t: SettingsTab) => {
    setTabState(t);
    try {
      localStorage.setItem(SETTINGS_TAB_KEY, t);
    } catch {
      // private mode
    }
  };
  return (
    <>
      <nav className="cam-tabs cam-subtabs" role="tablist" aria-label="Settings categories">
        {SETTINGS_TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === "general" && <GeneralSettings {...props} />}
      {tab === "tracking" && <TrackingPanel />}
      {tab === "mouse" && <MouseSettings />}
      {tab === "privacy" && <PrivacySettings {...props} />}
      {tab === "storage" && <StorageSettings {...props} />}
      {tab === "reactions" && <ReactionSettings {...props} />}
      {tab === "later" && <ComingLater />}
    </>
  );
}
