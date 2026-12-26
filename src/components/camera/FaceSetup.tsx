// Camera page → Settings → Privacy & cloud → People → Set up face recognition: a step-by-step dialog. It explains
// what is kept, asks a name, takes a few face pictures at five angles (only their numbers are kept, on this PC),
// then shows honestly how well the pictures match each other before you save.
import { useEffect, useRef, useState } from "react";
import { personId, quality, separation, verdict, type Person } from "../../lib/camera/people/faceMath";
import { isPerson } from "../../lib/camera/people/mainUser";
import { errText } from "./CamParts";

const ANGLES = ["Look straight at the camera", "Turn your head a little to your left", "Turn your head a little to your right", "Tilt your chin up a little", "Tilt your chin down a little"];
const PER_ANGLE = 3;

type Step = "intro" | "name" | "shoot" | "result";

export function FaceSetup(props: { people: Person[]; onClose: (saved: boolean) => void }) {
  const [step, setStep] = useState<Step>("intro");
  const [name, setName] = useState(props.people.length ? "" : "Me");
  const [embeds, setEmbeds] = useState<number[][]>([]);
  const [msg, setMsg] = useState("");
  const angle = Math.min(ANGLES.length - 1, Math.floor(embeds.length / PER_ANGLE));
  const total = ANGLES.length * PER_ANGLE;
  const busy = useRef(false);

  // While shooting: the camera looks for faces; one clear face = a picture every ~0.6 s.
  useEffect(() => {
    if (step !== "shoot") return;
    let alive = true;
    let timer = 0;
    void import("../../lib/camera/loop").then((l) => l.want("faceSetup", true));
    const tick = async () => {
      if (!alive || busy.current) return;
      busy.current = true;
      try {
        const [l, f] = await Promise.all([import("../../lib/camera/loop"), import("../../lib/camera/people/faceId")]);
        const faces = l.liveView().faces.filter(isPerson);
        const video = l.liveVideo();
        if (!video || faces.length !== 1) setMsg(faces.length > 1 ? "Only one person in view, please." : "I can't see a face yet.");
        else {
          setMsg("Got it…");
          const e = await f.embedFace(video, faces[0]);
          if (e && alive) setEmbeds((x) => (x.length < total ? [...x, e] : x));
        }
      } catch (e) {
        setMsg(`Couldn't read your face: ${errText(e)}`);
      } finally {
        busy.current = false;
      }
    };
    setMsg("Getting the face matcher ready (about 11 MB to download the first time)…");
    timer = window.setInterval(() => void tick(), 600);
    return () => {
      alive = false;
      window.clearInterval(timer);
      void import("../../lib/camera/loop").then((l) => l.want("faceSetup", false));
    };
  }, [step]);
  useEffect(() => {
    if (step === "shoot" && embeds.length >= total) setStep("result");
  }, [embeds, step]);

  const q = step === "result" ? quality(embeds) : null;
  const id = personId(name, props.people.map((p) => p.id));
  const sep = step === "result" && q ? separation([...props.people, { id, name, embeds, threshold: q.threshold, at: 0 }]) : null;
  const save = async () => {
    const f = await import("../../lib/camera/people/faceId");
    props.onClose(!!f.addPerson({ id, name, embeds }));
  };
  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-label="Set up face recognition">
        <h2>Set up face recognition</h2>
        {step === "intro" && (
          <>
            <p>Omnex can learn your face so gestures, mouse mode and greetings work only for people you set up, and CRT Bot can say hi by name.</p>
            <ul className="cam-hands">
              <li>It takes {total} quick pictures of your face at five angles.</li>
              <li>Only numbers that describe each picture are kept, never the pictures.</li>
              <li>They stay on this PC: never synced, never sent anywhere.</li>
              <li>“Delete all face data” removes everything in one go.</li>
              <li>It's a convenience, not a lock: someone who looks a lot like you may pass.</li>
            </ul>
            <div className="modal-actions">
              <button className="btn" onClick={() => props.onClose(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={() => setStep("name")}>Next</button>
            </div>
          </>
        )}
        {step === "name" && (
          <>
            <label className="cam-r">
              <span className="l">Name</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Who is this?" aria-label="Name" maxLength={40} />
            </label>
            <p className="cam-muted">Sit where you usually sit, in normal light, alone in view.</p>
            <div className="modal-actions">
              <button className="btn" onClick={() => props.onClose(false)}>Cancel</button>
              <button className="btn btn-primary" disabled={!name.trim()} onClick={() => setStep("shoot")}>Start</button>
            </div>
          </>
        )}
        {step === "shoot" && (
          <>
            <p><b>{ANGLES[angle]}</b> ({angle + 1} of {ANGLES.length})</p>
            <div className="cam-bar" role="progressbar" aria-valuenow={embeds.length} aria-valuemin={0} aria-valuemax={total} aria-label="Pictures taken">
              <span style={{ width: `${Math.round((embeds.length / total) * 100)}%` }} />
            </div>
            <p className="cam-muted" role="status">{msg}</p>
            <div className="modal-actions">
              <button className="btn" onClick={() => props.onClose(false)}>Cancel</button>
            </div>
          </>
        )}
        {step === "result" && (
          <>
            <p>{verdict(q)}</p>
            {q && (
              <ul className="cam-hands">
                <li>Same-person score: {q.same.toFixed(2)} (how alike your own pictures are; 1.00 = identical).</li>
                <li>Match bar: {q.threshold.toFixed(2)}. {Math.round(q.selfPass * 100)}% of your pictures pass it when checked against the others.</li>
                {sep ? (
                  <li>Telling people apart: {Math.round(sep.apart * 100)}% of all setup pictures pick the right person (different people score {sep.cross.toFixed(2)} on average).</li>
                ) : (
                  <li>How well it tells you from someone else can only be measured once a second person is set up.</li>
                )}
              </ul>
            )}
            <p className="cam-muted">It uses a general picture model on this PC, not a dedicated face-ID model, so treat it as a convenience.</p>
            <div className="modal-actions">
              <button className="btn" onClick={() => (setEmbeds([]), setStep("shoot"))}>Retake</button>
              <button className="btn" onClick={() => props.onClose(false)}>Cancel</button>
              <button className="btn btn-primary" disabled={!q} onClick={() => void save()}>Save {name.trim()}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
