// Camera page → Scan: hold a page up → a straightened page; save it as a PDF, put its text in Notes, or read every
// QR code / barcode in the picture. Live scan keeps reading and adds each new code to a list (gap 5).
import { useEffect, useState, type RefObject } from "react";
import { CAMERA_RECORD } from "../../lib/camera/events";
import { grab } from "../../lib/camera/frame";
import type { Code, Scanned } from "../../lib/camera/scanRun";
import type { CameraSettings } from "../../lib/camera/settings";
import { errText, Panel } from "./CamParts";

export function ScanPanel(props: { videoRef: RefObject<HTMLVideoElement | null>; on: boolean; s: CameraSettings; onSaved: () => void }) {
  const [scan, setScan] = useState<Scanned | null>(null);
  const [img, setImg] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [codes, setCodes] = useState<Code[] | null>(null);
  const [live, setLive] = useState(false);
  const [found, setFound] = useState<{ format: string; text: string; at: number }[]>([]);
  const [offer, setOffer] = useState(false);
  const off = props.s.when.scan === "off";
  const picture = async () => {
    const v = props.videoRef.current;
    if (props.on && v?.videoWidth) return grab(v, 1920);
    return (await import("../../lib/camera/frame")).snapPicture("scan", 1920);
  };
  const doScan = async () => {
    setBusy("scan");
    setMsg("");
    try {
      const m = await import("../../lib/camera/scanRun");
      const r = m.straighten(await picture());
      setScan(r);
      setImg(r.page.toDataURL("image/jpeg", 0.85));
      setMsg(r.found ? "Found the page and straightened it." : "No page edges found, so the whole picture is used. Hold the page against a darker background.");
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy("");
    }
  };
  const act = async (what: "pdf" | "notes" | "png" | "cloud") => {
    if (!scan) return;
    setBusy(what);
    try {
      const m = await import("../../lib/camera/scanRun");
      if (what === "pdf") setMsg(`Saved ${await m.savePdf(scan.page)}`);
      else if (what === "png") setMsg(`Saved ${await m.savePicture(scan.page)}`);
      else {
        const r = await m.toNotes(scan.page, what === "cloud");
        setOffer(!!r.cloudOffer);
        setMsg(r.error ? r.error : `Saved to Notes: ${r.text.slice(0, 160)}${r.text.length > 160 ? "…" : ""}`);
      }
      props.onSaved();
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy("");
    }
  };
  const doCodes = async () => {
    setBusy("code");
    try {
      const m = await import("../../lib/camera/scanRun");
      setCodes(await m.readCodes(await picture()));
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy("");
    }
  };
  // Live scan: read the preview a little more than once a second and keep every new code.
  useEffect(() => {
    if (!live || !props.on || off) return;
    let alive = true;
    let busyRead = false;
    const t = window.setInterval(() => {
      const v = props.videoRef.current;
      if (busyRead || !v?.videoWidth) return;
      busyRead = true;
      void import("../../lib/camera/scanRun")
        .then(async (m) => {
          const got = await m.readCodes(grab(v, 1280));
          if (!alive || !got.length) return;
          const { addCodes } = await import("../../lib/camera/multiCode");
          setFound((old) => addCodes(old, got, Date.now()).list);
        })
        .catch(() => {})
        .finally(() => (busyRead = false));
    }, 800);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [live, props.on, off]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Scan this page" / "read this QR code" by voice.
  useEffect(() => {
    const go = (e: Event) => {
      const d = (e as CustomEvent<string>).detail;
      if (d === "scan") void doScan();
      if (d === "code") void doCodes();
    };
    window.addEventListener(CAMERA_RECORD, go);
    return () => window.removeEventListener(CAMERA_RECORD, go);
  });
  return (
    <Panel title="Scan" right="straightened page, text, codes">
      {off && <p className="cam-err">Scanning is off. Turn it on in Settings.</p>}
      <p className="cam-muted">Hold a page flat in front of the camera, ideally against something darker.</p>
      <div className="cam-row">
        <button className="btn btn-primary" disabled={off || !!busy} onClick={() => void doScan()}>{busy === "scan" ? "Scanning…" : "Scan page"}</button>
        <button className="btn" disabled={off || !!busy} onClick={() => void doCodes()}>{busy === "code" ? "Reading…" : "Read QR codes and barcodes"}</button>
        <button className={"btn" + (live ? " btn-primary" : "")} disabled={off || !props.on} aria-pressed={live} onClick={() => setLive(!live)} title="Keeps reading the preview and adds every new code to a list">
          {live ? "Stop live scan" : "Live scan"}
        </button>
      </div>
      {(live || found.length > 0) && (
        <div className="cam-codes" aria-label="Codes found by live scan">
          {live && <p className="cam-muted">Live scan is on: hold codes up one after another. {found.length} found.</p>}
          {found.map((c) => <CodeRow key={c.format + c.text} c={c} />)}
          {found.length > 0 && <button className="link-btn" onClick={() => setFound([])}>Clear the list</button>}
        </div>
      )}
      {img && <img className="cam-scan" src={img} alt="The straightened page" />}
      {scan && (
        <div className="cam-row">
          <button className="btn" disabled={!!busy} onClick={() => void act("pdf")}>Save as PDF</button>
          <button className="btn" disabled={!!busy} onClick={() => void act("notes")}>{busy === "notes" ? "Reading the text…" : "Text to Notes"}</button>
          <button className="btn" disabled={!!busy} onClick={() => void act("png")}>Save picture</button>
          {offer && <button className="btn" disabled={!!busy} onClick={() => void act("cloud")}>Read it with a cloud AI</button>}
        </div>
      )}
      {codes && (codes.length ? codes.map((c, i) => <CodeRow key={i} c={c} />) : <p className="cam-muted">No code found. Hold it closer and steadier.</p>)}
      {codes && codes.length > 1 && <p className="cam-muted">{codes.length} codes in this picture.</p>}
      {msg && <p className="cam-muted" role="status">{msg}</p>}
    </Panel>
  );
}

const isLink = (t: string) => /^https?:\/\/\S+$/i.test(t.trim());

function CodeRow({ c }: { c: Code }) {
  return (
    <p className="cam-row">
      <b>{c.format}:</b>
      <span className="grow">{c.text}</span>
      {isLink(c.text) && <button className="link-btn" onClick={() => void import("@tauri-apps/plugin-opener").then((m) => m.openUrl(c.text)).catch(() => {})}>Open link</button>}
      <button className="link-btn" onClick={() => void navigator.clipboard.writeText(c.text)}>Copy</button>
    </p>
  );
}
