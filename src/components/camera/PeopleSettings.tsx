// Camera page → Settings → Privacy & cloud → People: who may use gestures and mouse mode with more than one person in
// view (only me, people I set up, guest mode, anyone), guest mode's manners, and opt-in face recognition: set it up,
// add people, see how well it works, test it, and delete all face data in one go.
import { useEffect, useState } from "react";
import { askYes } from "../../lib/ask";
import { GUEST_LABEL, MODE_HINT, MODE_LABEL, PEOPLE_MODES, STRICT_LABEL, STRICT_SHIFT, type GuestBot, type PeopleMode, type Strict } from "../../lib/camera/people/peopleCfg";
import { quality, separation, type Person } from "../../lib/camera/people/faceMath";
import { Check, errText, Panel, Row, Seg } from "./CamParts";
import { FaceSetup } from "./FaceSetup";
import { usePeopleCfg, usePeopleView } from "./useMouse";

function usePeople(): [Person[], () => void] {
  const [list, setList] = useState<Person[]>([]);
  const load = () => void import("../../lib/camera/people/faceId").then((f) => setList(f.loadPeople()));
  useEffect(() => {
    load();
    const on = () => load();
    window.addEventListener("omnex:camera-faces", on);
    return () => window.removeEventListener("omnex:camera-faces", on);
  }, []);
  return [list, load];
}

export function PeopleSettings() {
  const { c, set } = usePeopleCfg();
  const live = usePeopleView();
  const [people] = usePeople();
  const [setup, setSetup] = useState(false);
  const [msg, setMsg] = useState("");
  const [testing, setTesting] = useState(false);
  const sep = separation(people);

  const pickMode = (m: PeopleMode) => {
    if (m === "recognize" && !people.length) {
      setMsg("Set up face recognition first (below), then pick this.");
      return;
    }
    setMsg("");
    set("mode", m);
  };
  const remove = async (p: Person) => {
    if (!(await askYes(`Remove ${p.name}'s face data? This can't be undone.`))) return;
    (await import("../../lib/camera/people/faceId")).removePerson(p.id);
    if (people.length === 1 && c.mode === "recognize") set("mode", "lock");
  };
  const wipe = async () => {
    if (!(await askYes("Delete all face data on this PC? Every person you set up is removed. This can't be undone."))) return;
    (await import("../../lib/camera/people/faceId")).deleteAllFaces();
    if (c.mode === "recognize") set("mode", "lock");
    setMsg("All face data was deleted.");
  };
  const test = async () => {
    setTesting(true);
    setMsg("Looking…");
    try {
      const [l, f, mu] = await Promise.all([import("../../lib/camera/loop"), import("../../lib/camera/people/faceId"), import("../../lib/camera/people/mainUser")]);
      await l.want("faceSetup", true);
      // A moment for the camera to start and find a face.
      await new Promise((r) => window.setTimeout(r, 1500));
      const faces = l.liveView().faces;
      const i = mu.bestFace(faces);
      const video = l.liveVideo();
      if (i < 0 || !video) setMsg("I can't see a face. Is the camera on?");
      else {
        const r = await f.recognize(video, faces[i], STRICT_SHIFT[c.strict]);
        const top = r?.scores[0];
        setMsg(r?.best ? `That's ${r.best.name} (score ${r.best.score.toFixed(2)}).` : `I don't know this face${top ? ` (closest: ${top.name}, score ${top.score.toFixed(2)}, below the bar)` : ""}.`);
      }
      await l.want("faceSetup", false);
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setTesting(false);
    }
  };
  return (
    <Panel title="More than one person" right={live && live.people > 1 ? `${live.people} people in view` : undefined}>
      <div className="cam-people" role="radiogroup" aria-label="Who can use gestures">
        {PEOPLE_MODES.map((m) => (
          <label key={m} className="cam-radio">
            <input type="radio" name="people-mode" checked={c.mode === m} onChange={() => pickMode(m)} aria-label={MODE_LABEL[m]} />
            <span>
              {MODE_LABEL[m]}
              {m === "lock" && " (default)"}
              <small>{MODE_HINT[m]}</small>
            </span>
          </label>
        ))}
      </div>
      {live?.guest && <p className="cam-muted" role="status">Guest mode is on now: gestures are paused until your guest leaves.</p>}
      {c.mode === "recognize" && live && <p className="cam-muted" role="status">{live.who ? `Recognized now: ${live.who}.` : "Nobody you set up is recognized right now, so gestures are paused."}</p>}
      <Row label="With a guest, CRT Bot is" sub="Guest mode">
        <Seg<GuestBot> label="Guest manners" value={c.guestBot} onChange={(v) => set("guestBot", v)} options={(Object.keys(GUEST_LABEL) as GuestBot[]).map((g) => [g, GUEST_LABEL[g]])} />
      </Row>
      <h4>Face recognition (off unless you set it up)</h4>
      <p className="cam-muted">Only numbers that describe your face pictures are kept, on this PC, never synced or sent. No pictures are saved.</p>
      {people.length ? (
        <ul className="cam-hands">
          {people.map((p) => {
            const q = quality(p.embeds);
            return (
              <li key={p.id}>
                <b>{p.name}</b>: {p.embeds.length} pictures, same-person score {q ? q.same.toFixed(2) : "?"}, {q ? `${Math.round(q.selfPass * 100)}% pass the bar` : ""}{" "}
                <button className="link-btn" onClick={() => void remove(p)}>Remove</button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="cam-muted">Nobody is set up.</p>
      )}
      {sep && <p className="cam-muted">Telling them apart: {Math.round(sep.apart * 100)}% of the setup pictures pick the right person.</p>}
      <div className="cam-row">
        <button className="btn" onClick={() => setSetup(true)}>{people.length ? "Add a person" : "Set up face recognition"}</button>
        {people.length > 0 && <button className="btn" disabled={testing} onClick={() => void test()}>Test now</button>}
        {people.length > 0 && <button className="btn btn-danger" onClick={() => void wipe()}>Delete all face data</button>}
      </div>
      {people.length > 0 && (
        <>
          <Row label="How strict" sub="Strict = fewer strangers pass, but it may miss you in poor light">
            <Seg<Strict> label="Face recognition strictness" value={c.strict} onChange={(v) => set("strict", v)} options={(Object.keys(STRICT_LABEL) as Strict[]).map((s) => [s, STRICT_LABEL[s]])} />
          </Row>
          <Check on={c.greetName} label="Greet people by name" onChange={(v) => set("greetName", v)} />
        </>
      )}
      {msg && <p className="cam-muted" role="status">{msg}</p>}
      <p className="cam-muted">Say “guest mode on”, “only me” or “anyone can use gestures” to switch.</p>
      {setup && <FaceSetup people={people} onClose={(ok) => (setSetup(false), setMsg(ok ? "Saved. Pick “People I set up” above to use it." : ""))} />}
    </Panel>
  );
}
