// Companion page, Part 1c: the "Status" settings group (AI status and usage): how long the status card stays, how
// much the first answer says, the "near a limit" thresholds, alert sounds, check-ins, the daily recap and "what did
// Claude finish?" summaries; plus a "Show status" button. Every control saves a `companion.*` setting at once.
import type { CompanionSettings } from "../../lib/companion/settings";
import { Row, Seg, type SetFn } from "./HomeParts";

export function StatusPanel(props: { s: CompanionSettings; set: SetFn; onShow: () => void }) {
  const { s, set } = props;
  return (
    <div className="cp-col">
      <Row label="Status card" sub="Next to the companion">
        <Seg label="Status card" value={s.cardTime} onChange={(v) => set("cardTime", v)} options={[["auto", "Hide after 20 s (pin to keep)"], ["closed", "Until closed"]]} />
      </Row>
      <Row label="First answer">
        <Seg label="First answer" value={s.statusDetail} onChange={(v) => set("statusDetail", v)} options={[["short", "Short, then “Want details?”"], ["full", "Full breakdown"]]} />
      </Row>
      <Row label="Near a limit at" sub="Worried, then sweating; 98% asks what to do">
        <select className="input cp-in" value={s.nearAt} onChange={(e) => set("nearAt", e.target.value)} aria-label="Near a limit at">
          {["80,90,98", "70,85,95", "90,95,99"].map((v) => <option key={v} value={v}>{v.split(",").join(" / ")} %</option>)}
        </select>
      </Row>
      <Row label="Alert sounds">
        <Seg label="Alert sounds" value={s.alertSound} onChange={(v) => set("alertSound", v)} options={[["chime", "Soft chime per level"], ["voice", "Voice only"]]} />
      </Row>
      <Row label="Check-ins">
        <Seg label="Check-ins" value={s.checkIns} onChange={(v) => set("checkIns", v)} options={[["alerts", "Only alerts"], ["hourly", "Every hour"], ["back", "When I come back"]]} />
      </Row>
      <Row label="Daily recap">
        <Seg label="Daily recap" value={s.recap} onChange={(v) => set("recap", v)} options={[["night", "On “good night”"], ["time", "At a set time"], ["ask", "Only when asked"]]} />
      </Row>
      {s.recap === "time" && (
        <Row label="Recap time">
          <select className="input cp-in" value={s.recapAt} onChange={(e) => set("recapAt", e.target.value)} aria-label="Recap time">
            {["18:00", "19:00", "20:00", "21:00", "22:00", "23:00"].map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </Row>
      )}
      <Row label="“What did Claude finish?”">
        <Seg label="Finished summaries" value={s.summaries} onChange={(v) => set("summaries", v)} options={[["short", "Short (2–3 lines)"], ["detailed", "Detailed"], ["off", "Off"]]} />
      </Row>
      <p className="muted small">Quiet hours keep alerts silent, except 98% and “needs you”, which still show (no sound). Accounts show by nickname only.</p>
      <button className="btn" onClick={props.onShow}>Show status</button>
    </div>
  );
}
