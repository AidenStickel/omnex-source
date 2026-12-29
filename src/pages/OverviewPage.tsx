// 5.7 redesign: Overview as a command center (owner's pick from docs/overview-chat-looks):
// a stat strip, then three columns of widgets: briefing, usage and Continue; your AIs and
// automation; devices, recent outputs and what's new. Everything comes from data Omnex
// already has on this computer.
import { SinceLastVisit } from "../components/PickUp";
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, automation, center, formatUsd, requestOpenConversation, type AppInfo, type Conversation, type ProviderUsage, type Task, type UsageSummary } from "../lib/api";
import { useProviders } from "../lib/providers";
import type { Page } from "../components/Sidebar";
import { useSettings } from "../lib/settings";
import { useChangelog } from "../lib/useChangelog";
import { briefingText, buildBriefing, digestPrompt, PREFILL_COMPOSER } from "../components/MissionControl";
import { MiniBars, StatStrip, StoreTile, Widget, WidgetLine } from "../components/Store";
import { useGreeting } from "../lib/greeting";
import { resetText, tightest, usePlanUsage } from "../components/PlanUsage";
import { DashboardWidgets } from "../components/Dashboard";
import { CodeBoardCard } from "../components/code/CodeBoard";

type Device = { id: string; name: string; platform: string; version: string; at: number; me: boolean };
type Doc = { id: string; title: string; updatedAt?: number; kind?: string };
type Img = { dataUrl?: string; prompt?: string };

const ago = (ms: number) => {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  return s < 90 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};
const until = (ms: number) => {
  const d = ms - Date.now();
  if (d <= 0) return "now";
  const mins = Math.ceil(d / 60_000), h = Math.floor(mins / 60), m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
};
const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k` : String(n));
const STATE_LABEL: Record<string, [string, "ok" | "warn" | "bad" | "muted" | "accent"]> = {
  running: ["Running", "ok"], submitting: ["Sending", "ok"], queued: ["Queued", "muted"], ready: ["Next", "accent"], waiting_limit: ["Waiting for reset", "warn"],
  paused: ["Paused", "muted"], failed: ["Failed", "bad"], blocked: ["Needs you", "bad"], completed: ["Done", "ok"], needs_approval: ["Needs approval", "warn"],
};

export function OverviewPage({ onNavigate }: { onNavigate: (p: Page) => void }) {
  const CHANGELOG = useChangelog();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [meter, setMeter] = useState<ProviderUsage[]>([]);
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [daily, setDaily] = useState<{ day: string; tokens: number }[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [images, setImages] = useState<Img[]>([]);
  const [auto, setAuto] = useState<{ enabled: boolean; dryRun: boolean } | null>(null);
  const { statuses } = useProviders();
  const advanced = useSettings().settings.advancedMode;
  const greeting = useGreeting();
  const [plans] = usePlanUsage();

  useEffect(() => {
    api.appInfo().then(setInfo).catch(() => {});
    api.conversations().then(setConvs).catch(() => {});
    automation.tasks().then(setTasks).catch(() => {});
    automation.status().then((s) => setAuto({ enabled: s.enabled, dryRun: s.dryRun })).catch(() => {});
    center.usageMeter().then((u) => setMeter(Array.isArray(u) ? u : [])).catch(() => {});
    api.usageSummary().then(setSummary).catch(() => {});
    automation.usageDaily(7).then(setDaily).catch(() => {});
    invoke<{ devices: Device[] }>("fleet_status").then((f) => setDevices(f.devices ?? [])).catch(() => {});
    invoke<Doc[]>("doc_list").then((d) => setDocs(Array.isArray(d) ? d : [])).catch(() => {});
    invoke<Img[]>("image_recent", { limit: 2 }).then((i) => setImages(Array.isArray(i) ? i : [])).catch(() => {});
  }, []);

  const brief = useMemo(() => buildBriefing(tasks, meter, summary), [tasks, meter, summary]);
  const recent = useMemo(() => [...convs].sort((a, b) => b.updatedAt - a.updatedAt), [convs]);
  const go = (p: Page) => onNavigate(p);
  const openChat = (id: string) => { go("chat"); window.setTimeout(() => requestOpenConversation(id), 150); };

  const requestsMonth = meter.reduce((n, u) => n + u.requestsMonth, 0);
  const tokensMonth = meter.reduce((n, u) => n + u.tokensMonth, 0);
  const localTokens = meter.filter((u) => u.kind === "local").reduce((n, u) => n + u.tokensMonth, 0);
  const localShare = tokensMonth ? Math.round((localTokens / tokensMonth) * 100) : 0;
  const startToday = new Date().setHours(0, 0, 0, 0);
  const doneToday = tasks.filter((t) => t.state === "completed" && (t.completedAt ?? 0) >= startToday).length;
  const activeTasks = tasks.filter((t) => !["completed", "cancelled"].includes(t.state));
  const liveDevices = devices.filter((d) => Date.now() - d.at < 15 * 60_000).length;
  const b = summary?.budget;
  const latest = CHANGELOG[0];

  const ais = statuses.filter((p) => advanced || p.available || meter.some((u) => u.providerId === p.id && u.requestsMonth > 0)).slice(0, 6);
  const maxTok = Math.max(1, ...meter.map((u) => u.tokensMonth));
  const days = daily.slice(-7);

  return (
    <div className="page cc-page">
      <SinceLastVisit />
      <div className="row cc-head">
        <div className="grow">
          <h1>{greeting}</h1>
          <span className="muted small">Command center · {new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })} · everything Omnex is doing, at a glance</span>
        </div>
        <button className="btn" onClick={() => go("usage")}>▥ Usage</button>
        <button className="btn btn-primary" onClick={() => { go("chat"); window.setTimeout(() => requestOpenConversation(null), 150); }}>＋ New chat</button>
      </div>

      {/* 5.10 (N144): every coding session at a glance. */}
      <CodeBoardCard />
      <StatStrip items={[
        { value: compact(requestsMonth), label: "AI requests this month", note: `${compact(tokensMonth)} tokens`, tone: "muted", onClick: () => go("analytics") },
        { value: formatUsd(b?.spentUsd ?? 0), label: "spent this month", note: b?.limitUsd != null ? `of ${formatUsd(b.limitUsd)} budget` : "no budget set", tone: b?.limitUsd != null && b.spentUsd > b.limitUsd * 0.9 ? "warn" : "ok", onClick: () => go("analytics") },
        { value: `${localShare}%`, label: "answered by local AI", note: "free and private", tone: "teal", onClick: () => go("models") },
        { value: `${doneToday}`, label: "tasks done today", note: `${brief.waiting} waiting${brief.failed ? ` · ${brief.failed} need you` : ""}`, tone: brief.failed ? "warn" : "ok", onClick: () => go("automation") },
        { value: devices.length ? `${liveDevices} / ${devices.length}` : "1", label: "devices online", note: devices.length ? "synced" : "this computer", tone: "ok", onClick: () => go("settings") },
        { value: compact(info?.db.conversations ?? convs.length), label: "conversations", note: `${compact(info?.db.messages ?? 0)} messages`, tone: "muted", onClick: () => go("chat") },
      ]} />

      {/* 5.7 (feature 28): your own dashboard of live widgets. */}
      <DashboardWidgets onNavigate={onNavigate} />

      <div className="cc-grid">
        <div className="cc-col">
          <Widget title="☀ Briefing" className="cc-brief">
            <div className="cc-brief-title">{brief.doneOvernight ? `${brief.doneOvernight} task${brief.doneOvernight === 1 ? "" : "s"} finished overnight` : brief.failed ? `${brief.failed} task${brief.failed === 1 ? "" : "s"} need${brief.failed === 1 ? "s" : ""} you` : "All quiet. Ready when you are."}</div>
            <p className="muted cc-brief-text">{briefingText(brief)}</p>
            <div className="row wrap">
              <button className="btn btn-primary btn-sm" onClick={() => { go("chat"); window.setTimeout(() => window.dispatchEvent(new CustomEvent(PREFILL_COMPOSER, { detail: digestPrompt(convs, tasks, brief) })), 150); }}>✦ Daily digest</button>
              <button className="btn btn-sm" disabled={!recent[0]} onClick={() => recent[0] && openChat(recent[0].id)}>↺ Continue{recent[0] ? `: ${recent[0].title.slice(0, 28)}` : ""}</button>
            </div>
          </Widget>
          <Widget title="Usage this week" more={{ label: "Charts →", onClick: () => go("analytics") }}>
            {days.length ? <MiniBars values={days.map((d) => d.tokens)} labels={days.map((d) => new Date(d.day + "T12:00:00").toLocaleDateString(undefined, { weekday: "short" }))} /> : <p className="muted small">No AI use recorded this week yet.</p>}
            <div className="row wrap cc-shares">
              {meter.filter((u) => u.tokensMonth > 0).sort((a, z) => z.tokensMonth - a.tokensMonth).slice(0, 4).map((u) => <span className="chip static" key={u.providerId}>{u.label} {Math.round((u.tokensMonth / Math.max(1, tokensMonth)) * 100)}%</span>)}
            </div>
          </Widget>
          <Widget title="Continue" more={{ label: "All chats →", onClick: () => go("chat") }}>
            {recent.slice(0, 4).map((c) => <WidgetLine key={c.id} left={<>✦ {c.title} <span className="muted small">· {c.model}</span></>} right={ago(c.updatedAt)} onClick={() => openChat(c.id)} />)}
            {docs.slice(0, 2).map((d) => <WidgetLine key={d.id} left={<>✎ {d.title || "Untitled document"}</>} right="Open" tone="accent" onClick={() => go("documents")} />)}
            <WidgetLine left={<>↺ Continue a chat from Claude Code, Codex, Claude or ChatGPT</>} right="Pick →" tone="accent" onClick={() => { go("chat"); window.setTimeout(() => window.dispatchEvent(new Event("omnex:open-handoff")), 150); }} />
            {!recent.length && !docs.length && <p className="muted small">Your recent chats and documents appear here.</p>}
          </Widget>
        </div>

        <div className="cc-col">
          <Widget title="Your AIs" more={{ label: "Limits →", onClick: () => go("usage") }}>
            {ais.length === 0 && <p className="muted small">No AI connected yet. <button className="link-btn" onClick={() => go("connections")}>Connect one</button></p>}
            {ais.map((p) => {
              const u = meter.find((m) => m.providerId === p.id);
              const pw = tightest(plans.find((x) => x.providerId === p.id));
              const limited = u?.limit && u.limit.resetAt > Date.now();
              const ok = p.available && !p.blockedByOffline;
              const tone = limited ? "warn" : ok ? "ok" : "muted";
              return (
                <div className="cc-ai" key={p.id}>
                  <StoreTile label={p.label.slice(0, 1).toUpperCase()} size={28} />
                  <div className="grow cc-ai-body">
                    <div className="row"><strong className="grow ell">{p.label}</strong><span className={`st-status tone-${tone}`}>{limited ? `back in ${until(u!.limit!.resetAt)}` : !ok ? (p.blockedByOffline ? "offline" : "not ready") : u?.requestsToday ? `${u.requestsToday} today` : "ready"}</span></div>
                    {pw ? (
                      <>
                        <div className="st-meter" title={`${pw.label}: ${Math.round(pw.percent)}% of your plan used`}><i className={`tone-${pw.percent >= 100 ? "bad" : pw.percent >= 80 ? "warn" : "ok"}`} style={{ width: `${Math.max(3, Math.min(100, pw.percent))}%` }} /></div>
                        <div className="muted small">{pw.label} {Math.round(pw.percent)}% used{pw.resetsAt && pw.percent > 0 ? ` · ${resetText(pw.resetsAt)}` : ""}</div>
                      </>
                    ) : (
                      <div className="st-meter"><i className={`tone-${tone === "muted" ? "accent" : tone}`} style={{ width: `${limited ? 100 : Math.max(3, ((u?.tokensMonth ?? 0) / maxTok) * 100)}%` }} /></div>
                    )}
                  </div>
                </div>
              );
            })}
            <p className="muted small cc-foot">Claude and ChatGPT bars show how much of your plan you've used; others show their share of this month's use.</p>
          </Widget>
          <Widget title="Automation" more={{ label: "Queue →", onClick: () => go("automation") }}>
            <div className="row small"><span className={`st-status tone-${auto?.enabled ? "ok" : "muted"}`}>{auto ? (auto.enabled ? "● On" : "○ Off") : "…"}</span>{auto?.dryRun && <span className="chip static">dry run</span>}<span className="grow" /><span className="muted">{activeTasks.length} active</span></div>
            {activeTasks.slice(0, 5).map((t) => {
              const [label, tone] = STATE_LABEL[t.state] ?? [t.state, "muted"];
              return <WidgetLine key={t.id} left={t.title || t.prompt.slice(0, 60)} right={t.state === "waiting_limit" && t.nextRunAt ? `${label} · ${until(t.nextRunAt)}` : label} tone={tone} onClick={() => go("automation")} />;
            })}
            {!activeTasks.length && <p className="muted small">Nothing queued. Add a task or start Autopilot from Automation.</p>}
          </Widget>
        </div>

        <div className="cc-col">
          <Widget title="Devices & server" more={{ label: "Manage →", onClick: () => go("server") }}>
            {devices.length ? devices.slice(0, 5).map((d) => (
              <WidgetLine key={d.id} left={<>{/android|ios|phone/i.test(d.platform) ? "📱" : "💻"} {d.name}{d.me ? <span className="muted small"> · this one</span> : null} <span className="muted small">· v{d.version}</span></>} right={Date.now() - d.at < 15 * 60_000 ? "● Live" : ago(d.at)} tone={Date.now() - d.at < 15 * 60_000 ? "ok" : "muted"} />
            )) : <WidgetLine left="💻 This computer" right="● Live" tone="ok" />}
            <WidgetLine left="🛡 Server: Docker, Tailscale, backups and health" right="Open" tone="accent" onClick={() => go("server")} />
          </Widget>
          <Widget title="Recent outputs" more={{ label: "Images →", onClick: () => go("images") }}>
            {images.some((i) => i.dataUrl) && <div className="cc-thumbs">{images.filter((i) => i.dataUrl).slice(0, 2).map((i, n) => <img key={n} src={i.dataUrl} alt={i.prompt ?? "Generated image"} title={i.prompt} />)}</div>}
            {docs.slice(0, 3).map((d) => <WidgetLine key={d.id} left={<>📄 {d.title || "Untitled document"}</>} right="Open" tone="accent" onClick={() => go("documents")} />)}
            {!docs.length && !images.length && <p className="muted small">Documents and images you make show up here.</p>}
          </Widget>
          {latest && (
            <Widget title="What's new">
              <div className="row"><StoreTile label="✸" size={30} /><div className="grow"><strong>{latest.version} · {latest.title}</strong><div className="muted small ell">{latest.highlights[0]?.slice(0, 90)}</div></div><button className="btn btn-sm" onClick={() => go("whatsnew")}>Read</button></div>
            </Widget>
          )}
          {advanced && info && (
            <Widget title="This computer">
              <WidgetLine left="Database" right={`${(info.db.sizeBytes / 1024 / 1024).toFixed(1)} MB · schema v${info.db.schemaVersion}`} />
              <WidgetLine left="Streams running" right={String(info.activeStreams)} />
            </Widget>
          )}
        </div>
      </div>
    </div>
  );
}
