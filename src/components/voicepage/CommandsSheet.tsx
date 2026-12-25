// Voice page → Commands (Concept 3, v3b): every command in one table. Kind chips (All, Built-in, Made by me,
// Made by Omnex, Suggested), the groups list, search, sort, Test (shows what would run, runs nothing) and
// on/off for the commands Omnex made. A row opens to show its steps.
import { Fragment, useMemo, useState } from "react";
import { describeStep, matchCommand } from "../../lib/voice/commands";
import { filterRows, groupCounts, KIND_LABEL, kindCounts, sortRows, type CommandRow, type KindFilter, type RowFilter, type RowSort } from "../../lib/voicePage";

const KINDS: KindFilter[] = ["all", "builtin", "mine", "omnex", "suggested"];

/** What a command would do, without doing it. */
export function dryRun(say: string): string {
  const st = matchCommand(say);
  return st ? `Would run: ${describeStep(st)}` : "No built-in command matches these words; the AI you picked for understanding would decide.";
}

/** Test for a row: built-in ones through the matcher, your own and Omnex's from their saved steps. */
export const testText = (r: CommandRow) => (r.kind === "builtin" ? dryRun(r.say) : `Would run: ${r.does}`);

const when = (ms?: number) => (ms ? new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");

export function CommandsBody(props: {
  rows: CommandRow[];
  filter: RowFilter;
  onFilter: (f: RowFilter) => void;
  onToggle: (r: CommandRow, on: boolean) => void;
  onAnswer: (r: CommandRow, ok: boolean) => void;
  onEdit: (r: CommandRow) => void;
}) {
  const { rows, filter } = props;
  const [sort, setSort] = useState<RowSort>("kind");
  const [open, setOpen] = useState<string | null>(null);
  const [tested, setTested] = useState<Record<string, string>>({});
  const counts = kindCounts(rows);
  const groups = useMemo(() => groupCounts(filterRows(rows, { ...filter, group: null, q: "" })), [rows, filter]);
  const shown = sortRows(filterRows(rows, filter), sort);
  const set = (p: Partial<RowFilter>) => props.onFilter({ ...filter, ...p });

  return (
    <div className="vp-cmds">
      <div className="row vp-kinds">
        {KINDS.map((k) => (
          <button key={k} className={`chip ${filter.kind === k ? "on" : ""}`} aria-pressed={filter.kind === k} onClick={() => set({ kind: k })}>
            {k === "all" ? "All" : KIND_LABEL[k]} <span className="muted">{counts[k]}</span>
          </button>
        ))}
        <span className="grow" />
        <select className="input ins-size" aria-label="Sort commands" value={sort} onChange={(e) => setSort(e.target.value as RowSort)}>
          <option value="kind">Waiting and yours first</option>
          <option value="az">A to Z</option>
        </select>
      </div>
      <div className="vp-cmds-main">
        <nav className="vp-groups" aria-label="Groups">
          <div className="vp-label">My groups</div>
          <button className={`vp-group ${!filter.group ? "on" : ""}`} onClick={() => set({ group: null })}>
            <span className="grow">Every group</span>
          </button>
          {groups.map((g) => (
            <button key={g.group} className={`vp-group ${filter.group === g.group ? "on" : ""}`} onClick={() => set({ group: g.group })}>
              <span className="grow">{g.group}</span>
              <span className="muted small">{g.n}</span>
            </button>
          ))}
        </nav>
        <div className="vp-card vp-table-wrap">
          <table className="vp-table">
            <thead>
              <tr><th>What you say</th><th>Group</th><th>Made by</th><th className="vp-right">Used</th><th>Last run</th><th /><th className="vp-right">On</th></tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                return (
                  <Fragment key={r.key}>
                    <tr className={open === r.key ? "open" : ""}>
                      <td>
                        <button className="vp-row-btn" onClick={() => setOpen(open === r.key ? null : r.key)} aria-expanded={open === r.key}>
                          <span className="vp-row-say">{r.say}</span>
                          <span className="muted small vp-ell">{r.does}</span>
                        </button>
                      </td>
                      <td className="muted small">{r.group}</td>
                      <td><span className={`vp-badge vp-kind-${r.kind}`}>{KIND_LABEL[r.kind]}</span></td>
                      <td className="vp-right small">{r.used ? `${r.used}×` : <span className="muted">—</span>}</td>
                      <td className="small">{r.kind === "suggested" ? <span className="muted vp-ell">{r.why}</span> : <span className="muted">{when(r.last)}</span>}</td>
                      <td>{r.kind !== "suggested" && <button className="btn btn-sm" onClick={() => setTested({ ...tested, [r.key]: testText(r) })}>▶ Test</button>}</td>
                      <td className="vp-right">
                        {r.kind === "suggested" ? (
                          <span className="row" style={{ gap: 4, justifyContent: "flex-end" }}>
                            <button className="btn btn-sm btn-primary" onClick={() => props.onAnswer(r, true)}>OK</button>
                            <button className="btn btn-sm btn-ghost" aria-label={`No: ${r.say}`} onClick={() => props.onAnswer(r, false)}>✕</button>
                          </span>
                        ) : (
                          <label className="vp-switch" title={r.canToggle ? "" : r.kind === "builtin" ? "Built-in commands are always on" : "Remove it under Create to stop it"}>
                            <input type="checkbox" aria-label={`On: ${r.say}`} checked={r.on} disabled={!r.canToggle} onChange={(e) => props.onToggle(r, e.target.checked)} />
                          </label>
                        )}
                      </td>
                    </tr>
                    {tested[r.key] && (
                      <tr className="vp-tested"><td colSpan={7} className="small">{tested[r.key]} <span className="muted">· nothing was run</span></td></tr>
                    )}
                    {open === r.key && (
                      <tr className="vp-open"><td colSpan={7}>
                        <div className="small"><b>Does:</b> {r.does}</div>
                        {r.extra && <div className="small"><b>Also:</b> {r.extra}</div>}
                        {r.why && r.kind !== "suggested" && <div className="muted small">{r.why}</div>}
                        {r.editable && <button className="btn btn-sm" onClick={() => props.onEdit(r)}>✎ Edit</button>}
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {!shown.length && <p className="muted vp-empty">Nothing matches. Try another word or pick All.</p>}
        </div>
      </div>
    </div>
  );
}
