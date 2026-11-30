import { GlassRing } from "./GlassRing";

/** 5.6.7: the Omnex mark everywhere is now the glass ring logo (owner's pick). Kept as HexMark so
 *  every layout (Aurora, Bento, Synthwave, Orbit, Workbench), the sign-in page and chat avatars
 *  pick it up without changes. */
export function HexMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return <GlassRing size={size} className={"hexmark " + className} />;
}
