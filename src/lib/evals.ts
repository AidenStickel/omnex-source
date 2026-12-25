// N178 Graded benchmark: plain helpers for the Local AI Center card and "Save as test" in chats.
// Grading itself happens in Rust (src-tauri/src/evals.rs) with plain code; these only build and show.

export type Check =
  | { kind: "number"; want: number; tol?: number }
  | { kind: "match"; all: string[]; none?: string[] }
  | { kind: "json"; keys?: Record<string, string> }
  | { kind: "lines"; count: number; pattern: string }
  | { kind: "code"; name: string; cases: unknown[] }
  | { kind: "tool"; name: string; args?: Record<string, string> };

export type Settings = { thinking: string; temperature: number | null; maxTokens?: number };
export type Target = { providerId: string; model: string; settings: Settings };
export type GroupScore = { group: string; label: string; passed: number; counted: number };
export type Summary = { batch: string; providerId: string; model: string; settings: Settings; passed: number; counted: number; skipped: number; errors: number; percent: number; seconds: number; at: number; groups: GroupScore[] };
export type Comparison = { win: number; loss: number; verdict: "better" | "worse" | "same"; p: number };
export type Report = { batch: string; summaries: Summary[]; comparison: Comparison | null };
export type Question = { id: string; group: string; prompt: string; check: Check; tools: unknown[]; builtin: boolean };

/** How a saved question is graded, in plain words. */
export const GRADE_HOW = [
  { id: "number", label: "The number is" },
  { id: "words", label: "It contains these words" },
  { id: "exact", label: "The answer is exactly" },
  { id: "json", label: "It is valid JSON" },
  { id: "unsure", label: "It says it doesn't know" },
] as const;
export type GradeHow = (typeof GRADE_HOW)[number]["id"];

/** The words that count as "I don't know" (case ignored). */
export const UNSURE = "not stated|don'?t know|do not know|not (?:say|said|mention|mentioned|given|provided|specified)|can'?t (?:tell|know)|cannot (?:tell|know)|unknown|no information";

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The last number in a text (commas removed): the same rule the grader uses. */
export function lastNumber(s: string): number | null {
  const all = s.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/g);
  return all ? Number(all[all.length - 1]) : null;
}

/** Removes the AI's thinking, as the grader does. */
export function withoutThinking(s: string): string {
  let t = s.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const close = t.toLowerCase().lastIndexOf("</think>");
  if (close >= 0) t = t.slice(close + 8);
  const open = t.toLowerCase().indexOf("<think>");
  if (open >= 0) t = t.slice(0, open);
  return t.trim();
}

/** A first guess at the expected answer, from the AI's answer in the chat. */
export function suggestExpected(how: GradeHow, answer: string): string {
  const a = withoutThinking(answer);
  if (how === "number") { const n = lastNumber(a); return n === null ? "" : String(n); }
  if (how === "exact") return a.split("\n")[0]?.trim().slice(0, 200) ?? "";
  return "";
}

/** The check for a saved question, or what is missing. */
export function buildCheck(how: GradeHow, expected: string): { check: Check } | { error: string } {
  const e = expected.trim();
  switch (how) {
    case "number": {
      const n = Number(e.replace(/,/g, ""));
      if (!e || !Number.isFinite(n)) return { error: "Type the expected number." };
      return { check: { kind: "number", want: n, tol: 0 } };
    }
    case "words": {
      const words = e.split(",").map((w) => w.trim()).filter(Boolean);
      if (!words.length) return { error: "Type the words, separated by commas." };
      return { check: { kind: "match", all: words.map(escapeRegex), none: [] } };
    }
    case "exact":
      if (!e) return { error: "Type the expected answer." };
      return { check: { kind: "match", all: [`^${escapeRegex(e.replace(/\.$/, ""))}\\.?$`], none: [] } };
    case "json":
      return { check: { kind: "json", keys: {} } };
    case "unsure":
      return { check: { kind: "match", all: [UNSURE], none: [] } };
  }
}

/** "qwen3.5-4b · thinking off · temperature 0.7" */
export function targetName(t: { model: string; settings: Settings }): string {
  const parts = [t.model];
  if (t.settings.thinking) parts.push(`thinking ${t.settings.thinking}`);
  if (t.settings.temperature !== null && t.settings.temperature !== undefined) parts.push(`temperature ${t.settings.temperature}`);
  return parts.join(" · ");
}

export function scoreText(s: Summary): string {
  if (!s.counted) return "Nothing counted";
  return `${s.percent}% (${s.passed} of ${s.counted})`;
}

/** The comparison in one plain sentence. B is the second model, A the first. */
export function verdictText(c: Comparison, a: string, b: string): string {
  if (c.win + c.loss === 0) return `${a} and ${b} passed and failed the same answers.`;
  const tally = `${b} got ${c.win} right that ${a} missed, and missed ${c.loss} that ${a} got right`;
  if (c.verdict === "better") return `${b} is better than ${a}: ${tally}. That is more than luck.`;
  if (c.verdict === "worse") return `${b} is worse than ${a}: ${tally}. That is more than luck.`;
  return `No clear difference: ${tally}. Luck can explain that.`;
}

/** "12 of 84 answers · about 3 min left" */
export function progressText(done: number, total: number, startedAt: number, now: number): string {
  const head = `${done} of ${total} answers`;
  if (done <= 0 || done >= total) return head;
  const left = ((now - startedAt) / done) * (total - done) / 1000;
  const eta = left < 60 ?`${Math.max(1, Math.round(left))} s` : `${Math.round(left / 60)} min`;
  return `${head} · about ${eta} left`;
}
