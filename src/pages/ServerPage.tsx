// 5.11 Server page: everything about your own sync server in one place. Docker and Tailscale are driven
// from here (install, sign in, start, stop, logs), with the sync server setup, the phone link and other
// PCs, backups and tracking. Replaces the Private server guide and the server parts of Settings.
// Five looks (docs/server-page-looks), picked in Settings → Appearance → Server page; the default is
// 1. Tabbed Console. Every look shows the same sections (components/server/*Tab.tsx).
import { useEffect, useState, type ReactNode } from "react";
import "../server.css";
import "../pills-sysset.css";
import { isPillTheme } from "../lib/themes";
import { SystemHealth } from "../components/sysset/SystemHealth";
import { useSettings } from "../lib/settings";
import { server, SERVER_TAB_EVENT, type Overview, type ServerTab } from "../lib/server";
import { useServerLoad } from "../components/server/common";
import { ExplorerLook, OnePageLook, RailLook, TabsLook, WallLook } from "../components/server/Looks";

/** The one primary action at the top right is set by the section that is showing. */
export type SetPrimary = (node: ReactNode) => void;

export interface LookProps {
  version: string;
  ov: Overview | null;
  reload: () => void;
  /** Section to show (from links such as Settings → "Moved to Server"). */
  tab: ServerTab;
  setTab: (t: ServerTab) => void;
}

const KEY = "omnex.serverTab";
const ALL: ServerTab[] = ["overview", "docker", "tailscale", "sync", "devices", "backups", "tracking"];

function readTab(): ServerTab {
  try {
    const v = localStorage.getItem(KEY) as ServerTab | null;
    if (v && ALL.includes(v)) return v;
  } catch {
    /* default */
  }
  return "overview";
}

export function ServerPage(props: { version: string }) {
  const { settings } = useSettings();
  const [tab, setTabState] = useState<ServerTab>(readTab);
  const [ov, setOv] = useState<Overview | null>(null);
  const setTab = (t: ServerTab) => {
    setTabState(t);
    try {
      localStorage.setItem(KEY, t);
    } catch {
      /* ignore */
    }
  };
  useEffect(() => {
    const go = (e: Event) => setTab((e as CustomEvent<ServerTab>).detail);
    window.addEventListener(SERVER_TAB_EVENT, go);
    return () => window.removeEventListener(SERVER_TAB_EVENT, go);
  }, []);
  const reload = () => void server.overview().then(setOv).catch(() => {});
  useServerLoad(reload, 30_000);
  const p: LookProps = { version: props.version, ov, reload, tab, setTab };
  const look = settings.serverLook;
  // Clean Slate: System Health (the example's System hub) sits on top until it gets its own tab.
  const pill = isPillTheme(settings.theme);
  const openSection = (t: ServerTab) => {
    setTab(t);
    document.querySelector(".srv-page .sv-top")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };
  return (
    <div className={`page srv-page sv-look-${look}`}>
      {pill && <SystemHealth ov={ov} onServer={openSection} />}
      {look === 2 ? <RailLook {...p} /> : look === 3 ? <OnePageLook {...p} /> : look === 4 ? <WallLook {...p} /> : look === 5 ? <ExplorerLook {...p} /> : <TabsLook {...p} />}
    </div>
  );
}
