// Argus Mind research (answers 12 and 14): "deep research <topic>" reads the web with Omnex's key-less search,
// has the local model (qwen4:35b-a3b, thinking off) write a cited report, and saves it as a Document; game tips look
// up guides for the game in front. The prompts and the report layout are plain code. Tests: tests/ui/argusMind.test.mjs.

export interface Source { n: number; title: string; url: string; snippet: string; text: string }

/** Three searches for a topic: the topic, its latest news, and a guide or explainer. */
export function researchQueries(topic: string, year = new Date().getFullYear()): string[] {
  const t = topic.trim();
  return [t, `${t} latest ${year}`, `${t} explained guide`];
}

/** Sources from several searches, numbered once each (same address = same source). */
export function mergeSources(lists: Source[][], max = 8): Source[] {
  const out: Source[] = [];
  for (const l of lists) for (const s of l) if (out.length < max && !out.some((o) => o.url === s.url)) out.push({ ...s, n: out.length + 1 });
  return out;
}

export const REPORT_SYSTEM = "You write clear research reports in plain American English. Use only the numbered sources given. Cite them inline like [1] or [2][3]. Structure: a 2–3 sentence summary, then short sections with headings (## ...), then 'Open questions' if the sources disagree or leave gaps. Never invent facts, numbers or sources. No preamble.";

/** The text the model reads: the topic, then each source's title, address and page text (cut to fit). */
export function reportPrompt(topic: string, sources: Source[], perSource = 3000): string {
  const blocks = sources.map((s) => `[${s.n}] ${s.title}\n${s.url}\n${(s.text || s.snippet).slice(0, perSource)}`);
  return `Topic: ${topic}\n\nSources:\n\n${blocks.join("\n\n")}\n\nWrite the report now.`;
}

/** The saved Document: title, the date, the model's report, and the numbered source list. */
export function reportDoc(topic: string, body: string, sources: Source[], model: string, at = Date.now()): { title: string; markdown: string } {
  const title = `Research: ${topic.trim().replace(/^./, (c) => c.toUpperCase())}`.slice(0, 120);
  const date = new Date(at).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const refs = sources.map((s) => `[${s.n}] ${s.title}. Available: ${s.url}`).join("\n\n");
  return { title, markdown: `# ${title}\n\n*${date} · written by ${model} from ${sources.length} web sources*\n\n${body.trim()}\n\n## References\n\n${refs}\n` };
}

/** The first sentence or two of the report, to say aloud. */
export function spokenSummary(body: string): string {
  const plain = body.replace(/^#+ .*$/gm, "").replace(/\s*\[\d+\]/g, "").replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
  return (plain.match(/[^.!?]+[.!?]+/g) ?? [plain]).slice(0, 2).map((x) => x.trim()).join(" ");
}

// ---------------------------------------------------------------- game tips

/** Launchers and tools that aren't games. */
const NOT_GAMES = /^(steam|steamwebhelper|epicgameslauncher|riotclientservices|riot client|eadesktop|ea app|galaxyclient|gog galaxy|battle\.net|discord|obs64|explorer|omnex|chrome|msedge|firefox|code)$/i;

/** The game's name from the window in front: the title first ("ELDEN RING™" → "Elden Ring"), else the program. */
export function gameName(frontTitle: string, frontExe: string): string {
  const exe = frontExe.split(/[\\/]/).pop()?.replace(/\.exe$/i, "") ?? "";
  if (NOT_GAMES.test(exe)) return "";
  const title = frontTitle.replace(/[™®©]/g, "").replace(/\s+[-–|]\s+.*$/, "").replace(/\s*\(.*?\)\s*$/, "").trim();
  const pick = title.length >= 2 && title.length <= 60 ? title : exe.replace(/[-_]?(win64|shipping|x64|dx1[12]|vk)$/gi, "").replace(/[-_]+/g, " ");
  return pick === pick.toUpperCase() ? pick.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : pick;
}

/** "how do I beat the first boss" in Elden Ring → a guide search. */
export const tipsQuery = (game: string, question: string) => `${game} ${question.trim() || "tips for beginners"} guide`;

export const TIPS_SYSTEM = "You are a gaming coach. Answer the player's question about the named game using only the sources given. Reply in 2–4 short spoken sentences, concrete and practical, no spoilers beyond what was asked, no lists, no citations.";
