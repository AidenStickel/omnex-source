// The Code page's panels (Changes, pull request, terminal, files, run and tests, instructions, tools, voice lines).
// Classic looks: a pane beside the transcript. Clean Slate: inside the soft panel, in place of the transcript.
import { lazy, Suspense } from "react";
import type { Environment, Host, Session } from "../../lib/code";
import { PrPanel, ReviewPanel } from "./Review";
import { FilesPanel, InstructionsPanel, RunPanel, TermPanel, ToolsPanel } from "./Panels";
import { Ico } from "./Ico";
// Voice lines panel: loaded when opened (keeps start-up small).
const VoicePanel = lazy(() => import("./VoicePanel").then((m) => ({ default: m.VoicePanel })));

export type Panel = "changes" | "terminal" | "files" | "run" | "test" | "pr" | "instructions" | "tools" | "voice";

export function CodePane(props: { panel: Panel; setPanel: (p: Panel | null) => void; session: Session | null; env: Environment | null; host: Host; slate: boolean; onFinished: () => void }) {
  const { panel, session, env, host, onFinished } = props;
  const setPanel = props.setPanel;
  const local = host === "local";
  return (
    <section className={"cx-side-pane" + (props.slate ? " pc-pane" : "")} aria-label="Panel">
          {panel === "changes" && session && <ReviewPanel session={session} host={host} onClose={() => setPanel(null)} onFinished={onFinished} />}
          {panel === "changes" && !session && <div className="cx-pane"><div className="cx-pane-h"><b>Changes</b><span className="cx-sp" /><button className="cx-ib" onClick={() => setPanel(null)}><Ico n="x" s={15} /></button></div><p className="cx-m cx-pad">Open a session to review its changes.</p></div>}
          {panel === "pr" && session && <PrPanel session={session} host={host} onClose={() => setPanel(null)} />}
          {/* 5.12: one terminal per folder: switching sessions opens the terminal in the new session's folder. */}
          {panel === "terminal" && (local ? <TermPanel key={session?.id ?? env?.id ?? ""} cwd={session?.cwd ?? env?.folders[0] ?? ""} onClose={() => setPanel(null)} /> : <div className="cx-pane"><p className="cx-m cx-pad">The terminal opens on the computer the session runs on.</p></div>)}
          {env && panel === "files" && <FilesPanel env={env} session={session} host={host} onClose={() => setPanel(null)} />}
          {env && (panel === "run" || panel === "test") && <RunPanel key={panel + (session?.id ?? env.id)} env={env} session={session} host={host} kind={panel} onClose={() => setPanel(null)} />}
          {env && panel === "instructions" && <InstructionsPanel env={env} host={host} onClose={() => setPanel(null)} />}
          {env && panel === "tools" && <ToolsPanel key={env.id} env={env} host={host} onClose={() => setPanel(null)} />}
          {panel === "voice" && <Suspense fallback={null}><VoicePanel key={session?.cwd ?? env?.folders[0] ?? ""} folder={session?.cwd ?? env?.folders[0] ?? ""} onClose={() => setPanel(null)} /></Suspense>}
          {!env && ["files", "run", "test", "instructions", "tools"].includes(panel) && <div className="cx-pane"><p className="cx-m cx-pad">This session's environment was removed from Omnex, so this panel has nothing to show.</p></div>}
    </section>
  );
}
