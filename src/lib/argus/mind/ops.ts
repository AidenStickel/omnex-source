// Argus Mind voice work, part 1: memory recall, answers (local first, cloud for hard ones), live answers, deep
// research and game tips. Loaded on first use (voiceOps.ts).
import { loadMind, localDay, mindApi, rawSet, setMind } from "./api.ts";
import { parseRecall, recallAnswer } from "./recall.ts";
import { cleanQuestion, cloudNote, routeFor } from "./route.ts";
import { modelLabel } from "./settings.ts";
import { NEWS_FEEDS, ddgUrl, factFromDdg, factFromWiki, forecastUrl, geoUrl, headlines, leagueOf, newsLine, parsePlace, parseScores, scoreUrl, scoresLine, weatherLine, wikiUrl } from "./live.ts";
import { gameName, mergeSources, REPORT_SYSTEM, reportDoc, reportPrompt, researchQueries, spokenSummary, TIPS_SYSTEM, tipsQuery } from "./research.ts";
import { changed, mind } from "./state.ts";
import { factSource } from "./factSource.ts";

export interface Said { say: string; quiet?: boolean }
const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : "something went wrong");
const ANSWER_SYSTEM = "You are Argus, a calm, capable desktop assistant. Answer in plain American English, briefly enough to be spoken (at most 4 sentences) unless asked for detail. Say so when you are not sure.";

/** Records one turn in the memory (when memory is on). Never throws. */
export async function recordTurn(role: "you" | "argus", text: string, source: "voice" | "chat" | "phone") {
  try {
    const { s } = await loadMind();
    if (!s.memory || !text.trim()) return;
    await mindApi.memAdd(role, source, text, localDay());
  } catch {
    // memory is best effort: a failed save never breaks a conversation
  }
}

export async function recall(question: string): Promise<Said> {
  const r = parseRecall(question);
  const hits = await mindApi.memSearch(r.query, r.window?.since ?? 0, r.window?.until ?? 0, 20);
  return { say: recallAnswer(r, hits) };
}

/** Any question: local first; hard ones (or "ask Claude …") go to the cloud through the plan sign-in, said aloud. */
export async function answer(question: string, opts: { forceCloud?: boolean } = {}): Promise<Said> {
  const { s } = await loadMind();
  const q = cleanQuestion(question);
  const r = opts.forceCloud && s.cloud !== "never" ? { where: "cloud" as const, model: s.cloudModel, why: "you asked" } : routeFor(s, question);
  if (r.where === "ask") return { say: `That's a hard one. Say “ask Claude ${q.slice(0, 60)}” to send it to ${modelLabel(r.model)}, or “answer locally” to keep it here.` };
  if (r.where === "cloud") {
    try {
      const a = await mindApi.ask(r.model, "cloud", ANSWER_SYSTEM, q, 700);
      mind.lastCloud = q;
      return { say: `${cloudNote(r.model)} ${a.trim()}` };
    } catch (e) {
      const local = await mindApi.ask(s.localModel, "local", ANSWER_SYSTEM, q, 500).catch(() => "");
      return { say: local ? `${modelLabel(r.model)} didn't answer (${errText(e)}), so here's mine: ${local.trim()}` : `I couldn't reach ${modelLabel(r.model)}: ${errText(e)}` };
    }
  }
  const a = await mindApi.ask(r.model, "local", ANSWER_SYSTEM, q, 500);
  return { say: a.trim() };
}

// ---------------------------------------------------------------- live answers

export async function weather(where: string, tomorrow = false): Promise<Said> {
  const { s } = await loadMind();
  const city = where.trim() || s.city;
  if (!city) return { say: "Which town should I check? Say “my city is …” and I'll remember it." };
  const place = parsePlace(await mindApi.feed(geoUrl(city)));
  if (!place) return { say: `I couldn't find ${city}.` };
  const line = weatherLine(await mindApi.feed(forecastUrl(place.lat, place.lon, s.units)), place.name, tomorrow);
  return { say: line ?? "The weather service didn't answer." };
}

export async function setCity(city: string): Promise<Said> {
  const c = city.trim().replace(/\.$/, "");
  if (!c) return { say: "Which city?" };
  await setMind("city", c.replace(/\b\w/g, (x) => x.toUpperCase()));
  return { say: `Got it, I'll use ${c} for the weather.` };
}

export async function news(): Promise<Said> {
  const { s } = await loadMind();
  const rss = await mindApi.feed(NEWS_FEEDS[s.news] ?? NEWS_FEEDS.bbc);
  return { say: newsLine(headlines(rss, 3)) ?? "I couldn't get the headlines." };
}

export async function scores(text: string, team: string): Promise<Said> {
  const league = leagueOf(text);
  const leagues = league ? [league] : ["nfl", "nba", "nhl", "mlb", "college football"];
  const lists = await Promise.all(leagues.map((l) => mindApi.feed(scoreUrl(l)).then(parseScores).catch(() => [])));
  const games = lists.flat();
  const line = scoresLine(games, team);
  if (line) return { say: line };
  return { say: team ? `I don't see a game for ${team} today.` : "No games on that scoreboard right now." };
}

export async function fact(q: string): Promise<Said> {
  const { s, raw } = await loadMind();
  const src = factSource(raw["argus.knowledge"], q);
  const topic = src.topic;
  if (!src.web) {
    const { wikiFacts } = await import("../../convo/offlineWiki.ts");
    const notes = await wikiFacts(topic);
    const prompt = notes ? `Using these notes, answer in two sentences: ${topic}\n\nNotes: ${notes}` : `In two sentences: ${topic}`;
    const local = await mindApi.ask(s.localModel, "local", ANSWER_SYSTEM, prompt, 300).catch(() => "");
    if (local.trim()) return { say: local.trim() };
    if (notes) return { say: notes.split(/(?<=[.!?])\s+/).slice(0, 2).join(" ") };
    return { say: "I don't have that offline. Say “look it up online” and I'll check the web." };
  }
  const ddg = factFromDdg(await mindApi.feed(ddgUrl(topic)).catch(() => ""));
  if (ddg) return { say: ddg };
  const wiki = factFromWiki(await mindApi.feed(wikiUrl(topic.replace(/^(who|what) (is|was|are) (a |an |the )?/i, ""))).catch(() => ""));
  if (wiki) return { say: wiki };
  return answer(`In two sentences: ${topic}`);
}

// ---------------------------------------------------------------- deep research and game tips

export async function research(topic: string, speak: (t: string) => void): Promise<Said> {
  const t = topic.trim().replace(/[?.!]+$/, "");
  if (!t) return { say: "What should I research?" };
  const { s } = await loadMind();
  speak(`Researching ${t}. I'll read a few sources and write it up; this takes a minute or two.`);
  const lists = await Promise.all(researchQueries(t).map((q) => mindApi.web(q).catch(() => [])));
  const sources = mergeSources(lists, 8);
  if (!sources.length) return { say: `I couldn't find sources on ${t}. The web search may be busy; try again in a minute.` };
  const body = await mindApi.ask(s.localModel, "local", REPORT_SYSTEM, reportPrompt(t, sources), 2000);
  const doc = reportDoc(t, body, sources, modelLabel(s.localModel));
  const saved = await mindApi.saveDoc(doc.title, doc.markdown).catch(() => null);
  mind.report = { title: doc.title, docId: saved?.id ?? "", at: Date.now() };
  changed();
  return { say: `${spokenSummary(body)} The full report with ${sources.length} sources is saved in Documents as “${doc.title}”.` };
}

export async function gameTips(question: string): Promise<Said> {
  const sense = await mindApi.sense().catch(() => null);
  const game = sense ? gameName(sense.frontTitle, sense.frontExe) : "";
  if (!game) return { say: "I don't see a game in front. Say “tips for” and the game's name." };
  return tipsFor(game, question);
}

export async function tipsFor(game: string, question: string): Promise<Said> {
  const { s } = await loadMind();
  const sources = await mindApi.web(tipsQuery(game, question)).catch(() => []);
  if (!sources.length) return { say: `I couldn't find guides for ${game} right now.` };
  const a = await mindApi.ask(s.localModel, "local", TIPS_SYSTEM, `Game: ${game}\nQuestion: ${question || "best beginner tips"}\n\n${sources.slice(0, 4).map((x) => `${x.title}\n${x.text.slice(0, 2500)}`).join("\n\n")}`, 300);
  return { say: a.trim() };
}

export async function memoryToggle(on: boolean): Promise<Said> {
  await setMind("memory", on);
  return { say: on ? "I'll remember our conversations again." : "I've stopped remembering our conversations. What's saved stays until you delete it." };
}

export async function forgetToday(): Promise<Said> {
  const n = await mindApi.memDeleteDay(localDay());
  return { say: n ? `Deleted ${n} things from today.` : "Nothing saved today." };
}

export async function forgetAll(confirmed: boolean): Promise<Said> {
  if (!confirmed) return { say: "Say “yes, delete all memory” to delete every conversation I remember." };
  const n = await mindApi.memClear();
  return { say: `Deleted ${n} remembered turns. I start fresh.` };
}

export const keepCloudOff = async (on: boolean): Promise<Said> => {
  await setMind("cloud", on ? "never" : "hard");
  return { say: on ? "I'll keep everything on this PC, even hard questions." : "Hard questions can go to the cloud again, and I'll say when they do." };
};

export const saveRaw = rawSet;
