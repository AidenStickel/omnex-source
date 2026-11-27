// App settings, persisted in SQLite through the backend and shared via context.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./api";

export type Theme = "dark" | "light" | "oled";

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
  updateLastCheck: number;
  updateSkipVersion: string;
}

const DEFAULTS: Settings = {
  theme: "dark",
  introEnabled: true,
  introSound: true,
  introVolume: 0.6,
  updateAutoCheck: true,
  devUnlocked: false,
  devMode: false,
  mockError: false,
  lastSeenVersion: "",
  updateLastCheck: 0,
  updateSkipVersion: "",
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
  updateLastCheck: "update.lastCheck",
  updateSkipVersion: "update.skipVersion",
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
  if (!["dark", "light", "oled"].includes(s.theme)) s.theme = "dark";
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
    api
      .settingsAll()
      .then((raw) => setSettings(decode(raw)))
      .catch(() => setSettings(DEFAULTS))
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  const set = useCallback(async <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((s) => ({ ...s, [key]: value }));
    await api.settingsSet(KEYS[key], encode(value));
  }, []);

  const value = useMemo(() => ({ settings, loaded, set }), [settings, loaded, set]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): Ctx {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings outside SettingsProvider");
  return ctx;
}
