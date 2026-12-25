// N178: "Save as test" under a message you sent. Adds it to the graded benchmark (Local AI Center) with a
// plain check: a number, words, an exact answer, valid JSON, or "says it doesn't know".
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import { buildCheck, GRADE_HOW, suggestExpected, type GradeHow } from "../lib/evals";

const GROUPS = [["facts", "Facts from a file"], ["code", "Code"], ["format", "Following a format"], ["honest", "Refusing to guess"], ["reasoning", "Reasoning"]];
const NEEDS_TEXT: GradeHow[] = ["number", "words", "exact"];

export function SaveAsTest(props: { prompt: string; answer?: string; source?: string }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState("facts");
  const [how, setHow] = useState<GradeHow>("number");
  const [expected, setExpected] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const pickHow = (h: GradeHow) => { setHow(h); setExpected(suggestExpected(h, props.answer ?? "")); };
  const start = () => { setOpen(true); setMsg(null); pickHow(how); };
  const save = () => {
    const built = buildCheck(how, expected);
    if ("error" in built) { setMsg(built.error); return; }
    invoke("eval_save", { group, prompt: props.prompt, check: built.check, source: props.source ?? "" })
      .then(() => { setOpen(false); setMsg("Saved. It runs in the next graded benchmark (Local AI Center)."); })
      .catch((e) => setMsg(errorText(e)));
  };
  return (
    <>
      <button className="link-btn" onClick={() => (open ? setOpen(false) : start())} title="Add this question to the graded benchmark">✓ Save as test</button>
      {open && (
        <div className="row wrap small" style={{ flexBasis: "100%" }} role="group" aria-label="Save as test">
          <select aria-label="Group" value={group} onChange={(e) => setGroup(e.target.value)}>{GROUPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select aria-label="How to grade" value={how} onChange={(e) => pickHow(e.target.value as GradeHow)}>{GRADE_HOW.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}</select>
          {NEEDS_TEXT.includes(how) && <input className="input" aria-label="Expected answer" placeholder={how === "words" ? "words, separated by commas" : "expected answer"} value={expected} onChange={(e) => setExpected(e.target.value)} />}
          <button className="btn btn-primary btn-sm" onClick={save}>Save</button>
          <button className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button>
        </div>
      )}
      {msg && <span className="small" role="status" style={{ flexBasis: "100%" }}>{msg}</span>}
    </>
  );
}
