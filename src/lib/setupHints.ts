// New PC setup: small helpers other pages use to send a new user to the right install instead of showing a
// bare error (tested in tests/ui/pcSetup.test.mjs). Kept tiny and import-free: the model picker is in the
// start-up files.

/** sessionStorage key: the Installs page opens this bundle (JSON {id, untick}) when it opens. */
export const INSTALLS_BUNDLE_KEY = "omnex.installs.bundle";
/** The New PC setup page's id. */
export const PCSETUP_PAGE = "pcsetup";

export type BundleRequest = { id: string; untick: string[] };

export function bundleRequest(id: string, untick: string[]): string {
  return JSON.stringify({ id, untick });
}

/** A stored request, or null when it's missing or malformed (ids are plain catalog ids only). */
export function readBundleRequest(raw: string | null): BundleRequest | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { id?: unknown; untick?: unknown };
    const ok = (s: unknown): s is string => typeof s === "string" && /^[a-z0-9-]{1,40}$/.test(s);
    if (!ok(v.id)) return null;
    return { id: v.id, untick: Array.isArray(v.untick) ? v.untick.filter(ok) : [] };
  } catch {
    return null;
  }
}

/** Local AI apps the model picker can point a new user to. */
const LOCAL_APPS: Record<string, string> = { lmstudio: "LM Studio", ollama: "Ollama", llamacpp: "llama.cpp" };

/** What the model picker shows for an AI that isn't ready: local apps get "install or start it" instead of a raw error. */
export function pickerHint(p: { id: string; kind?: string; detail?: string | null }): string {
  const detail = (p.detail ?? "").trim();
  const app = LOCAL_APPS[p.id];
  if (!app) return detail || "Not set up yet";
  const down = !detail || /refused|not running|couldn.t reach|could not connect|no .*answer|error sending|timed out|not found|isn.t installed/i.test(detail);
  return down ? `${app} isn't running here · install or start it in Installs → New PC setup` : detail;
}
