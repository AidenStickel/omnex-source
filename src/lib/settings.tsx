// App settings, persisted in SQLite through the backend and shared via context.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, OFFLINE_CHANGED } from "./api";

export type Theme = "dark" | "light" | "oled" | "carbon" | "bento" | "workbench" | "mica" | "graphite" | "sand";
/** 5.9 (owner): only Carbon Pro and Light are kept; the older looks were removed. */
export const THEMES: Theme[] = ["carbon", "light"];
/** 5.5: light themes (the picker groups Dark / Light). */
export const LIGHT_THEMES: Theme[] = ["light"];

export interface Settings {
  theme: Theme;
  introEnabled: boolean;
  introSound: boolean;
  introVolume: number; // 0..1
  updateAutoCheck: boolean;
  devUnlocked: boolean;
  devMode: boolean;
  mockError: boolean;
  lastSeenVersion: string;
  activeProject: string;
  /** 5.6.10: see-through glass panels (Aurora). Off by default: panels and popups are solid (the old "Reduce transparency" look is now normal). */
  glassPanels: boolean;
  /** 5.6.10: the logo on the new-chat page animates on a loop. On by default. */
  logoAnimation: boolean;
  updateLastCheck: number;
  updateSkipVersion: string;
  privacyFirewall: boolean;
  budgetMonthlyUsd: string;
  offlineEnabled: boolean;
  /** 5.5: Advanced mode (more pages, chat side panel, more detail). Per device. */
  advancedMode: boolean;
  /** 5.6: the feature tutorial was finished or skipped on this device. */
  tutorialDone: boolean;
  /** 5.8.4 (N130): your menu order (JSON list of page ids; empty = the standard order). Syncs. */
  menuOrder: string;
  /** 5.8.4 (N130): pages hidden from the menu (JSON list). Syncs. */
  menuHidden: string;
  /** 5.8.4 (N130): turn off page and panel animations on this device. */
  reduceMotion: boolean;
  /** 5.10 (N156): the Chat / Code sidebar look (1–10; owner's default 7 Split Panel). Syncs. */
  codeLook: number;
  /** 5.10 (N156): which of the 10 menus the Menu button opens (default 10 Icon launcher). Syncs. */
  menuStyle: number;
  /** 5.10: your changes to the look's parts (JSON: switch, env, picker, dialog, dense, quiet). Syncs. */
  codeParts: string;
  /** 5.11: the Server page look (1–5; default 1 Tabbed Console). Syncs. */
  serverLook: number;
}

const DEFAULTS: Settings = {
  // 5.7.1: new installs start on Carbon Pro; existing installs keep their look (see decode).
  theme: "carbon",
  introEnabled: true,
  introSound: true,
  introVolume: 0.6,
  updateAutoCheck: true,
  devUnlocked: false,
  devMode: false,
  mockError: false,
  lastSeenVersion: "",
  activeProject: "default",
  glassPanels: false,
  logoAnimation: true,
  updateLastCheck: 0,
  updateSkipVersion: "",
  privacyFirewall: true,
  budgetMonthlyUsd: "5",
  offlineEnabled: false,
  advancedMode: false,
  tutorialDone: false,
  menuOrder: "",
  menuHidden: "",
  reduceMotion: false,
  codeLook: 7,
  menuStyle: 10,
  codeParts: "",
  serverLook: 1,
};

// Settings field -> database key.
const KEYS: Record<keyof Settings, string> = {
  theme: "ui.theme",
  introEnabled: "intro.enabled",
  introSound: "intro.sound",
  introVolume: "intro.volume",
  updateAutoCheck: "update.autoCheck",
  devUnlocked: "dev.unlocked",
  devMode: "dev.mode",
  mockError: "dev.mockError",
  lastSeenVersion: "app.lastSeenVersion",
  activeProject: "project.active",
  glassPanels: "ui.glassPanels",
  logoAnimation: "ui.logoAnimation",
  updateLastCheck: "update.lastCheck",
  updateSkipVersion: "update.skipVersion",
  privacyFirewall: "privacy.firewall",
  budgetMonthlyUsd: "budget.monthlyUsd",
  offlineEnabled: "offline.enabled",
  advancedMode: "device.advancedMode",
  tutorialDone: "device.tutorialDone",
  menuOrder: "ui.menuOrder",
  menuHidden: "ui.menuHidden",
  reduceMotion: "device.reduceMotion",
  codeLook: "ui.codeLook",
  menuStyle: "ui.menuStyle",
  codeParts: "ui.codeParts",
  serverLook: "ui.serverLook",
};

function decode(raw: Record<string, string>): Settings {
  const s: Settings = { ...DEFAULTS };
  for (const [field, key] of Object.entries(KEYS) as [keyof Settings, string][]) {
    const v = raw[key];
    if (v === undefined) continue;
    const def = DEFAULTS[field];
    if (typeof def === "boolean") (s as unknown as Record<string, unknown>)[field] = v === "1";
    else if (typeof def === "number") {
      const n = Number(v);
      if (Number.isFinite(n)) (s as unknown as Record<string, unknown>)[field] = n;
    } else (s as unknown as Record<string, unknown>)[field] = v;
  }
  // 5.5: computers that used Omnex before keep Omnex Dark and get Advanced mode,
  // so nothing they had disappears; brand-new installs start simple on Carbon Pro (5.7.1).
  const existing = !!raw[KEYS.lastSeenVersion];
  // 5.6.9 removed Orbit and Synthwave Command; 5.7.1 replaced Aurora Glass with Carbon Pro.
  // Anyone on a removed (or unknown) theme gets Carbon Pro, the default.
  // 5.9: only Carbon Pro and Light remain; Sand & Ink (a light look) becomes Light, the rest Carbon Pro.
  if (!(s.codeLook >= 1 && s.codeLook <= 10)) s.codeLook = 7;
  if (!(s.menuStyle >= 1 && s.menuStyle <= 10)) s.menuStyle = 10;
  if (!(s.serverLook >= 1 && s.serverLook <= 5)) s.serverLook = 1;
  if (!THEMES.includes(s.theme)) s.theme = s.theme === "sand" ? "light" : "carbon";
  if (raw[KEYS.advancedMode] === undefined && existing) s.advancedMode = true;
  // 5.6: the tutorial is required on new installs only; existing users open it with ?.
  if (raw[KEYS.tutorialDone] === undefined && existing) s.tutorialDone = true;
  return s;
}

function encode(v: Settings[keyof Settings]): string {
  return typeof v === "boolean" ? (v ? "1" : "0") : String(v);
}

interface Ctx {
  settings: Settings;
  loaded: boolean;
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => Promise<void>;
}

const SettingsContext = createContext<Ctx | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    // Development-only preview override (e.g. http://localhost:1420/?theme=bento).
    const devTheme = import.meta.env.DEV ? (new URLSearchParams(window.location.search).get("theme") as Theme | null) : null;
    api
      .settingsAll()
      .then((raw) => {
        const s = decode(raw);
        setSettings(s);
        if (raw[KEYS.theme] === undefined && !raw[KEYS.lastSeenVersion]) void api.settingsSet(KEYS.theme, s.theme).catch(() => {});
      })
      .catch(() => setSettings({ ...DEFAULTS, introEnabled: !devTheme }))
      .finally(() => {
        if (devTheme && THEMES.includes(devTheme)) setSettings((s) => ({ ...s, theme: devTheme, introEnabled: false }));
        setLoaded(true);
      });
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.dataset.reduceTransparency = settings.glassPanels ? "0" : "1";
    document.documentElement.dataset.mode = settings.advancedMode ? "advanced" : "simple";
    document.documentElement.dataset.logoAnim = settings.logoAnimation ? "1" : "0";
    document.documentElement.dataset.motion = settings.reduceMotion ? "reduce" : "full";
  }, [settings.theme, settings.glassPanels, settings.advancedMode, settings.logoAnimation, settings.reduceMotion]);

  // Cloud sync pulled settings from another computer.
  useEffect(() => {
    const un = listen("omnex://settings-changed", () => {
      api.settingsAll().then((raw) => setSettings(decode(raw))).catch(() => {});
    });
    return () => {
      void un.then((f) => f());
    };
  }, []);

  // Offline switch flipped in another window.
  useEffect(() => {
    const un = listen<boolean>(OFFLINE_CHANGED, (e) => setSettings((s) => ({ ...s, offlineEnabled: !!e.payload })));
    return () => {
      void un.then((f) => f());
    };
  }, []);

  const set = useCallback(async <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((s) => ({ ...s, [key]: value }));
    if (key === "offlineEnabled") await api.offlineSet(Boolean(value));
    else await api.settingsSet(KEYS[key], encode(value));
  }, []);

  const value = useMemo(() => ({ settings, loaded, set }), [settings, loaded, set]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): Ctx {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings outside SettingsProvider");
  return ctx;
}
