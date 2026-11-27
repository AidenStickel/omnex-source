import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { Intro } from "./components/Intro";
import { UpdateDialog } from "./components/UpdateDialog";
import { NAV, Sidebar, type Page } from "./components/Sidebar";
import { useSettings } from "./lib/settings";
import { useUpdater } from "./lib/useUpdater";
import { ChatPage } from "./pages/ChatPage";
import { ConnectionsPage } from "./pages/ConnectionsPage";
import { DeveloperPage } from "./pages/DeveloperPage";
import { OverviewPage } from "./pages/OverviewPage";
import { AnalyticsPage, AutomationPage, LocalModelsPage } from "./pages/PlaceholderPages";
import { ProjectsPage } from "./pages/ProjectsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { WhatsNewPage } from "./pages/WhatsNewPage";

const SECONDARY = new URLSearchParams(window.location.search).get("window") === "secondary";

export default function App() {
  const { settings, loaded, set } = useSettings();
  const [page, setPage] = useState<Page>(SECONDARY ? "chat" : "overview");
  const [version, setVersion] = useState("");
  const [introDone, setIntroDone] = useState(SECONDARY);
  const [unreadNews, setUnreadNews] = useState(false);
  const updater = useUpdater(!SECONDARY && introDone);

  useEffect(() => {
    getVersion().then(setVersion).catch(() => setVersion("dev"));
  }, []);

  // What's New: badge when this version hasn't been seen; open it after an upgrade.
  useEffect(() => {
    if (!loaded || !version || SECONDARY) return;
    if (settings.lastSeenVersion !== version) {
      setUnreadNews(true);
      if (settings.lastSeenVersion) setPage("whatsnew");
    }
    // Run once per load/version only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, version]);

  useEffect(() => {
    if (page === "whatsnew" && version && unreadNews) {
      setUnreadNews(false);
      void set("lastSeenVersion", version);
    }
  }, [page, version, unreadNews, set]);

  useEffect(() => {
    if (page === "developer" && !settings.devMode) setPage("settings");
  }, [page, settings.devMode]);

  // Ctrl+1..8 jumps to a section.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= NAV.length) {
        e.preventDefault();
        setPage(NAV[n - 1].id);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const [replay, setReplay] = useState(false);
  useEffect(() => {
    if (loaded && !settings.introEnabled && !replay) setIntroDone(true);
  }, [loaded, settings.introEnabled, replay]);

  if (!loaded) return <div className="boot" />;

  const showIntro = !introDone && (settings.introEnabled || replay);

  const replayIntro = () => {
    setReplay(true);
    setIntroDone(false);
  };

  return (
    <>
      {showIntro && (
        <Intro sound={settings.introSound} volume={settings.introVolume} onDone={() => {
            setIntroDone(true);
            setReplay(false);
          }}
        />
      )}
      <div className={"app" + (showIntro ? " app-hidden" : " app-enter")}>
        <Sidebar
          page={page}
          onNavigate={setPage}
          devMode={settings.devMode}
          hasUnreadNews={unreadNews}
          version={version}
          offline={settings.offlineEnabled}
          onToggleOffline={() => void set("offlineEnabled", !settings.offlineEnabled)}
        />
        <main className="content">
          {updater.phase === "available" && updater.update && (
            <div className="update-banner" role="status">
              <span>
                Omnex <strong>{updater.update.version}</strong> is available.
              </span>
              <button className="btn btn-primary btn-sm" onClick={updater.openDialog}>
                View update
              </button>
            </div>
          )}
          <UpdateDialog u={updater} currentVersion={version} />
          {page === "overview" && <OverviewPage onNavigate={setPage} />}
          {/* Chat stays mounted so streams and split panes survive navigation. */}
          <div hidden={page !== "chat"} className="chat-host">
            <ChatPage secondaryWindow={SECONDARY} />
          </div>
          {page === "projects" && <ProjectsPage onOpenChat={() => setPage("chat")} />}
          {page === "automation" && <AutomationPage />}
          {page === "models" && <LocalModelsPage />}
          {page === "connections" && <ConnectionsPage />}
          {page === "analytics" && <AnalyticsPage />}
          {page === "settings" && (
            <SettingsPage version={version} updater={updater} onNavigate={setPage} onReplayIntro={replayIntro} />
          )}
          {page === "whatsnew" && <WhatsNewPage version={version} />}
          {page === "developer" && settings.devMode && (
            <DeveloperPage updater={updater} onReplayIntro={replayIntro} />
          )}
        </main>
      </div>
    </>
  );
}
