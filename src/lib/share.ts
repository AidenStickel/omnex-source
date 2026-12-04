// 5.9: share a chat by link and publish artifacts (owner's choice: the download site, nothing stored).
// The content is compressed into the link after '#'. Browsers never send that part to a server, so
// GitHub Pages only serves the viewer page (docs/s.html in the public repo) and never sees the chat.
// Anyone with the link can read it, and a link can't be taken back.

export const SHARE_PAGE = "https://aidenstickel.github.io/Omnex/s.html";
/** Links longer than this get older messages left out (most apps cut very long links). */
export const MAX_LINK = 60_000;

export interface SharedChat {
  v: 1;
  t: "chat";
  title: string;
  at: number;
  /** Messages: r = "u" (you) or "a" (AI), c = text, m = model. */
  msgs: { r: "u" | "a"; c: string; m?: string }[];
  /** How many earlier messages were left out to fit. */
  cut?: number;
}
export interface SharedArtifact {
  v: 1;
  t: "artifact";
  title: string;
  at: number;
  lang: string;
  code: string;
}
export type Shared = SharedChat | SharedArtifact;

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}
async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function encodeShared(s: Shared): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(s));
  return b64url(await pipe(raw, new CompressionStream("deflate-raw")));
}

export async function decodeShared(hash: string): Promise<Shared> {
  const bytes = await pipe(unb64url(hash), new DecompressionStream("deflate-raw"));
  const s = JSON.parse(new TextDecoder().decode(bytes)) as Shared;
  if (s?.v !== 1 || (s.t !== "chat" && s.t !== "artifact")) throw new Error("This isn't an Omnex share link.");
  return s;
}

/** The part after '#' of a share link, or null when the text isn't one. */
export function shareHash(link: string): string | null {
  const m = /aidenstickel\.github\.io\/Omnex\/s\.html#([A-Za-z0-9_-]+)/.exec(link.trim());
  return m ? m[1] : null;
}

/** A link for a chat; drops the oldest messages until it fits. */
export async function chatLink(title: string, msgs: SharedChat["msgs"]): Promise<{ url: string; cut: number }> {
  let cut = 0;
  for (;;) {
    const s: SharedChat = { v: 1, t: "chat", title, at: Date.now(), msgs: msgs.slice(cut), ...(cut ? { cut } : {}) };
    const url = `${SHARE_PAGE}#${await encodeShared(s)}`;
    if (url.length <= MAX_LINK || cut >= msgs.length - 1) return { url, cut };
    cut += Math.max(1, Math.ceil((msgs.length - cut) * 0.15));
  }
}

export async function artifactLink(title: string, lang: string, code: string): Promise<string> {
  const url = `${SHARE_PAGE}#${await encodeShared({ v: 1, t: "artifact", title, at: Date.now(), lang, code })}`;
  if (url.length > MAX_LINK * 4) throw new Error("This artifact is too large for a link (about 240 KB compressed at most).");
  return url;
}
