// 5.14 (N181): Code with the home AI. A Code session runs on the Cloud or at Home (Claude Code talking
// to the home AI server). The checks that matter (health, cloud settings kept out, the written
// handoff) run in src-tauri/src/code/home.rs; these helpers only shape what the Code page shows.

export type Place = "cloud" | "home";
export interface HomeAi { baseUrl: string; model: string; effort: string }
/** What `homeCheck` answers. */
export interface HomeCheck {
  state: "ready" | "loading" | "missing" | "error" | "unknown";
  message: string;
  models: string[];
  url: string;
  go: "go" | "warn" | "stop";
  warning?: string | null;
}

/** The "Home AI" preset: the four values from the blueprint (the token is always "local"). */
export const HOME_AI_PRESET: HomeAi = { baseUrl: "http://127.0.0.1:8080", model: "", effort: "medium" };
const KEY = "omnex.codeHomeAi";

export const placeOf = (s: { place?: string | null }): Place => (s.place === "home" ? "home" : "cloud");
export const placeName = (p: Place) => (p === "home" ? "Home" : "Cloud");
/** A Home session's name: the home model (Claude Code is only the tool that reads and edits files there; owner,
 *  2026-12-28: "claude code is not what its building with"). Null for a Cloud session. */
export const homeAgentName = (s: { place?: string | null; homeAi?: { model?: string } | null }) => (s.place === "home" ? s.homeAi?.model?.trim() || "Home AI" : null);
export const HOME_AGENT_TITLE = "Your home AI on this PC (it uses the Claude Code tool to read and edit files; nothing goes to the cloud)";
export const otherPlace = (p: Place): Place => (p === "home" ? "cloud" : "home");
export const placeTitle = (p: Place, model?: string | null) =>
  p === "home" ? `Runs at Home on your home AI${model ? ` (${model})` : ""}` : "Runs on the Cloud with Claude Code's or Codex's own sign-in";

/** Blank values fall back to the preset; a missing model takes the first one the server lists. */
export function fillPreset(h: Partial<HomeAi> | null | undefined, models: string[] = []): HomeAi {
  const url = (h?.baseUrl ?? "").trim().replace(/\/+$/, "");
  const effort = (h?.effort ?? "").trim().toLowerCase();
  const model = (h?.model ?? "").trim() || models[0] || "";
  return {
    baseUrl: url || HOME_AI_PRESET.baseUrl,
    model,
    effort: ["low", "medium", "high", "xhigh", "max"].includes(effort) ? effort : HOME_AI_PRESET.effort,
  };
}

/** The line under the Home switch: ready, a warning, or nothing yet. */
export function checkLine(c: HomeCheck | null): { tone: "ok" | "warn" | "err" | "muted"; text: string } {
  if (!c) return { tone: "muted", text: "Checking the home AI…" };
  if (c.go === "stop") return { tone: "err", text: c.warning || c.message };
  if (c.go === "warn") return { tone: "warn", text: c.warning || c.message };
  return { tone: "ok", text: c.models.length ? `${c.message} Models: ${c.models.join(", ")}` : c.message };
}

/** Send on Home: go, ask once to start anyway (loading or an unlisted model), or stop. */
export function startDecision(c: HomeCheck, warnedAlready: boolean): "go" | "force" | "ask" | "stop" {
  if (c.go === "stop") return "stop";
  if (c.go === "warn") return warnedAlready ? "force" : "ask";
  return "go";
}

export function loadHomeAi(): HomeAi {
  try { return fillPreset(JSON.parse(localStorage.getItem(KEY) ?? "{}")); } catch { return { ...HOME_AI_PRESET }; }
}
export function saveHomeAi(h: HomeAi) {
  try { localStorage.setItem(KEY, JSON.stringify(h)); } catch { /* storage unavailable */ }
}
