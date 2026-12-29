import { Fragment, lazy, Suspense, useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { Intro } from "./components/Intro";
import { UpdateDialog } from "./components/UpdateDialog";
import type { NavProps, Page } from "./components/Sidebar";
import { layoutFor } from "./lib/layout";
import { useSettings } from "./lib/settings";
import { center, NAVIGATE, requestOpenConversation } from "./lib/api";
import { useUpdater } from "./lib/useUpdater";
import { ChatPage } from "./pages/ChatPage";
import { refreshEverything, REFRESH_DONE } from "./components/RefreshButton";
import "./browser.css";
import "./integrations.css";
import "./studio.css";
import "./v55.css";
import "./redesign.css";
import "./carbon.css";
import "./tokens.css";
import "./looks.css";
import "./chat58.css";
import "./voice.css";
import { BANNER_PAGES, PageBanner } from "./components/PageBanner";
import { FeedbackDialog, OPEN_FEEDBACK } from "./components/FeedbackDialog";
import { selfCheckTour, tourPages } from "./lib/selfbuild";
import { LoginPage } from "./pages/LoginPage";
// Loaded at start anyway: Chat and the menu use parts of these pages, so they stay plain imports.
import { BrowserPage } from "./pages/BrowserPage";
import { ConnectionsPage } from "./pages/ConnectionsPage";
import { AccountsPage } from "./pages/AccountsPage";
import { HistoryPage } from "./pages/HistoryPage";
import { ChatGptPage } from "./pages/ChatGptPage";
import { VoiceStudioPage } from "./pages/VoiceStudioPage";
import { ProfilePage } from "./pages/ProfilePage";
import { TestCopyBanner } from "./components/VersionSwitcher";
import { ResumeCard, SessionKeeper } from "./components/PickUp";
import { SyncWatchdog } from "./components/SyncWatchdog";
import { SupportNudge } from "./components/Support";
import { RotationWatcher } from "./components/Rotation";
import { CommandPalette } from "./components/CommandPalette";
import { VoiceControl } from "./components/VoiceControl";
import { VoiceCommandsReviewHost } from "./components/VoiceCommandsReviewHost";
import { CalibrateHost } from "./components/calibrate/CalibrateHost";
import { FleetPrompt } from "./components/FleetPrompt";
import { allNav, HUBS, hubOf } from "./lib/hubs";
import { pillNav } from "./lib/pillHubs";
import { PillHead, PillShell } from "./components/pills/PillShell";
import { PillHome } from "./components/pills/PillHome";
import "./pills.css";
import { OPEN_TOUR, OPEN_WHATS_NEW_TOUR, Tour } from "./components/Tour";
import { WHATS_NEW_TOUR } from "./lib/tour";
import { NotificationCenter } from "./components/NotificationCenter";
import { DownloadsBar } from "./components/DownloadsBar";
import { notifications } from "./lib/notify";
import { PROFILE_CHANGED, type Profile } from "./lib/account";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { account, SYNC_CHANGED, type AuthStatus } from "./lib/account";
import { OPEN_SWITCHER, TOGGLE_SIDE_PANEL } from "./lib/shellEvents";
import { pageTimer } from "./lib/speed";
import { isLookTheme, isPillTheme } from "./lib/themes";

// N202: pages load only when opened (one small file each) and then stay loaded. Chat, Overview and sign-in
// draw at start. A few seconds after start the rest load one at a time while the window is idle, so a page
// change rarely waits for its file. scripts/speed-budgets.mjs fails the build when the start-up files grow.
const PRELOAD: (() => Promise<unknown>)[] = [];
function onOpen<M extends Record<K, ComponentType<any>>, K extends keyof M>(load: () => Promise<M>, name: K) {
  PRELOAD.push(load);
  return lazy(() => load().then((m) => ({ default: m[name] })));
}
const CodePage = onOpen(() => import("./pages/CodePage"), "CodePage");
const OverviewPage = onOpen(() => import("./pages/OverviewPage"), "OverviewPage");
// Pill Tabs: the classic menus (and their tabs) load only when a classic look is picked.
const classic = () => import("./components/shell/Classic");
const ClassicNav = lazy(() => classic().then((m) => ({ default: m.ClassicNav })));
const ClassicTabs = lazy(() => classic().then((m) => ({ default: m.ClassicTabs })));
const ChatModeBar = lazy(() => classic().then((m) => ({ default: m.ChatModeBar })));
const ShellCrumb = lazy(() => classic().then((m) => ({ default: m.ShellCrumb })));
const DeveloperPage = onOpen(() => import("./pages/DeveloperPage"), "DeveloperPage");
const AnalyticsPage = onOpen(() => import("./pages/AnalyticsPage"), "AnalyticsPage");
const LocalModelsPage = onOpen(() => import("./pages/LocalModelsPage"), "LocalModelsPage");
const StudioPage = onOpen(() => import("./pages/StudioPage"), "StudioPage");
const InstallsPage = onOpen(() => import("./pages/InstallsPage"), "InstallsPage");
const VoicePage = onOpen(() => import("./pages/VoicePage"), "VoicePage");
const CompanionPage = onOpen(() => import("./pages/CompanionPage"), "CompanionPage");
const CameraPage = onOpen(() => import("./pages/CameraHost"), "CameraHost");
const AiModelsPage = onOpen(() => import("./pages/AiModelsPage"), "AiModelsPage");
const LibraryPage = onOpen(() => import("./pages/LibraryPage"), "LibraryPage");
const DownloadsPage = onOpen(() => import("./pages/DownloadsPage"), "DownloadsPage");
const PcSetupPage = onOpen(() => import("./pages/PcSetupPage"), "PcSetupPage");
const ImprovePage = onOpen(() => import("./pages/ImprovePage"), "ImprovePage");
const SelfBuildPage = onOpen(() => import("./pages/SelfBuildPage"), "SelfBuildPage");
const SkillsStore = onOpen(() => import("./components/SkillsStore"), "SkillsStore");
const AutomationPage = onOpen(() => import("./pages/AutomationPage"), "AutomationPage");
const MultiAIPage = onOpen(() => import("./pages/MultiAIPage"), "MultiAIPage");
const ProjectsPage = onOpen(() => import("./pages/ProjectsPage"), "ProjectsPage");
const SettingsPage = onOpen(() => import("./pages/SettingsPage"), "SettingsPage");
const StoragePage = onOpen(() => import("./pages/StoragePage"), "StoragePage");
const AutonomyPage = onOpen(() => import("./pages/AutonomyPage"), "AutonomyPage");
const WhatsNewPage = onOpen(() => import("./pages/WhatsNewPage"), "WhatsNewPage");
const UsagePage = onOpen(() => import("./pages/UsagePage"), "UsagePage");
const AiStatusPage = onOpen(() => import("./pages/AiStatusPage"), "AiStatusPage");
const ReportPage = onOpen(() => import("./pages/ReportPage"), "ReportPage");
const SchedulesPage = onOpen(() => import("./pages/SchedulesPage"), "SchedulesPage");
const PdfReaderPage = onOpen(() => import("./pages/PdfReaderPage"), "PdfReaderPage");
const SlackPage = onOpen(() => import("./pages/SlackPage"), "SlackPage");
const InboxPage = onOpen(() => import("./pages/InboxPage"), "InboxPage");
const ServerPage = onOpen(() => import("./pages/ServerPage"), "ServerPage");
const WorkflowsPage = onOpen(() => import("./pages/WorkflowsPage"), "WorkflowsPage");
const DocumentsPage = onOpen(() => import("./pages/DocumentsPage"), "DocumentsPage");
const NotesPage = onOpen(() => import("./pages/NotesPage"), "NotesPage");
const ImagesPage = onOpen(() => import("./pages/ImagesPage"), "ImagesPage");

/** Shown for the moment a page's file loads (usually never: the files load in the background after start). */
function PageLoading() {
  return <div className="page" aria-busy="true" />;
}

function preloadPages() {
  let i = 0;
  const idle = (f: () => void) => (typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(f, { timeout: 2000 }) : window.setTimeout(f, 50));
  const next = () => {
    if (i < PRELOAD.length) void PRELOAD[i++]().catch(() => {}).finally(() => idle(next));
  };
  idle(next);
}

const SECONDARY = new URLSearchParams(window.location.search).get("window") === "secondary";

export default function App() {
  // 5.11: the app-wide Refresh button (and F5) reloads every page after the backend refreshed everything.
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    const done = () => setRefreshKey((k) => k + 1);
    // 5.12: Ctrl+R, Ctrl+Shift+R and Ctrl+F5 would reload the whole window (streams, drafts); they refresh like F5.
    const key = (e: KeyboardEvent) => {
      const reload = e.key === "F5" || (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "r");
      if (reload) { e.preventDefault(); void refreshEverything(); }
    };
    window.addEventListener(REFRESH_DONE, done);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener(REFRESH_DONE, done); window.removeEventListener("keydown", key); };
  }, []);
  const { settings, loaded, set } = useSettings();
  // Development preview only: ?page=companion opens that page first (screenshots of every page).
  const [page, setPageNow] = useState<Page>(SECONDARY ? "chat" : ((import.meta.env.DEV && new URLSearchParams(location.search).get("page")) as Page) || "overview");
  // N202: every page change is timed from the click to the next drawn frame (Settings → About, budget 100 ms).
  const timer = useRef(pageTimer());
  const setPage = useCallback((p: Page) => {
    timer.current.start(p);
    setPageNow(p);
  }, []);
  useEffect(() => {
    if (SECONDARY) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const ms = timer.current.done(page);
        if (ms !== null) void invoke("perf_page", { page, ms }).catch(() => {});
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [page]);
  // N202: the other pages load in the background a few seconds after start.
  useEffect(() => {
    // Camera: its voice commands, and presence/gestures when they may watch whenever Omnex runs.
    const t = window.setTimeout(() => (preloadPages(), SECONDARY || void import("./lib/camera/boot").then((m) => m.bootCamera())), 4000);
    return () => window.clearTimeout(t);
  }, []);
  // 5.6.11 hid Messages; 5.7 (N74) sends any old link to it to the Inbox. 2026-12-28: the Roadmap page is gone, so an
  // old link or saved spot that names it lands on Home.
  useEffect(() => { if (page === "messages") setPage("inbox"); else if ((page as string) === "roadmap") setPage("overview"); }, [page]);
  // 5.15 (N190): Improve runs until you press Stop, so it picks up again when Omnex opens.
  useEffect(() => { if (!SECONDARY) void invoke("improve_resume").catch(() => {}); }, []);
  // N208: Build itself stays on until you turn it off, so it picks up again when Omnex opens.
  useEffect(() => { if (!SECONDARY) void invoke("selfbuild_resume").catch(() => {}); }, []);
  // N208: page names only (never what you typed), for Build itself's idea rounds.
  useEffect(() => { if (!SECONDARY) void invoke("selfbuild_page_open", { page }).catch(() => {}); }, [page]);
  // N208: a Next copy started for a page check opens every page once and reports errors (only with its own data).
  useEffect(() => {
    if (SECONDARY) return;
    void invoke<string | null>("selfcheck_info").then(async (dir) => {
      if (!dir) return;
      const seen: string[] = [];
      const onErr = (e: ErrorEvent) => seen.push(String(e.message || e.error));
      const onRej = (e: PromiseRejectionEvent) => seen.push(String(e.reason));
      window.addEventListener("error", onErr);
      window.addEventListener("unhandledrejection", onRej);
      await invoke("selfcheck_ready");
      await selfCheckTour({
        pages: tourPages(HUBS),
        go: (p) => setPage(p as Page),
        wait: (ms) => new Promise((r) => setTimeout(r, ms)),
        takeErrors: () => seen.splice(0, seen.length),
        report: (p, errors) => invoke("selfcheck_page", { page: p, errors }),
      });
      await invoke("selfcheck_done");
    }).catch(() => {});
  }, []);
  // 5.9: time tracking. One active minute is counted when you used Omnex in the last minute.
  const timePage = useRef(page);
  timePage.current = page;
  useEffect(() => {
    if (SECONDARY) return;
    let last = 0;
    const mark = () => { last = Date.now(); };
    const evs = ["keydown", "mousedown", "wheel"];
    evs.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    const t = window.setInterval(() => {
      if (document.hasFocus() && Date.now() - last < 60_000) void invoke("time_tick", { page: timePage.current, project: null }).catch(() => {});
    }, 60_000);
    return () => { evs.forEach((e) => window.removeEventListener(e, mark)); window.clearInterval(t); };
  }, []);
  // 5.9: mini mode (command palette, or the button in the corner while it's on).
  const [mini, setMini] = useState(false);
  useEffect(() => {
    const h = () => setMini((m) => { const next = !m; void invoke("mini_mode", { on: next }).catch(() => {}); if (next) setPage("chat"); return next; });
    window.addEventListener("omnex:mini-mode", h);
    return () => window.removeEventListener("omnex:mini-mode", h);
  }, []);
  useEffect(() => { document.documentElement.classList.toggle("mini-mode", mini); }, [mini]);
  // 5.9: the phone asked to continue a chat here.
  useEffect(() => {
    const un = listen<{ id: string }>("omnex://open-chat", (e) => {
      setPage("chat");
      window.setTimeout(() => requestOpenConversation(e.payload.id), 200);
    });
    return () => void un.then((f) => f());
  }, []);
  // 5.9: the tray popover and wallboard can open a page here.
  useEffect(() => {
    const un = listen<string>("omnex://navigate", (e) => setPage(e.payload as Page));
    // N205: a note link from another AI (mcp_server.rs) opens that note on the Notes page.
    const note = listen<string>("omnex://open-note", (e) => {
      sessionStorage.setItem("omnex.openNote", e.payload);
      window.dispatchEvent(new CustomEvent("omnex:open-note"));
    });
    return () => { void un.then((f) => f()); void note.then((f) => f()); };
  }, []);
  // 5.9: the command palette can turn offline mode on or off.
  const offlineRef = useRef(settings.offlineEnabled);
  offlineRef.current = settings.offlineEnabled;
  useEffect(() => {
    const h = () => void set("offlineEnabled", !offlineRef.current);
    window.addEventListener("omnex:toggle-offline", h);
    return () => window.removeEventListener("omnex:toggle-offline", h);
  }, [set]);
  // 5.9: a question from the quick-entry box opens a new chat and sends it there.
  useEffect(() => {
    if (SECONDARY) return;
    const un = listen<{ text: string; attachments: unknown[] }>("omnex://quick-ask", (e) => {
      setPage("chat");
      window.setTimeout(() => {
        requestOpenConversation(null);
        window.setTimeout(() => window.dispatchEvent(new CustomEvent("omnex:quick-send", { detail: e.payload })), 300);
      }, 200);
    });
    return () => void un.then((f) => f());
  }, []);
  const [version, setVersion] = useState("");
  const [introDone, setIntroDone] = useState(SECONDARY);
  const [unreadNews, setUnreadNews] = useState(false);
  // 5.12 (SRV-34): a test copy from the version switcher never offers to update (it would replace the
  // real installed Omnex) and never answers Update all.
  const [testCopy, setTestCopy] = useState<boolean | null>(null);
  useEffect(() => {
    invoke<[string, string] | null>("version_test_info")
      .then((v) => setTestCopy(!!v))
      .catch(() => setTestCopy(false));
  }, []);
  const updater = useUpdater(!SECONDARY && introDone && testCopy === false);
  // Accounts (4.6): the sign-in page shows after the intro until the user
  // signs in or chooses "Use offline on this PC".
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [skippedPass, setSkippedPass] = useState(false);
  // 4.7.0: profile picture + name for the top-right avatar.
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    const load = () => void account.profile().then(setProfile).catch(() => {});
    load();
    window.addEventListener(PROFILE_CHANGED, load);
    window.addEventListener("omnex:auth-changed", load);
    const un = listen("omnex://settings-changed", load);
    return () => {
      window.removeEventListener(PROFILE_CHANGED, load);
      window.removeEventListener("omnex:auth-changed", load);
      void un.then((f) => f());
    };
  }, []);
  // 4.7.0: an available update goes to the notification center once per version.
  useEffect(() => {
    const v = updater.update?.version;
    if (updater.phase !== "available" || !v) return;
    const key = "omnex.notifiedUpdate";
    try {
      if (localStorage.getItem(key) === v) return;
      localStorage.setItem(key, v);
    } catch {
      /* storage unavailable: notify anyway */
    }
    void notifications.add("update", `Omnex ${v} is available`, "Open Settings → Updates to install it.").catch(() => {});
  }, [updater.phase, updater.update?.version]);
  // 4.7.0: macOS read-only copy (App Translocation) prompt with a one-click fix.
  const [locationWarning, setLocationWarning] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  useEffect(() => {
    if (!SECONDARY) center.locationWarning().then(setLocationWarning).catch(() => {});
  }, []);
  const [justSignedIn, setJustSignedIn] = useState(false);
  useEffect(() => {
    const refresh = () => void account.status().then(setAuth).catch(() => setAuth(null));
    refresh();
    const un = listen(SYNC_CHANGED, refresh);
    window.addEventListener("omnex:auth-changed", refresh);
    return () => {
      void un.then((f) => f());
      window.removeEventListener("omnex:auth-changed", refresh);
    };
  }, []);
  const refreshAuth = () => window.dispatchEvent(new Event("omnex:auth-changed"));

  useEffect(() => {
    getVersion().then(setVersion).catch(() => setVersion("dev"));
  }, []);

  // What's New: badge when this version hasn't been seen; open it after an upgrade.
  useEffect(() => {
    if (!loaded || !version || SECONDARY) return;
    // 5.12: a fresh install records its version, so the next update opens What's New by itself.
    if (!settings.lastSeenVersion && version !== "dev") {
      void set("lastSeenVersion", version);
      return;
    }
    if (settings.lastSeenVersion !== version) {
      setUnreadNews(true);
      // Companion: while it is on it offers a spoken tour instead of opening the tab (the tab stays).
      if (settings.lastSeenVersion) void import("./lib/companion/newsOffer").then((m) => m.companionTakesNews()).then((took) => (took ? void set("lastSeenVersion", version) : setPage("whatsnew"))).catch(() => setPage("whatsnew"));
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
    const h = (e: Event) => setPage((e as CustomEvent<Page>).detail);
    window.addEventListener(NAVIGATE, h);
    return () => window.removeEventListener(NAVIGATE, h);
  }, []);

  useEffect(() => {
    if (page === "developer" && !settings.devMode) setPage("settings");
  }, [page, settings.devMode]);

  const advancedRef = useRef(settings.advancedMode);
  advancedRef.current = settings.advancedMode;
  const menuRef = useRef({ order: settings.menuOrder, hidden: settings.menuHidden });
  menuRef.current = { order: settings.menuOrder, hidden: settings.menuHidden };
  // N199: with seven places on, Ctrl+1..7 open the places.
  const placesRef = useRef(settings.navPlaces);
  placesRef.current = settings.navPlaces;
  const pillsRef = useRef(false);
  pillsRef.current = isPillTheme(settings.theme);
  // Ctrl+1..9 jumps to the first nine sections in sidebar order; Ctrl+Shift+A toggles Advanced mode.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // F11 toggles full screen for this session (Settings → Display sets the launch default).
      if (e.key === "F11") {
        e.preventDefault();
        void center.fullscreen(null, false).catch(() => {});
        return;
      }
      if (e.key === "F1") {
        e.preventDefault();
        window.dispatchEvent(new Event(OPEN_TOUR));
        return;
      }
      if (e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        window.dispatchEvent(new Event("omnex:toggle-advanced"));
        return;
      }
      if (!e.ctrlKey || e.altKey || e.shiftKey) return;
      const n = Number(e.key);
      const items = pillsRef.current ? pillNav() : allNav(false, advancedRef.current, menuRef.current, placesRef.current);
      if (n >= 1 && n <= items.length) {
        e.preventDefault();
        setPage(items[n - 1].id);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  useEffect(() => {
    const t = () => void set("advancedMode", !advancedRef.current);
    window.addEventListener("omnex:toggle-advanced", t);
    return () => window.removeEventListener("omnex:toggle-advanced", t);
  }, [set]);

  // 5.7: collapsible main menu (classic sidebar and Aurora Glass), remembered on this device. Ctrl+B toggles.
  const [menuCollapsed, setMenuCollapsed] = useState(() => {
    try {
      return localStorage.getItem("omnex.menuCollapsed") === "1";
    } catch {
      return false;
    }
  });
  // 5.10: the Code page stays mounted after the first visit (sessions keep streaming).
  const [codeSeen, setCodeSeen] = useState(false);
  useEffect(() => { if (page === "code") setCodeSeen(true); }, [page]);
  // 5.12: the PDF reader and Developer Studio also stay mounted after the first visit (open file, unsaved edits).
  const [pdfSeen, setPdfSeen] = useState(false);
  const [studioSeen, setStudioSeen] = useState(false);
  useEffect(() => { if (page === "pdf") setPdfSeen(true); if (page === "studio") setStudioSeen(true); }, [page]);
  const pageRef = useRef<string>("");
  const shellRef = useRef(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  useEffect(() => {
    const open = () => setFeedbackOpen(true);
    window.addEventListener(OPEN_FEEDBACK, open);
    return () => window.removeEventListener(OPEN_FEEDBACK, open);
  }, []);
  const toggleMenu = useCallback(() => {
    setMenuCollapsed((c) => {
      try {
        localStorage.setItem("omnex.menuCollapsed", c ? "0" : "1");
      } catch {
        /* storage unavailable */
      }
      return !c;
    });
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === "TEXTAREA" || t.isContentEditable)) return;
        e.preventDefault();
        // 5.12: Chat and Code replace the main menu with their own side panel, so Ctrl+B hides or shows that panel.
        // Redesign: with the one app shell, Ctrl+B folds the menu on every page.
        if (!SECONDARY && !shellRef.current && (pageRef.current === "chat" || pageRef.current === "code")) window.dispatchEvent(new Event(TOGGLE_SIDE_PANEL));
        else toggleMenu();
      }
      // 5.12: Ctrl+Alt+A opens the account switcher from any page (it lives in the full main menu; elsewhere Accounts opens).
      if (e.ctrlKey && e.altKey && !e.shiftKey && !e.getModifierState("AltGraph") && e.key.toLowerCase() === "a") {
        e.preventDefault();
        const ev = new CustomEvent(OPEN_SWITCHER, { detail: { handled: false } });
        window.dispatchEvent(ev);
        if (!ev.detail.handled) setPage("accounts");
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [toggleMenu]);

  // 5.6: feature tutorial (required once on new installs; ? button or F1 anytime).
  const [tour, setTour] = useState(false);
  const [newsTour, setNewsTour] = useState(false);
  useEffect(() => {
    const open = () => setTour(true);
    const openNews = () => setNewsTour(true);
    window.addEventListener(OPEN_TOUR, open);
    window.addEventListener(OPEN_WHATS_NEW_TOUR, openNews);
    return () => {
      window.removeEventListener(OPEN_TOUR, open);
      window.removeEventListener(OPEN_WHATS_NEW_TOUR, openNews);
    };
  }, []);

  const [replay, setReplay] = useState(false);
  useEffect(() => {
    if (loaded && !settings.introEnabled && !replay) setIntroDone(true);
  }, [loaded, settings.introEnabled, replay]);

  if (!loaded) return <div className="boot" />;

  const showIntro = !introDone && (settings.introEnabled || replay);
  const showLogin =
    !SECONDARY &&
    !showIntro &&
    !!auth &&
    !auth.offlineChosen &&
    (!auth.signedIn || (!auth.localAccount && !auth.sync.vaultUnlocked && (auth.sync.needsPassphrase || justSignedIn) && !skippedPass));

  const layout = layoutFor(settings.theme);
  // 5.7: like the Claude and ChatGPT apps, AI Chat shows the main menu as icons (» opens it for now).
  pageRef.current = page;
  const railNow = menuCollapsed;
  // 5.10 (N156): Chat and Code carry their own side panel with one big Menu button, so the main menu steps aside.
  // Redesign 2026-12: Linear Pro and Notion Workspace draw one app shell (M2 or M3) on every page, Chat and Code included.
  // Pill Tabs (2026-12-27): Clean Slate draws the pill header and title row (components/pills) on every page.
  const pills = !SECONDARY && isPillTheme(settings.theme);
  const shell = !SECONDARY && isLookTheme(settings.theme) && !pills;
  shellRef.current = shell;
  const m3 = settings.shellMenu === "m3";
  const ownPanel = !shell && !pills && !SECONDARY && (page === "chat" || page === "code") && (layout === "sidebar" || layout === "rail");
  // N199: Settings → General → "Seven places" (both menus run for one release; classic is the default).
  const placesOn = settings.navPlaces;
  const navProps: NavProps = {
    // 5.5: the nav highlights the hub a page belongs to (Multi-AI is inside AI Chat). N199: the seven places get the page itself.
    page: placesOn || shell || pills ? page : hubOf(page)?.id ?? page,
    onNavigate: setPage,
    devMode: settings.devMode,
    hasUnreadNews: unreadNews,
    version,
    offline: settings.offlineEnabled,
    onToggleOffline: () => void set("offlineEnabled", !settings.offlineEnabled),
    // (5.9: the command palette sends omnex:toggle-offline, handled below.)
    advanced: settings.advancedMode,
    onToggleAdvanced: () => void set("advancedMode", !settings.advancedMode),
  };
  const hub = hubOf(page, placesOn);
  // N199: a place's Advanced-only page (Developer) shows as a tab in Advanced mode, or while it is open.
  const hubTabs = hub?.tabs?.filter((t) => !t.advanced || settings.advancedMode || t.id === page);
  const showTour = !SECONDARY && !showIntro && !showLogin && (tour || !settings.tutorialDone);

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
      {showLogin && auth && (
        <LoginPage
          status={auth}
          onChanged={() => {
            if (auth.signedIn) setSkippedPass(true);
            else setJustSignedIn(true);
            refreshAuth();
          }}
        />
      )}
      {newsTour && !showTour && !showIntro && !showLogin && (
        <Tour advanced={settings.advancedMode} steps={WHATS_NEW_TOUR} label="What's new tour" onClose={() => { setNewsTour(false); setPage("whatsnew"); }} />
      )}
      {showTour && (
        <Tour
          advanced={settings.advancedMode}
          onClose={() => {
            setTour(false);
            if (!settings.tutorialDone) void set("tutorialDone", true);
            setPage("overview");
          }}
        />
      )}
      <div className={`app layout-${layout}` + (ownPanel ? " own-panel" : "") + (railNow && (layout === "sidebar" || layout === "rail") ? " menu-collapsed" : "") + (shell ? (m3 ? " shell shell-m3" : " shell shell-m2") : pills ? " pills" : "") + (showIntro || showLogin ? " app-hidden" : " app-enter")}>
        {/* 5.12: Carbon Pro and Light both use the sidebar/rail shell (the top bar and IDE shells were removed). */}
        {ownPanel ? null : pills ? <PillShell {...navProps} /> : <Suspense fallback={null}><ClassicNav {...navProps} shell={shell} rail={railNow} toggleMenu={toggleMenu} /></Suspense>}
        <main className={"content" + (BANNER_PAGES.includes(page) ? " banner-on" : "")}>
          {/* 5.7 (N123): shown while a switched version runs on its test data. */}
          <TestCopyBanner />
          {!SECONDARY && <NotificationCenter avatar={profile?.avatar} name={profile?.name || profile?.email} />}
          {!SECONDARY && !showIntro && !showLogin && <><SessionKeeper page={page} /><ResumeCard /><SyncWatchdog /><SupportNudge version={version} /><RotationWatcher /><CommandPalette /></>}
          {locationWarning && (
            <div className="update-banner" role="alert">
              <span>
                Omnex is running from a temporary copy, so updates can't install.{moveError ? " " + moveError : ""}
              </span>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => void center.moveToApplications().catch((e) => setMoveError(String(e)))}
              >
                Move to Applications
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => setLocationWarning(null)}>
                Later
              </button>
            </div>
          )}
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
          {feedbackOpen && <FeedbackDialog onClose={() => setFeedbackOpen(false)} />}
          {!SECONDARY && testCopy === false && <FleetPrompt updater={updater} version={version} />}
          {/* N199: Chat and Code keep their own panel (its Menu button lists every page), so no tabs above them. */}
          {pills && <PillHead page={page} advanced={settings.advancedMode} devMode={settings.devMode} onNavigate={setPage} />}
          <Suspense fallback={null}>
            {shell && !m3 && <ShellCrumb page={page} onNavigate={setPage} />}
            {hub && hubTabs && !ownPanel && !shell && !pills && !SECONDARY && <ClassicTabs hub={hub} tabs={hubTabs} page={page} onNavigate={setPage} />}
          </Suspense>
          {/* 5.12: Refresh remounts only these data pages. Chat, Code and the editors keep their streams and unsaved work. */}
          <Suspense fallback={<PageLoading />}>
          <Fragment key={"top" + refreshKey}>
            {BANNER_PAGES.includes(page) && !pills && page !== "multi" && page !== "images" && <PageBanner page={page} onNavigate={setPage} />}
            {page === "overview" && (pills ? <PillHome onNavigate={setPage} advanced={settings.advancedMode} devMode={settings.devMode} /> : <OverviewPage onNavigate={setPage} />)}
          </Fragment>
          </Suspense>
          {/* Chat stays mounted so streams and split panes survive navigation. */}
          <div hidden={page !== "chat" && page !== "multi" && page !== "images"} className="chat-host chat-hub">
            {/* N199: with seven places, the Chat place's tabs above already switch Chat, Multi-AI and Images. */}
            {!SECONDARY && !placesOn && !shell && !pills && page !== "chat" && <Suspense fallback={null}><ChatModeBar page={page} onNavigate={setPage} /></Suspense>}
            {(page === "multi" || page === "images") && !pills && <PageBanner page={page} onNavigate={setPage} />}
            <div className="hub-body chat-body" hidden={page !== "chat"}>
              <ChatPage secondaryWindow={SECONDARY} layout={layout} />
            </div>
            <Suspense fallback={<PageLoading />}>
            {page === "multi" && (
              <div className="hub-body hub-scroll">
                <MultiAIPage />
              </div>
            )}
            {page === "images" && (
              <div className="hub-body hub-scroll">
                <ImagesPage />
              </div>
            )}
            </Suspense>
          </div>
          <Suspense fallback={<PageLoading />}>
          {codeSeen && (
            <div hidden={page !== "code"} className="code-host">
              <CodePage />
            </div>
          )}
          </Suspense>
          <Suspense fallback={<PageLoading />}>
          <Fragment key={"pages" + refreshKey}>
          {page === "browser" && (
            <div className="hub-body hub-scroll">
              <BrowserPage />
            </div>
          )}
          {page === "projects" && <ProjectsPage onOpenChat={() => setPage("chat")} />}
          {page === "automation" && <AutomationPage />}
          {page === "models" && <LocalModelsPage />}
          {page === "github" && <AccountsPage initialTab="github" />}
          {page === "accounts" && <AccountsPage />}
          {page === "installs" && <InstallsPage />}
          {page === "pcsetup" && <PcSetupPage />}
          {page === "aimodels" && <AiModelsPage />}
          {page === "library" && <LibraryPage />}
          {page === "improve" && <ImprovePage />}
          {page === "selfbuild" && <SelfBuildPage />}
          {page === "skills" && <div className="page installs-page"><SkillsStore /></div>}
          {page === "connections" && <ConnectionsPage />}
          {page === "analytics" && <AnalyticsPage />}
          {page === "storage" && <StoragePage />}
          {page === "autonomy" && <AutonomyPage />}
          {page === "settings" && (
            <SettingsPage version={version} updater={updater} onNavigate={setPage} onReplayIntro={replayIntro} />
          )}
          {page === "whatsnew" && <WhatsNewPage version={version} />}
          {page === "usage" && <UsagePage />}
          {page === "aistatus" && <AiStatusPage />}
          {page === "history" && <HistoryPage />}
          {page === "report" && <ReportPage />}
          {page === "schedules" && <SchedulesPage />}
          {page === "chatgpt" && <ChatGptPage />}
          {page === "slack" && <SlackPage />}
          {page === "inbox" && <InboxPage />}
          {page === "voice" && <VoiceStudioPage />}
          {page === "voicecontrol" && <VoicePage />}
          {page === "companion" && <CompanionPage />}
          {page === "camera" && <CameraPage />}
          {page === "downloads" && <DownloadsPage />}
          {page === "profile" && <ProfilePage />}
          {page === "server" && <ServerPage version={version} />}
          {page === "workflows" && <WorkflowsPage />}
          {page === "developer" && settings.devMode && (
            <DeveloperPage updater={updater} onReplayIntro={replayIntro} />
          )}
          </Fragment>
          </Suspense>
          <Suspense fallback={<PageLoading />}>
          {studioSeen && <div hidden={page !== "studio"} className="keep-host"><StudioPage /></div>}
          </Suspense>
          <Suspense fallback={<PageLoading />}>
          {pdfSeen && <div hidden={page !== "pdf"} className="keep-host"><PdfReaderPage /></div>}
          </Suspense>
          <Suspense fallback={<PageLoading />}>
          {page === "documents" && <DocumentsPage />}
          {page === "notes" && <NotesPage />}
          </Suspense>
          {mini && <button className="btn btn-sm mini-exit" onClick={() => window.dispatchEvent(new CustomEvent("omnex:mini-mode"))} title="Back to the full window">⤢ Full window</button>}
        </main>
      </div>
      {/* Voice control: outside the page content, so "read this page" never reads its own panel. */}
      {!SECONDARY && !showIntro && !showLogin && <VoiceControl page={page} />}
      {!SECONDARY && <VoiceCommandsReviewHost />}
      {!SECONDARY && <CalibrateHost />}
      {/* Downloads (Steam Strip): always along the bottom of the window. */}
      {!SECONDARY && !showIntro && !showLogin && <DownloadsBar />}
    </>
  );
}
