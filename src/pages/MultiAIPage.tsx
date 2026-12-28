// Multi-AI (release 4.9): one prompt, several models.
// Compare (43) · Blind (F54) · Debate (45) · Consensus (46) · Review chain (55)
// · Structured output (F56) · Long input (F59) · Models: leaderboard (59),
// capability cards (F58), provider presets (F60) · Settings (51–53, F57).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorText, formatTokens, formatUsd, NAVIGATE } from "../lib/api";
import {
  multi,
  parseKey,
  targetKey,
  type Card,
  type Estimate,
  type MultiMode,
  type MultiRequest,
  type Persona,
  type Preset,
  type Score,
  type Step,
} from "../lib/multi";
import { ModelPicker } from "../components/ModelPicker";
import { MultiAISettingsCard } from "../components/MultiAISettingsCard";
import { askYes } from "../lib/ask";
import "../multi.css";

type Tab = MultiMode | "models" | "settings";

const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: "compare", label: "Compare", hint: "Send one prompt to 2–4 models and read the answers side by side." },
  { id: "blind", label: "Blind", hint: "Two models, names hidden. Vote for the better answer, then see who wrote it." },
  { id: "debate", label: "Debate", hint: "Two models take turns; each sees the other's last answer. An optional judge sums up." },
  { id: "consensus", label: "Consensus", hint: "Several models answer; a chosen model merges them and lists agreements and disagreements." },
  { id: "review", label: "Review chain", hint: "The first model answers; each next model checks the previous answer and improves it." },
  { id: "structured", label: "Structured", hint: "Ask for JSON matching your schema. Omnex validates it and retries once on failure." },
  { id: "chunked", label: "Long input", hint: "Split a text that is too long for the model into parts, process each, then merge." },
  { id: "models", label: "Models", hint: "Leaderboard from your runs and votes, capability cards, and provider presets." },
  { id: "settings", label: "Settings", hint: "Local-First, automatic fallback, router rules and personas." },
];

// Local first (2026-12-28): the owner's smart and quick local models; the installed local models replace them on open.
const DEFAULTS = ["ollama::qwen4:35b-a3b", "ollama::qwen3:4b", "ollama::qwen3:1.7b", "ollama::qwen4:35b-a3b"];
const SAMPLE_SCHEMA = `{
  "type": "object",
  "required": ["title", "tags"],
  "properties": {
    "title": { "type": "string" },
    "tags": { "type": "array", "items": { "type": "string" }, "maxItems": 5 }
  }
}`;

function targetCount(mode: MultiMode) {
  switch (mode) {
    case "blind":
    case "debate":
      return { min: 2, max: 2 };
    case "structured":
    case "chunked":
      return { min: 1, max: 1 };
    default:
      return { min: 2, max: 4 };
  }
}

function seconds(ms: number) {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`;
}

function StepMeta({ s }: { s: Step }) {
  return (
    <span className="muted small">
      {seconds(s.latencyMs)} · {formatTokens(s.inputTokens)} in · {formatTokens(s.outputTokens)} out · {formatUsd(s.costUsd)}
    </span>
  );
}

function Votes({ s, votes, onVote }: { s: Step; votes: Record<string, number>; onVote: (id: string, v: number) => void }) {
  if (!s.runId) return null;
  const v = votes[s.runId] ?? 0;
  return (
    <span className="vote-buttons">
      <button className={"link-btn" + (v === 1 ? " vote-on" : "")} onClick={() => onVote(s.runId!, v === 1 ? 0 : 1)} aria-label="Thumbs up" title="Good answer">
        👍
      </button>
      <button className={"link-btn" + (v === -1 ? " vote-on" : "")} onClick={() => onVote(s.runId!, v === -1 ? 0 : -1)} aria-label="Thumbs down" title="Bad answer">
        👎
      </button>
    </span>
  );
}

export function MultiAIPage() {
  const [tab, setTab] = useState<Tab>("compare");
  const mode: MultiMode | null = tab === "models" || tab === "settings" ? null : tab;
  const [prompt, setPrompt] = useState("");
  const [targets, setTargets] = useState<string[]>(DEFAULTS.slice(0, 2));
  const [judge, setJudge] = useState(DEFAULTS[0]);
  useEffect(() => {
    void import("../lib/smartPickRt").then((m) => m.localModels()).then((l) => {
      if (!l.length) return;
      setTargets((t) => (t.join() === DEFAULTS.slice(0, 2).join() ? [l[0], l[1] ?? l[0]] : t));
      setJudge((j) => (j === DEFAULTS[0] ? l[0] : j));
    }).catch(() => {});
  }, []);
  const [useJudge, setUseJudge] = useState(true);
  const [rounds, setRounds] = useState(2);
  const [reviewPrompt, setReviewPrompt] = useState("");
  const [schema, setSchema] = useState(SAMPLE_SCHEMA);
  const [longInput, setLongInput] = useState("");
  const [personaId, setPersonaId] = useState("");
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [useFallback, setUseFallback] = useState(true);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [estError, setEstError] = useState<string | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [finalText, setFinalText] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [votes, setVotes] = useState<Record<string, number>>({});
  const [blindOrder, setBlindOrder] = useState<number[]>([0, 1]);
  const [revealed, setRevealed] = useState(false);
  const [improving, setImproving] = useState(false);
  const runId = useRef<string | null>(null);

  useEffect(() => {
    multi.personas().then(setPersonas).catch(() => {});
  }, [tab]);

  // Keep the number of model pickers within the mode's limits.
  useEffect(() => {
    if (!mode) return;
    const { min, max } = targetCount(mode);
    setTargets((t) => {
      let next = t.slice(0, max);
      while (next.length < min) next = [...next, DEFAULTS[next.length]];
      return next;
    });
  }, [mode]);

  const request = useMemo((): MultiRequest | null => {
    if (!mode) return null;
    const ts = targets.map(parseKey).filter((t): t is NonNullable<typeof t> => !!t);
    return {
      mode,
      prompt,
      targets: ts,
      judge: (mode === "consensus" || (mode === "debate" && useJudge)) ? parseKey(judge) : null,
      rounds,
      reviewPrompt: reviewPrompt || undefined,
      schema: mode === "structured" ? schema : undefined,
      longInput: mode === "chunked" ? longInput : undefined,
      personaId: personaId || null,
      useFallback,
    };
  }, [mode, prompt, targets, judge, useJudge, rounds, reviewPrompt, schema, longInput, personaId, useFallback]);

  // Cost Optimization (54): live estimate before sending.
  useEffect(() => {
    if (!request || !request.prompt.trim()) {
      setEstimate(null);
      setEstError(null);
      return;
    }
    const t = window.setTimeout(() => {
      multi
        .estimate(request)
        .then((e) => {
          setEstimate(e);
          setEstError(null);
        })
        .catch((e) => {
          setEstimate(null);
          setEstError(errorText(e));
        });
    }, 300);
    return () => window.clearTimeout(t);
  }, [request]);

  const onStep = useCallback((s: Step) => {
    setSteps((xs) => [...xs.filter((x) => x.index !== s.index), s].sort((a, b) => a.index - b.index));
  }, []);

  async function run() {
    if (!request || running) return;
    setError(null);
    setSteps([]);
    setFinalText(null);
    setRevealed(false);
    setVotes({});
    setBlindOrder(Math.random() < 0.5 ? [0, 1] : [1, 0]);
    let est: Estimate;
    try {
      est = await multi.estimate(request);
    } catch (e) {
      setError(errorText(e));
      return;
    }
    if (est.overBudget) {
      setError(`This run (~${formatUsd(est.totalEstCostUsd)}) would exceed the monthly budget. Raise it in Settings → Spending or pick cheaper models.`);
      return;
    }
    let allowSensitive = false;
    if (est.needsConsent) {
      if (!(await askYes("The prompt contains data the privacy firewall flags as sensitive, and some models are in the cloud. Send it anyway?"))) return;
      allowSensitive = true;
    }
    let confirmedCloud = false;
    if (est.localFirst && est.rows.some((r) => r.kind === "cloud")) {
      const names = est.rows.filter((r) => r.kind === "cloud").map((r) => r.model).join(", ");
      if (!(await askYes(`Local-First mode is on. Send to these cloud models: ${names}?`))) return;
      confirmedCloud = true;
    }
    const id = crypto.randomUUID();
    runId.current = id;
    setRunning(true);
    try {
      const res = await multi.run({ ...request, runId: id, allowSensitive, confirmedCloud }, onStep);
      setSteps(res.steps);
      setFinalText(res.finalText);
    } catch (e) {
      setError(errorText(e));
    }
    runId.current = null;
    setRunning(false);
  }

  async function improve() {
    if (!prompt.trim()) return;
    setImproving(true);
    setError(null);
    try {
      const r = await multi.improve(prompt);
      if (await askYes(`Improved by ${r.model} (local)${r.note ? ` · ${r.note}` : ""}:\n\n${r.text}\n\nUse this prompt?`)) setPrompt(r.text);
    } catch (e) {
      setError(errorText(e));
    }
    setImproving(false);
  }

  async function vote(id: string, v: number) {
    try {
      await multi.vote(id, v);
      setVotes((x) => ({ ...x, [id]: v }));
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function blindPick(winnerIdx: number | null) {
    const answers = steps.filter((s) => s.role === "answer");
    const ids = answers.map((s) => s.runId).filter((x): x is string => !!x);
    try {
      if (winnerIdx !== null) {
        const w = answers[winnerIdx]?.runId;
        if (w) {
          await multi.blindVote(w, ids.filter((x) => x !== w));
          setVotes(Object.fromEntries(ids.map((x) => [x, x === w ? 1 : -1])));
        }
      }
    } catch (e) {
      setError(errorText(e));
    }
    setRevealed(true);
  }

  const info = TABS.find((t) => t.id === tab)!;
  const limits = mode ? targetCount(mode) : { min: 0, max: 0 };

  return (
    <div className="page multi-page">
      <h1 className="pg-dup">Multi-AI</h1>
      <p className="lead">{info.hint}</p>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={"tab" + (tab === t.id ? " active" : "")} onClick={() => setTab(t.id)} disabled={running}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "models" && <ModelsTab />}
      {tab === "settings" && <MultiAISettingsCard />}

      {mode && (
        <>
          <div className="card">
            <div className="multi-targets">
              {targets.map((k, i) => (
                <div key={i} className="row multi-target">
                  <span className="muted small">{mode === "debate" ? (i === 0 ? "Model A" : "Model B") : mode === "review" ? (i === 0 ? "Answers" : `Review ${i}`) : `Model ${i + 1}`}</span>
                  <ModelPicker value={k} onChange={(v) => setTargets((t) => t.map((x, j) => (j === i ? v : x)))} disabled={running} />
                  {targets.length > limits.min && (
                    <button className="btn btn-sm btn-ghost" onClick={() => setTargets((t) => t.filter((_, j) => j !== i))} aria-label="Remove model" disabled={running}>
                      ✕
                    </button>
                  )}
                </div>
              ))}
              {targets.length < limits.max && (
                <button className="btn btn-sm" onClick={() => setTargets((t) => [...t, DEFAULTS[t.length]])} disabled={running}>
                  + Add model
                </button>
              )}
            </div>
            {(mode === "consensus" || mode === "debate") && (
              <div className="row">
                {mode === "debate" && (
                  <>
                    <label className="row toggle">
                      <input type="checkbox" checked={useJudge} onChange={(e) => setUseJudge(e.target.checked)} /> Judge summary
                    </label>
                    <label className="row">
                      Rounds
                      <input className="input rounds" type="number" min={1} max={5} value={rounds} onChange={(e) => setRounds(Math.min(5, Math.max(1, Number(e.target.value) || 1)))} />
                    </label>
                  </>
                )}
                {(mode === "consensus" || useJudge) && (
                  <>
                    <span className="muted small">{mode === "consensus" ? "Merged by" : "Judge"}</span>
                    <ModelPicker value={judge} onChange={setJudge} disabled={running} />
                  </>
                )}
              </div>
            )}
            {mode === "review" && (
              <input
                className="input"
                value={reviewPrompt}
                onChange={(e) => setReviewPrompt(e.target.value)}
                placeholder="Review instruction (default: check for errors, list problems, give the improved answer)"
                aria-label="Review instruction"
              />
            )}
            <textarea
              className="input multi-prompt"
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={mode === "chunked" ? "Instruction for every part, e.g. Summarize the key decisions" : "Your prompt"}
              aria-label="Prompt"
            />
            {mode === "structured" && (
              <textarea className="input mono multi-schema" rows={8} value={schema} onChange={(e) => setSchema(e.target.value)} aria-label="JSON Schema" />
            )}
            {mode === "chunked" && (
              <textarea className="input multi-long" rows={8} value={longInput} onChange={(e) => setLongInput(e.target.value)} placeholder="Paste the long text here" aria-label="Long text" />
            )}
            <div className="row">
              <select className="select" value={personaId} onChange={(e) => setPersonaId(e.target.value)} aria-label="Persona">
                <option value="">No persona</option>
                {personas.map((p) => (
                  <option key={p.id} value={p.id}>
                    Persona: {p.name}
                  </option>
                ))}
              </select>
              <label className="row toggle" title="Retry once on your fallback list (Settings tab) after a rate limit or outage">
                <input type="checkbox" checked={useFallback} onChange={(e) => setUseFallback(e.target.checked)} /> Fallback
              </label>
              <button className="btn" onClick={() => void improve()} disabled={improving || running || !prompt.trim()} title="Rewrite the prompt with a local model before sending">
                {improving ? "Improving…" : "✎ Improve (local)"}
              </button>
              <span className="grow" />
              {running ? (
                <button className="btn btn-danger" onClick={() => runId.current && void multi.cancel(runId.current)}>
                  ■ Stop after current step
                </button>
              ) : (
                <button className="btn btn-primary" onClick={() => void run()} disabled={!prompt.trim()}>
                  Run {info.label}
                </button>
              )}
            </div>
            <EstimatePanel estimate={estimate} error={estError} />
          </div>

          {error && (
            <div className="alert alert-error" role="alert" onClick={() => setError(null)}>
              {error}
            </div>
          )}

          <Results
            mode={mode}
            steps={steps}
            running={running}
            votes={votes}
            onVote={(id, v) => void vote(id, v)}
            blindOrder={blindOrder}
            revealed={revealed}
            onBlindPick={(i) => void blindPick(i)}
          />
          {finalText && (
            <div className="card final-answer">
              <div className="row">
                <h3 className="grow">{mode === "structured" ? "Validated JSON" : "Final answer"}</h3>
                <button className="btn btn-sm" onClick={() => void navigator.clipboard.writeText(finalText)}>
                  Copy
                </button>
              </div>
              <div className={"step-text" + (mode === "structured" ? " mono" : "")}>{finalText}</div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function EstimatePanel({ estimate, error }: { estimate: Estimate | null; error: string | null }) {
  if (error) return <p className="muted small">{error}</p>;
  if (!estimate) return <p className="muted small">Type a prompt to see the estimated cost.</p>;
  const e = estimate;
  return (
    <div className="estimate">
      <div className="small">
        <strong>Estimate:</strong> {e.calls} request{e.calls === 1 ? "" : "s"} · ~{formatUsd(e.totalEstCostUsd)}
        {e.unpricedCalls > 0 && ` + ${e.unpricedCalls} with unknown price`}
        {e.chunks ? ` · ${e.chunks} part${e.chunks === 1 ? "" : "s"}` : ""} · budget {formatUsd(e.budget.spentUsd)} of {e.budget.limitUsd === null ? "no limit" : formatUsd(e.budget.limitUsd)}
        {e.overBudget && <span className="badge badge-error">over budget</span>}
        {e.needsConsent && <span className="badge badge-error">sensitive data</span>}
      </div>
      <table className="table small">
        <tbody>
          {e.rows.map((r) => (
            <tr key={`${r.providerId}::${r.model}`} className={r.blocked ? "dim" : ""}>
              <td>
                <span className={`badge badge-${r.kind ?? "local"}`}>{r.kind ?? "?"}</span> {r.model}
              </td>
              <td>
                {r.calls}× · ~{formatTokens(r.estInputTokens)} in
              </td>
              <td>{r.priceKnown ? formatUsd(r.estCostUsd) : "price unknown"}</td>
              <td className="muted">
                {r.blocked ?? (!r.fits ? `may not fit (${formatTokens(r.contextTokens)} context)` : r.needsConfirm ? "needs your OK (Local-First)" : "ok")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {e.cheapest && (
        <p className="muted small">
          💡 Cheapest capable model: <strong>{e.cheapest.model}</strong> ({e.cheapest.estCostUsd === null ? "price unknown" : `~${formatUsd(e.cheapest.estCostUsd)} per answer`}). {e.cheapest.reason}.
        </p>
      )}
      <p className="muted small">Estimates use ~4 characters per token and assume 500-token answers.</p>
    </div>
  );
}

function Results(props: {
  mode: MultiMode;
  steps: Step[];
  running: boolean;
  votes: Record<string, number>;
  onVote: (id: string, v: number) => void;
  blindOrder: number[];
  revealed: boolean;
  onBlindPick: (i: number | null) => void;
}) {
  const { mode, steps } = props;
  if (steps.length === 0) return props.running ? <p className="muted">Waiting for the first answer…</p> : null;
  const side = mode === "compare" || mode === "blind" || mode === "consensus";
  const answers = side ? steps.filter((s) => s.role === "answer") : [];
  const rest = side ? steps.filter((s) => s.role !== "answer") : steps;
  const card = (s: Step, title: string, hide = false, key: string | number = s.index) => (
    <div key={key} className={"card step-card" + (s.error ? " step-error" : "")}>
      <div className="row">
        <strong className="grow">{title}</strong>
        {!hide && <StepMeta s={s} />}
        {!hide && mode !== "blind" && <Votes s={s} votes={props.votes} onVote={props.onVote} />}
      </div>
      {!hide && <div className="muted small">{s.providerId} · {s.model}</div>}
      {s.note && !hide && <div className="step-note small">{s.note}</div>}
      {s.error ? <div className="error-text small">{s.error}</div> : <div className="step-text">{s.text}</div>}
    </div>
  );
  return (
    <>
      {side && mode === "blind" ? (
        <>
          <div className="answers-grid cols-2">
            {props.blindOrder.map((idx, pos) => {
              const s = answers[idx];
              if (!s) return <div key={`b${pos}`} className="card muted">Waiting…</div>;
              const name = pos === 0 ? "Answer A" : "Answer B";
              return card(s, props.revealed ? `${name} · ${s.model}` : name, !props.revealed, `b${pos}`);
            })}
          </div>
          {!props.running && answers.length === 2 && !props.revealed && (
            <div className="row blind-vote">
              <button className="btn btn-primary" onClick={() => props.onBlindPick(props.blindOrder[0])}>
                A is better
              </button>
              <button className="btn btn-primary" onClick={() => props.onBlindPick(props.blindOrder[1])}>
                B is better
              </button>
              <button className="btn" onClick={() => props.onBlindPick(null)}>
                Tie · just reveal
              </button>
            </div>
          )}
        </>
      ) : (
        side && <div className={`answers-grid cols-${Math.min(4, Math.max(2, answers.length))}`}>{answers.map((s) => card(s, s.label))}</div>
      )}
      {rest.length > 0 && (
        <div className="chain">
          {rest.map((s) => card(s, s.round ? `Round ${s.round} · ${s.label}` : s.label))}
        </div>
      )}
    </>
  );
}

function ModelsTab() {
  const [scores, setScores] = useState<Score[]>([]);
  const [days, setDays] = useState(30);
  const [cards, setCards] = useState<Card[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    multi.leaderboard(days).then(setScores).catch((e) => setMsg(errorText(e)));
  }, [days]);
  useEffect(() => {
    multi.cards().then(setCards).catch(() => {});
    multi.presets().then(setPresets).catch(() => {});
  }, []);

  async function apply(p: Preset) {
    const list = p.models
      .map((m) => {
        const [i, o] = (prices[`${p.id}:${m}`] ?? "").split(",").map((x) => Number(x.trim()));
        return Number.isFinite(i) && Number.isFinite(o) && (prices[`${p.id}:${m}`] ?? "").includes(",") ? { model: m, inputPerM: i, outputPerM: o } : null;
      })
      .filter((x): x is { model: string; inputPerM: number; outputPerM: number } => !!x);
    try {
      const r = await multi.presetApply(p.id, list);
      setMsg(
        `${p.label} is set up (${r.pricesSaved} price${r.pricesSaved === 1 ? "" : "s"} saved).` +
          (r.needsKey && !r.hasKey ? " Add its API key in Connections to finish." : ""),
      );
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  const yesNo = (v: boolean | null) => (v === null ? <span className="muted">unknown</span> : v ? "yes" : "no");

  return (
    <>
      {msg && (
        <div className="alert" role="status" onClick={() => setMsg(null)}>
          {msg}
        </div>
      )}
      <div className="card">
        <div className="row">
          <h3 className="grow">Leaderboard</h3>
          <select className="select" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={0}>All time</option>
          </select>
        </div>
        <p className="muted small">Score = 60% your votes (👍/👎 and blind wins, smoothed) + 40% reliability (answers without errors). Latency counts successful answers only.</p>
        {scores.length === 0 ? (
          <p className="muted">No runs yet. Chat or use a Multi-AI mode, then vote on answers.</p>
        ) : (
          <table className="table small">
            <thead>
              <tr>
                <th>Model</th>
                <th>Score</th>
                <th>Runs</th>
                <th>Errors</th>
                <th>Avg latency</th>
                <th>Avg output</th>
                <th>👍 / 👎</th>
                <th>Blind W/L</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>
              {scores.map((s) => (
                <tr key={`${s.providerId}::${s.model}`}>
                  <td>
                    {s.model} <span className="muted">({s.providerId})</span>
                  </td>
                  <td>
                    <strong>{s.score}</strong>
                  </td>
                  <td>{s.runs}</td>
                  <td>{s.errors}</td>
                  <td>{seconds(Math.round(s.avgLatencyMs))}</td>
                  <td>{formatTokens(Math.round(s.avgOutputTokens))}</td>
                  <td>
                    {s.ups} / {s.downs}
                  </td>
                  <td>
                    {s.blindWins} / {s.blindLosses}
                  </td>
                  <td>{formatUsd(s.totalCostUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h3>Capability cards</h3>
        <p className="muted small">
          Models Omnex knows about (open the model picker to list more). Context comes from the provider when it reports one; vision and tool support
          come from a built-in family table, and "unknown" means Omnex has no data.
        </p>
        <div className="cap-grid">
          {cards.map((c) => (
            <div key={targetKey(c)} className={"cap-card" + (c.available ? "" : " dim")}>
              <div className="row">
                <strong className="grow">{c.model}</strong>
                <span className={`badge badge-${c.kind}`}>{c.kind}</span>
              </div>
              <div className="muted small">{c.providerLabel}</div>
              <dl className="kv small">
                <dt>Context</dt>
                <dd>
                  {formatTokens(c.contextTokens)} {c.contextSource === "default" && <span className="muted">(provider default)</span>}
                </dd>
                <dt>Vision</dt>
                <dd>{yesNo(c.vision)}</dd>
                <dt>Tools</dt>
                <dd>{yesNo(c.tools)}</dd>
                <dt>Price / 1M</dt>
                <dd>
                  {c.subscription
                    ? "your plan"
                    : c.inputPerM === null
                      ? <span className="muted">not set</span>
                      : `${formatUsd(c.inputPerM)} in · ${formatUsd(c.outputPerM)} out`}
                </dd>
              </dl>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3>Provider presets</h3>
        <p className="muted small">
          One click sets the provider's address and saves prices you enter (input,output per 1M tokens, from the provider's price page). Then add the key in
          Connections. Model names are suggestions; refresh the model list after adding the key.
        </p>
        <div className="cap-grid">
          {presets.map((p) => (
            <div key={p.id} className="cap-card">
              <strong>{p.label}</strong>
              <div className="muted small mono wrap">{p.baseUrl}</div>
              <div className="small">{p.note}</div>
              {p.models.map((m) => (
                <label key={m} className="row small">
                  <span className="grow mono">{m}</span>
                  <input
                    className="input price-input"
                    placeholder="in,out"
                    value={prices[`${p.id}:${m}`] ?? ""}
                    onChange={(e) => setPrices((x) => ({ ...x, [`${p.id}:${m}`]: e.target.value }))}
                    aria-label={`Price for ${m}`}
                  />
                </label>
              ))}
              <div className="row">
                <button className="btn btn-sm btn-primary" onClick={() => void apply(p)}>
                  Use preset
                </button>
                {p.keyUrl && (
                  <button className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "connections" }))}>
                    Add key
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
