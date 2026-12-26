// Companion game Part 5: the trivia quiz. Ten questions (tunable) on a topic: the built-in bank, the owner's offline
// wikis (Library articles named from their own passages) or the owner's projects (Omnex's releases and the project
// list). Click a choice, say it ("B", "the second one", "Paris") or type it; voice-only play asks open questions.
// Points for difficulty, speed and streaks; two players take turns. The home AI may add a few fresh questions and
// judge an open answer the fuzzy check refused (when "Home AI adds questions" is on); everything works without it.
import { invoke } from "@tauri-apps/api/core";
import { BANK, checkAnswer, choicesFor, levelFor, pickQuestions, projectQuestions, scoreFor, shown, TOPICS, wikiQuestion, type Q, type Topic } from "./trivia";
import { matches, norm, pickChoice } from "./fuzzy";
import { askAi, jsonIn, opNum, p5 } from "./kit";
import { tune } from "../../companion/tune";
import type { Game, GameCtx } from "./host";

const SEEN_KEY = "omnex.games.triviaSeen";
const loadSeen = () => {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]"));
  } catch {
    return new Set<string>();
  }
};
const saveSeen = (s: Set<string>) => {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...s].slice(-600)));
  } catch {
    // private mode
  }
};

/** Questions from the Library: a few searches on words from the bank's answers, each made into "name the article". */
async function wikiQuestions(n: number, rnd: () => number): Promise<Q[]> {
  const seeds = BANK.map((q) => shown(q.a)).filter((a) => /^[A-Z][a-z]+( [A-Z][a-z]+)?$/.test(a));
  const out: Q[] = [];
  const titles: string[] = [];
  for (let i = 0; i < n * 3 && out.length < n; i++) {
    const seed = seeds[Math.floor(rnd() * seeds.length) % seeds.length];
    const r = await invoke<{ hits: { kind: string; title: string; snippet: string }[] }>("search_everything", { query: seed, kinds: ["library"], limit: 6 }).catch(() => null);
    const hits = (r?.hits ?? []).filter((h) => h.kind === "library");
    titles.push(...hits.map((h) => h.title.replace(/\s*\([^)]*\)\s*$/, "")));
    const q = wikiQuestion(hits, rnd, titles.slice(-12).reverse());
    if (q && !out.some((x) => x.a === q.a)) out.push(q);
  }
  return out;
}

async function projectQs(rnd: () => number): Promise<Q[]> {
  const [{ RELEASES }, { workspaces }] = await Promise.all([import("../../roadmap"), import("../../api")]);
  const projects = await workspaces.projects().catch(() => []);
  return projectQuestions(RELEASES.map((r) => ({ id: r.id, name: r.name })), projects.map((p) => ({ name: p.name, description: p.description })), rnd);
}

const AI_SYSTEM = "You write one trivia question. Answer with JSON only: {\"q\": question ending in ?, \"a\": short answer, \"wrong\": [three short wrong answers]}. Keep it factual, clean and unambiguous.";

export function triviaGame(ctx: GameCtx): Game {
  const two = ctx.players === 2;
  const count = tune("game.trivia.count");
  const limit = tune("game.trivia.secs") * 1000;
  const showChoices = tune("game.trivia.choices") && !ctx.voice;
  let topic = (TOPICS.find((t) => t.id === ctx.arg)?.id ?? tune("game.trivia.topic")) as Topic | "all";
  const seen = loadSeen();
  let qs: Q[] = [];
  let n = 0;
  let q: Q | null = null;
  let choices: string[] = [];
  let t0 = 0;
  let phase: "load" | "ask" | "check" | "pause" | "done" = "load";
  let waitUntil = 0;
  const pts: [number, number] = [0, 0];
  const right: [number, number] = [0, 0];
  let streak = 0;
  let turn = 0;
  const level = () => levelFor("adaptive", ctx.strength());
  const label = () => TOPICS.find((t) => t.id === topic)?.label ?? "Everything";
  const score = () => (two ? `P1 ${pts[0]} : ${pts[1]} P2` : `${pts[0]} pts`);

  const load = async () => {
    if (topic === "wiki" || topic === "projects") {
      const got = topic === "wiki" ? await wikiQuestions(count, ctx.rnd).catch(() => []) : await projectQs(ctx.rnd).catch(() => []);
      if (got.length >= 3) qs = got.slice(0, count);
      else {
        ctx.say(topic === "wiki" ? "I couldn't find enough in your offline wikis, so here's a general quiz." : "I don't know enough about your projects yet, so here's a general quiz.");
        topic = "all";
      }
    }
    if (!qs.length) qs = pickQuestions(BANK, { topic, level: level(), n: count, seen, rnd: ctx.rnd });
    saveSeen(seen);
    if (phase === "done") return;
    phase = "pause";
    waitUntil = performance.now() + 2200;
    void addAi();
  };

  // A few fresh questions from the home AI replace later built-in ones (when it's running and allowed).
  const addAi = async () => {
    if (topic === "wiki" || topic === "projects") return;
    const want = Math.round(count * tune("game.trivia.aiShare"));
    for (let i = 0; i < want && phase !== "done"; i++) {
      const about = topic === "all" ? "any topic" : label();
      const j = jsonIn<{ q?: string; a?: string; wrong?: string[] }>(await askAi(AI_SYSTEM, `Topic: ${about}. Difficulty ${level()} of 3. Not one of these: ${qs.slice(0, 5).map((x) => x.q).join(" | ")}`));
      const wrong = (j?.wrong ?? []).map(String).filter((w) => w && !matches(w, String(j?.a ?? "")));
      if (!j?.q || !j.a || !j.q.trim().endsWith("?") || wrong.length < 3 || j.q.length > 220) continue;
      const at = Math.min(qs.length - 1, n + 2 + Math.floor(ctx.rnd() * Math.max(1, qs.length - n - 2)));
      if (at > n) qs[at] = { q: j.q.trim(), a: String(j.a).trim(), wrong: wrong.slice(0, 3), level: level(), topic: (topic === "all" ? "science" : topic) as Topic };
    }
  };

  const ask = (now: number) => {
    if (n >= qs.length) return finish();
    q = qs[n++];
    choices = showChoices ? choicesFor(q, ctx.rnd) : [];
    t0 = now;
    phase = "ask";
    ctx.anim("guessing", "thinking");
    const who = two ? `Player ${turn + 1}: ` : "";
    ctx.card({ big: `Question ${n} of ${qs.length}`, line: who + q.q, choices: choices.length ? choices : undefined, right: undefined, picked: undefined, timer: 1, score: score(), hint: label(), input: showChoices ? undefined : "Type your answer" });
    const spoken = ctx.voice && q.topic === "wiki" ? q.q.replace(/____/g, "blank") : q.q;
    ctx.say(who + spoken, true);
    ctx.listen(spoken);
  };

  const result = (ok: boolean, now: number, picked?: number, timeUp = false) => {
    if (!q) return;
    const ans = shown(q.a);
    if (ok) {
      pts[turn] += scoreFor(q.level, now - t0, limit, streak);
      right[turn]++;
      streak++;
      ctx.anim(streak >= 3 ? "victory" : "happy", "happy");
      ctx.say(streak > 0 && streak % 3 === 0 ? `${p5.right()} ${p5.streak(streak)}` : p5.right());
    } else {
      streak = 0;
      ctx.anim("shakeno", "sorry");
      ctx.say(timeUp ? p5.timeUp(ans) : p5.wrong(ans), true);
    }
    ctx.card({ line: `${q.q} ${ok ? "✓" : "→ " + ans}`, right: choices.length ? choices.indexOf(ans) : undefined, picked, timer: undefined, score: score() });
    q = null;
    phase = "pause";
    waitUntil = now + (ctx.voice ? 2600 : 2000);
    if (two) turn = 1 - turn;
  };

  const answer = async (said: string, picked?: number) => {
    if (phase !== "ask" || !q) return false;
    const now = performance.now();
    if (/^(skip|pass|next)( question| one)?$/.test(norm(said))) return result(false, now), true;
    if (/^(repeat|again|say (that|it) again|what was the question)/.test(norm(said))) {
      ctx.say(q.q, true);
      ctx.listen(q.q);
      return true;
    }
    let ok = checkAnswer(q, said, choices);
    if (!ok && !choices.length && tune("game.ai")) {
      const cur = q;
      phase = "check";
      const v = await askAi("You check quiz answers. Reply with only yes or no.", `Question: ${cur.q}\nCorrect answer: ${cur.a.split("/").join(" or ")}\nPlayer said: ${JSON.stringify(said.slice(0, 120))}\nIs the player's answer correct?`);
      if (phase !== "check" || q !== cur) return true;
      phase = "ask";
      ok = /^\s*yes\b/i.test(v ?? "");
    }
    result(ok, performance.now(), picked ?? (choices.length ? pickChoice(said, choices) : undefined));
    return true;
  };

  const finish = () => {
    phase = "done";
    ctx.card({ choices: undefined, input: undefined, timer: undefined });
    if (two) {
      const w = pts[0] === pts[1] ? 0 : pts[0] > pts[1] ? 1 : 2;
      return ctx.end({ game: "trivia", result: "done", score: pts[0], p2: pts[1], me: right[0], him: right[1] }, `Player 1 ${pts[0]}, player 2 ${pts[1]}. ${w ? `Player ${w} wins!` : "A tie!"}`);
    }
    const share = right[0] / Math.max(1, qs.length);
    ctx.end({ game: "trivia", result: share >= 0.7 ? "win" : "done", score: pts[0], margin: Math.max(-1, Math.min(1, (share - 0.6) * 2.5)) }, `You got ${right[0]} of ${qs.length} right, ${pts[0]} points!`);
  };

  return {
    needs: {},
    hearAll: true,
    start() {
      ctx.card({ big: "Trivia quiz", line: `Topic: ${label()}. Getting the questions ready…`, cam: false });
      ctx.say(`Trivia time! ${label()}.${two ? " Two players, take turns." : ""}`, true);
      void load();
    },
    tick(now) {
      if (phase === "pause" && now >= waitUntil) return ask(now);
      if (phase !== "ask") return;
      const left = 1 - (now - t0) / limit;
      ctx.card({ timer: Math.max(0, left) });
      if (left <= 0) result(false, now, undefined, true);
    },
    onCam() {},
    onSaid(text) {
      if (phase !== "ask") return false;
      void answer(text);
      return true;
    },
    async command(op) {
      const i = opNum(op, "pick");
      if (i !== null && choices[i]) void answer(choices[i], i);
      return "";
    },
    stop() {
      phase = "done";
    },
  };
}
