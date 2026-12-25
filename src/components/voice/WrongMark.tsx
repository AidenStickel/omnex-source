// Voice panel: the ✗ next to the last action (meaning ladder, "learn from my corrections"). Click it, say in
// the box what you meant (or leave it empty), and Omnex marks that run wrong and learns the fix.
import { useState } from "react";

export function WrongMark({ onFix }: { onFix: (meant: string) => void }) {
  const [open, setOpen] = useState(false);
  const [meant, setMeant] = useState("");
  const [done, setDone] = useState(false);
  if (done) return <span className="small muted">Thanks, noted.</span>;
  if (!open)
    return (
      <button className="link-btn" onClick={() => setOpen(true)} aria-label="That was wrong" title="That was wrong">
        ✗
      </button>
    );
  return (
    <form
      className="row vc-wrong"
      onSubmit={(e) => {
        e.preventDefault();
        onFix(meant.trim());
        setDone(true);
      }}
    >
      <input className="input grow" value={meant} onChange={(e) => setMeant(e.target.value)} placeholder="What did you mean? (optional)" aria-label="What did you mean" autoFocus />
      <button className="btn btn-sm" type="submit">
        Fix
      </button>
    </form>
  );
}
