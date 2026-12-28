// Web and email addresses, file names and paths as they are said aloud (part of sayText.ts).
import { digits, numberWords, year } from "./sayNumbers.ts";

/** Endings that are said as words; the rest are spelled. */
const EXT: Record<string, string> = { json: "jason", txt: "text", jpg: "J peg", jpeg: "J peg", mp3: "M P three", mp4: "M P four", env: "env", lock: "lock", zip: "zip", log: "log", toml: "toml", yaml: "yaml", gif: "gif", bat: "bat", wav: "wav" };
const EXTS = "pdf|json|tsx|ts|jsx|js|mjs|cjs|txt|jpg|jpeg|png|gif|svg|mp3|mp4|wav|zip|exe|msi|apk|md|rs|py|css|html|xlsx|xls|docx|doc|pptx|csv|toml|yaml|yml|lock|log|bat|ps1|sh|db|env|ini|cfg|dll|iso";
const TLDS = "com|org|net|io|ai|uk|dev|app|co|gov|edu|me|tv|info";

export const spell = (s: string): string => s.toUpperCase().split("").join(" ");

/** One piece of a name: digits become numbers, "_" and camel case a space. */
function piece(p: string): string {
  return p
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/(?<!\d)(19|20)\d\d(?!\d)/g, (m) => ` ${year(+m)} `)
    .replace(/\d+/g, (m) => ` ${numberWords(m)} `);
}

/** A domain label: "bbc" is spelled, "example" is said. */
const label = (l: string): string => (/^[^aeiouy\d-]{2,5}$/i.test(l) || /^(uk|io|ai|us|eu|tv)$/i.test(l) ? spell(l) : piece(l));

/** "8095" -> "eighty ninety five". */
const portWords = (port: string): string => (port.length === 4 ? `${numberWords(port.slice(0, 2))} ${numberWords(port.slice(2))}` : digits(port));

const host = (h: string): string => h.split(".").map(label).join(" dot ");

export function fileName(name: string): string {
  if (/^readme\.md$/i.test(name)) return "read me dot M D";
  const parts = name.split(".");
  const ext = parts.pop()!.toLowerCase();
  const stem = parts.filter(Boolean).map((p) => piece(p.replace(/-/g, " ")));
  return `${parts[0] === "" ? "dot " : ""}${stem.join(" dot ")}${stem.length ? " dot " : ""}${EXT[ext] ?? spell(ext)}`;
}

const FILE = new RegExp(`(?<![\\w/\\\\.@-])((?:[\\w-]*\\.)+(?:${EXTS}))(?![\\w/\\\\]|\\.\\w)`, "gi");
const segment = (s: string): string => (new RegExp(`\\.(?:${EXTS})$`, "i").test(s) || /^\.\w/.test(s) ? fileName(s) : piece(s.replace(/-/g, " ")));

/** Addresses, paths and file names in words. `put` shields the result from the rules that follow. */
export function sayAddresses(text: string, put: (said: string) => string): string {
  return (
    text
      // email
      .replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (m) => {
        const [user, at] = m.split("@");
        const who = user.split(/([._+-])/).map((p) => ({ ".": "dot", _: "underscore", "-": "dash", "+": "plus" })[p] ?? piece(p)).join(" ");
        return put(`${who} at ${host(at)}`);
      })
      // a full address: the site only (the rest is on screen); a local one with its port
      .replace(/\bhttps?:\/\/([^\s/?#:)\]]+)(?::(\d+))?([^\s)\]]*)/gi, (_m, h: string, port: string | undefined, rest: string) => {
        const tail = /[.,!?;:]+$/.exec(rest)?.[0] ?? "";
        const name = h.replace(/^www\./i, "");
        const p = port ? ` port ${portWords(port)}` : "";
        return put(`${/^[\d.]+$/.test(name) ? name.split(".").map(digits).join(" dot ") : host(name)}${p}`) + tail;
      })
      .replace(/\blocalhost:(\d{2,5})\b/g, (_m, port: string) => put(`localhost port ${portWords(port)}`))
      // Windows path
      .replace(/\b([A-Za-z]):\\((?:[^\\\s"<>|]+\\?)*)/g, (_m, drive: string, rest: string) => {
        const tail = /[.,!?;:]+$/.exec(rest)?.[0] ?? "";
        const segs = rest.slice(0, rest.length - tail.length).split("\\").filter(Boolean);
        return put([`${drive.toUpperCase()} drive`, ...segs.map(segment)].join(", ")) + tail;
      })
      // a site without "https": example.com, github.com/name
      .replace(new RegExp(`(?<![\\w@./\\\\-])((?:[a-z0-9-]+\\.)+(?:${TLDS}))((?:/[\\w.-]*[\\w-])*)/?(?![\\w-]|\\.\\w)`, "g"), (_m, h: string, path: string) =>
        put(host(h.replace(/^www\./, "")) + path.split("/").slice(1).map((s) => ` slash ${segment(s)}`).join("")),
      )
      // /usr/local/bin and src/lib/voice/file.ts (not "and/or", "km/h", "24/7")
      .replace(/(?<![\w./-])(\/?)((?:\.?[A-Za-z_][\w.-]*\/)+\.?[\w-]+(?:\.[\w-]+)*)/g, (m, lead: string, body: string) => {
        const segs = body.split("/");
        if (!lead && segs.length < 3 && !new RegExp(`\\.(?:${EXTS})$`, "i").test(body)) return m;
        return put((lead ? "slash " : "") + segs.map(segment).join(" slash "));
      })
      .replace(FILE, (m) => put(fileName(m)))
      .replace(/(?<![\w.])\.(env|gitignore)\b/gi, (_m, n: string) => put(`dot ${n}`))
      .replace(/(?<![\w@])@([A-Za-z]\w+)/g, "at $1")
  );
}
