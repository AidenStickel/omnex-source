// Argus Mind builder (answer 13): "build me a timer app" starts a Code mode session in a new project folder;
// "fix my PC problem: …" reads Windows' error logs, has the local model propose steps, and runs each only after the
// owner approves it (Rust refuses dangerous steps either way). Plain code here: names, prompts, plan checks.
// Tests: tests/ui/argusMind.test.mjs.

/** "a timer app" → "Timer App"; "a website for my bakery" → "Website For My Bakery" (a safe folder name). */
export function projectName(what: string): string {
  const words = what.toLowerCase().replace(/^(me |us )?(an?|the|some) /, "").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean).slice(0, 6);
  const name = words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
  return name || "New Project";
}

/** A free folder name: "Timer App", then "Timer App 2", … */
export function freeName(name: string, taken: string[]): string {
  const low = new Set(taken.map((t) => t.toLowerCase()));
  if (!low.has(name.toLowerCase())) return name;
  for (let i = 2; i < 100; i++) if (!low.has(`${name} ${i}`.toLowerCase())) return `${name} ${i}`;
  return `${name} ${Date.now() % 100000}`;
}

/** The first message to the coding agent. */
export function buildPrompt(what: string): string {
  return `Build ${what.trim().replace(/^(me |us )/, "")} in this empty folder. Pick a simple, popular stack that runs on Windows with no paid services. Create the files, a short README with how to run it, and make sure it runs. Keep it small and working; ask me only if something is truly unclear.`;
}

// ---------------------------------------------------------------- fix my PC

export interface FixStep { describe: string; command: string; risky: boolean }
export interface FixPlan { summary: string; steps: FixStep[] }

export const FIX_SYSTEM = `You are a careful Windows technician. From the owner's problem, the recent error logs and the PC facts, find the most likely cause and propose up to 4 fix steps. Prefer safe, reversible steps (restart a service, sfc /scannow, DISM /RestoreHealth, clear a cache folder, update a driver through Windows Update). Never format, partition, change boot settings, turn off security, delete system folders or download anything. Reply with JSON only: {"summary":"one or two plain sentences","steps":[{"describe":"what it does, plainly","command":"one PowerShell command","risky":true|false}]}. Mark risky true for anything that changes system settings or needs admin.`;

export const fixPrompt = (problem: string, events: string, facts: string) => `Problem: ${problem}\n\nPC facts:\n${facts}\n\nRecent errors (last day):\n${events.slice(0, 9000)}`;

/** Steps that change the system: they always wait for the owner (the model's own "risky" mark is not trusted alone). */
const SYSTEM_CHANGE = /\b(set-|remove-|stop-|restart-|disable-|enable-|uninstall|install|reg (add|delete)|sc (config|delete|stop)|netsh|dism|sfc|chkdsk|bcdedit|del |rd |rmdir|move-item|rename-item|new-item|set-itemproperty|winget|choco)\b/i;

/** The model's JSON as a plan (null when it isn't one). Every step's risk is recomputed with plain rules. */
export function parseFixPlan(answer: string): FixPlan | null {
  const json = answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1);
  try {
    const j = JSON.parse(json);
    if (typeof j.summary !== "string" || !Array.isArray(j.steps)) return null;
    const steps = j.steps
      .filter((s: { describe?: unknown; command?: unknown }) => typeof s?.describe === "string" && typeof s?.command === "string" && s.command.trim())
      .slice(0, 4)
      .map((s: { describe: string; command: string; risky?: boolean }) => ({ describe: s.describe.trim().slice(0, 300), command: s.command.trim().slice(0, 1000), risky: !!s.risky || SYSTEM_CHANGE.test(s.command) }));
    return { summary: j.summary.trim().slice(0, 500), steps };
  } catch {
    return null;
  }
}

export const planLine = (p: FixPlan) => `${p.summary} I have ${p.steps.length} fix step${p.steps.length === 1 ? "" : "s"} ready in the Argus mind card; none run until you approve ${p.steps.length === 1 ? "it" : "each one"}.`;
