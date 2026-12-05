// 5.7 redesign: the store-style banner at the top of every page (same design as the Hugging Face
// store and the command center). Each page has a title, a one-line purpose, quick links and live
// stat tiles from data Omnex already has. The page's own content follows unchanged.
import { useEffect, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, automation, center, formatUsd, workspaces } from "../lib/api";
import { useProviders } from "../lib/providers";
import { useSettings } from "../lib/settings";
import { CHANGELOG } from "../lib/changelog";
import type { Page } from "./Sidebar";
import { PageHero, StoreTile } from "./Store";

/** 5.7.1: theme names for the Settings banner (the setting stores the id). */
const THEME_NAMES: Record<string, string> = {
  carbon: "Carbon Pro", mica: "Mica Violet", graphite: "Graphite Pro", sand: "Sand & Ink", dark: "Omnex Dark",
  light: "Light", oled: "OLED Black", bento: "Bento Board", workbench: "Workbench",
};

type Stat = [ReactNode, ReactNode];
type Def = {
  icon: string;
  title: string;
  chip: string;
  text: string;
  tone?: "purple" | "green" | "blue" | "orange" | "red";
  links?: [string, Page][];
  stats?: () => Promise<Stat[]>;
};

const n = (x: number) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e4 ? `${Math.round(x / 1e3)}k` : x.toLocaleString());
const until = (ms: number) => {
  const d = ms - Date.now();
  if (d <= 0) return "now";
  const h = Math.floor(Math.ceil(d / 60_000) / 60), m = Math.ceil(d / 60_000) % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
};
const ago = (ms: number) => {
  const s = (Date.now() - ms) / 1000;
  return s < 3600 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};

const DEFS: Partial<Record<Page, Def>> = {
  messages: { icon: "✉", title: "Messages", chip: "✉ Between your devices", text: "Prompts and notes between this computer, your other computers and your phone. Phone prompts run here as automation tasks.", tone: "blue", links: [["Open queue", "automation"], ["Phone settings", "settings"]] },
  projects: {
    icon: "▤", title: "Projects", chip: "▤ Chats, files and instructions together", text: "Each project keeps its own instructions, files, memory and default AI, shared with every chat inside it.", tone: "blue", links: [["New chat", "chat"], ["Documents", "documents"]],
    stats: async () => {
      const ps = await workspaces.projects();
      const chats = ps.reduce((t, p) => t + (p.conversationCount ?? 0), 0);
      return [[String(ps.length), "projects"], [n(chats), "chats in projects"], [String(ps.filter((p) => p.offlineOnly).length), "offline-only"], [ps[0]?.name ?? "—", "first project"]];
    },
  },
  documents: {
    icon: "✎", title: "Documents", chip: "✎ Write with AI help", text: "Pages like a word processor or Blocks like Notion. AI edits arrive as tracked changes you accept or reject. Export to Word, PDF, Markdown or HTML.", tone: "green", links: [["AI Chat", "chat"]],
    stats: async () => {
      const d = await invoke<{ updatedAt?: number; format?: string }[]>("doc_list");
      const last = Math.max(0, ...d.map((x) => x.updatedAt ?? 0));
      return [[String(d.length), "documents"], [String(d.filter((x) => x.format === "blocks").length), "block docs"], [last ? ago(last) : "—", "last edit"], ["4", "export formats"]];
    },
  },
  automation: {
    icon: "⟳", title: "Queue & autopilot", chip: "⟳ Work that runs by itself", text: "Queue prompts for any AI. Omnex waits through usage limits, retries, checks the result and can work through a whole update list with Autopilot.", links: [["Workflows", "workflows"], ["Limits", "usage"]],
    stats: async () => {
      const s = await automation.status();
      const c = s.counts ?? {};
      return [[s.enabled ? (s.dryRun ? "Dry run" : "On") : "Off", "automation"], [String((c.queued ?? 0) + (c.ready ?? 0)), "queued"], [String(c.waiting_limit ?? 0), "waiting for reset"], [String(c.completed ?? 0), "done"]];
    },
  },
  workflows: {
    icon: "⧉", title: "Workflows", chip: "⧉ Teams of AIs", text: "Boxes and arrows: give each step a role and an AI (Researcher → Writer → Reviewer), then run it now, on a schedule or from your phone.", tone: "orange", links: [["Queue", "automation"]],
    stats: async () => {
      const [mine, tpl] = await Promise.all([invoke<unknown[]>("workflow_list").catch(() => []), invoke<unknown[]>("workflow_templates").catch(() => [])]);
      return [[String(mine.length), "my workflows"], [String(tpl.length), "templates"], ["Daily", "schedules"], ["Phone", "can start them"]];
    },
  },
  usage: {
    icon: "⏳", title: "Limits & resets", chip: "⏳ Usage left on every AI", text: "Subscription windows, weekly limits and API budgets in one place, with the time each AI comes back.", tone: "orange", links: [["Spending & charts", "analytics"], ["Connections", "connections"]],
    stats: async () => {
      const u = await center.usageMeter();
      const lim = u.filter((x) => x.limit && x.limit.resetAt > Date.now()).sort((a, b) => a.limit!.resetAt - b.limit!.resetAt);
      return [[String(u.length), "AIs tracked"], [String(lim.length), "out of usage"], [lim[0] ? until(lim[0].limit!.resetAt) : "—", lim[0] ? `${lim[0].label} back` : "next reset"], [n(u.reduce((t, x) => t + x.requestsToday, 0)), "requests today"]];
    },
  },
  analytics: {
    icon: "▥", title: "Spending & charts", chip: "▥ Cost and use over time", text: "What each AI cost, how much local models saved and the busiest days. Export a report or set a monthly budget.", links: [["Limits", "usage"]],
    stats: async () => {
      const s = await api.usageSummary();
      const req = s.byModel.reduce((t, r) => t + r.requests, 0);
      const local = s.byModel.filter((r) => r.kind === "local").reduce((t, r) => t + r.requests, 0);
      return [[formatUsd(s.budget.spentUsd), "spent this month"], [s.budget.limitUsd != null ? formatUsd(s.budget.limitUsd) : "None", "budget"], [n(req), "requests"], [req ? `${Math.round((local / req) * 100)}%` : "0%", "answered locally"]];
    },
  },
  connections: { icon: "⇄", title: "Connections", chip: "⇄ Your AIs and services", text: "Subscriptions (no API key), API keys, local servers and services. Test each one and see what it unlocks.", tone: "blue", links: [["Installs", "installs"], ["Limits", "usage"]] },
  models: {
    icon: "⬢", title: "Local models", chip: "⬢ Running on this PC", text: "Load, unload and benchmark the models on this computer, tune speed and memory, and save profiles. Find new models in Installs → AI models.", tone: "green", links: [["Get more models", "aimodels"]],
    stats: async () => {
      const [h, m] = await Promise.all([invoke<{ availableRam: number; totalRam: number }>("local_hardware"), invoke<{ instances: string[]; bytes: number }[]>("local_models", { provider: "ollama" }).catch(() => [])]);
      return [[`${(h.availableRam / 1024 ** 3).toFixed(1)} GB`, "free memory"], [`${(h.totalRam / 1024 ** 3).toFixed(0)} GB`, "total memory"], [String(m.length), "Ollama models"], [String(m.filter((x) => x.instances.length).length), "loaded now"]];
    },
  },
  server: {
    icon: "🛡", title: "Private server", chip: "🛡 Your own sync server", text: "Your Omnex account server runs in Docker on your PC and is reachable only over your Tailscale network. Step by step, with live checks.", tone: "green", links: [["Installs", "installs"], ["Settings", "settings"]],
    stats: async () => {
      const f = await invoke<{ devices: { at: number }[] }>("fleet_status");
      const live = f.devices.filter((d) => Date.now() - d.at < 15 * 60_000).length;
      return [[String(f.devices.length), "devices"], [String(live), "online now"], ["Docker", "runs it"], ["Tailscale", "reaches it"]];
    },
  },
  studio: { icon: "⌨", title: "Developer Studio", chip: "⌨ Coding agents, reviewed", text: "Claude Code and Codex work in your repositories. Review every change, make checkpoints you can roll back to and run dev servers.", links: [["GitHub & skills", "github"], ["AI skills", "skills"]] },
  github: { icon: "⌘", title: "GitHub & skills", chip: "⌘ Repositories and skills", text: "Browse your connected repositories, review skills and edit text files with a commit you approve.", tone: "red", links: [["AI skills store", "skills"], ["Studio", "studio"]] },
  images: {
    icon: "🖼", title: "Images", chip: "🖼 Make an image", text: "Generate pictures on your PC (Stable Diffusion WebUI or Forge, free and private) or in the cloud with OpenAI, chosen per image.", tone: "green", links: [["AI Chat", "chat"]],
    stats: async () => {
      const [r, e] = await Promise.all([invoke<unknown[]>("image_recent", { limit: 50 }).catch(() => []), invoke<{ available?: boolean }[]>("image_engines").catch(() => [])]);
      return [[String(r.length), "recent images"], [String(Array.isArray(e) ? e.filter((x) => x.available !== false).length : 0), "engines ready"], ["Local", "first choice"], ["Chat", "attach to"]];
    },
  },
  settings: { icon: "⚙", title: "Settings", chip: "⚙ Look, devices, privacy and account", text: "Themes, the Simple / Advanced mode, devices, sync, privacy controls, backups and your account.", tone: "blue", links: [["What's New", "whatsnew"]] },
  whatsnew: { icon: "✸", title: "What's New", chip: "✸ Latest updates", text: "Every release with what changed and how to try it.", links: [["Roadmap", "roadmap"]] },
  roadmap: { icon: "⛳", title: "Roadmap", chip: "⛳ What's coming", text: "Past releases and what's planned next, from the same plan the team works from.", tone: "orange", links: [["What's New", "whatsnew"]] },
  multi: { icon: "⇉", title: "Multi-AI compare", chip: "⇉ Ask several AIs at once", text: "Send one question to 2–5 AIs side by side, let a judge pick the best answer, or merge the best parts.", links: [["Back to chat", "chat"]] },
};

export const BANNER_PAGES: Page[] = (Object.keys(DEFS) as Page[]).filter((p): boolean => p !== "server");

export function PageBanner(props: { page: Page; onNavigate: (p: Page) => void }) {
  const def = DEFS[props.page];
  const [stats, setStats] = useState<Stat[] | null>(null);
  const { statuses } = useProviders();
  const { settings } = useSettings();
  useEffect(() => {
    setStats(null);
    let live = true;
    def?.stats?.().then((s) => live && setStats(s)).catch(() => live && setStats(null));
    return () => { live = false; };
  }, [props.page, def]);
  if (!def) return null;

  let extra: Stat[] | null = null;
  if (props.page === "connections") {
    const ok = statuses.filter((p) => p.available && !p.blockedByOffline);
    extra = [[`${ok.length} / ${statuses.length}`, "ready"], [String(statuses.filter((p) => p.kind === "local").length), "local"], [String(statuses.filter((p) => p.kind === "cloud").length), "cloud"], [settings.offlineEnabled ? "On" : "Off", "offline switch"]];
  } else if (props.page === "settings") {
    extra = [[THEME_NAMES[settings.theme] ?? settings.theme, "look"], [settings.advancedMode ? "Advanced" : "Simple", "mode"], [settings.offlineEnabled ? "On" : "Off", "offline switch"], [CHANGELOG[0]?.version ?? "", "version"]];
  } else if (props.page === "whatsnew" && CHANGELOG[0]) {
    extra = [[CHANGELOG[0].version, "latest"], [CHANGELOG[0].date, "released"], [String(CHANGELOG[0].highlights.length), "highlights"], [String(CHANGELOG.length), "releases"]];
  }
  const shown = extra ?? stats ?? undefined;
  const title = props.page === "whatsnew" && CHANGELOG[0] ? `${CHANGELOG[0].version} · ${CHANGELOG[0].title}` : def.title;

  return (
    <div className="page-banner">
      <PageHero
        tone={def.tone}
        chip={def.chip}
        icon={<StoreTile label={def.icon} size={44} />}
        title={title}
        text={def.text}
        stats={shown}
        actions={def.links?.map(([label, p]) => <button key={p} className="btn btn-sm" onClick={() => props.onNavigate(p)}>{label} →</button>)}
      />
    </div>
  );
}
