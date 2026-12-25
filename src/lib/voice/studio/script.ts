// Voice Studio: script import and character → voice mapping (tests: tests/ui/voiceStudioScript.test.mjs).
// Pure functions: no browser or Tauri APIs, so they run in node --test.
//
// Formats: TXT ("NAME: line", "NAME (direction): line", "NAME: [direction] line"), CSV (with or without a
// header; quotes per RFC 4180) and game dialogue JSON (arrays, {lines|dialogue|dialog|script|entries: []},
// {conversations: [{id, lines: []}]} and {id: {speaker, text}} maps).

export interface ScriptLine {
  /** Stable id inside the project ("l1", "l2", …; renumbered by the project, never reused). */
  id: string;
  character: string;
  text: string;
  /** Free text: "angry, whispering". Mapped to tags and settings by delivery.ts. */
  direction?: string;
  /** The game's own id for this line (CSV id column, JSON id or key), used in export names. */
  key?: string;
}

export interface ParseResult {
  lines: ScriptLine[];
  warnings: string[];
}

export const MAX_LINES = 5000;
export const MAX_TEXT = 2000;
export const NARRATOR = "Narrator";

/** "SHOPKEEPER" / "shopkeeper" → "Shopkeeper"; "old man" → "Old Man". */
export function titleName(s: string): string {
  const t = s.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!t) return NARRATOR;
  // Keep mixed-case names as typed ("McGregor"); only fix ALL CAPS and all lowercase.
  if (t !== t.toUpperCase() && t !== t.toLowerCase()) return t;
  return t.toLowerCase().replace(/(^|[\s_-])(\p{L})/gu, (_m, sep: string, c: string) => sep + c.toUpperCase());
}

function cleanText(s: string): string {
  return s.replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
}

class Builder {
  lines: ScriptLine[] = [];
  warnings: string[] = [];
  capped = false;
  add(character: string, text: string, direction?: string, key?: string) {
    let t = cleanText(text);
    let dir = direction ? cleanText(direction).slice(0, 120) : undefined;
    // "[laughing] Safe as houses." → direction "laughing".
    const lead = /^\[([^\]]{1,80})\]\s*/.exec(t);
    if (lead && !/^<\w+>$/.test(lead[1])) {
      dir = dir ? `${dir}, ${lead[1].trim()}` : lead[1].trim();
      t = t.slice(lead[0].length);
    }
    if (!t) return false;
    if (this.lines.length >= MAX_LINES) {
      if (!this.capped) this.warnings.push(`The script is long: only the first ${MAX_LINES} lines were imported.`);
      this.capped = true;
      return false;
    }
    const line: ScriptLine = { id: `l${this.lines.length + 1}`, character: titleName(character), text: t };
    if (dir) line.direction = dir;
    if (key) line.key = cleanText(key).slice(0, 80);
    this.lines.push(line);
    return true;
  }
  done(): ParseResult {
    return { lines: this.lines, warnings: this.warnings };
  }
}

/** A speaker label: 1–4 words of letters, digits, spaces, dots, apostrophes or dashes, optional "(direction)". */
const SPEAKER = /^\s*([\p{L}][\p{L}\p{N} .'_-]{0,40}?)\s*(?:\(([^)]{1,80})\))?\s*:\s+(.*)$/u;

export function parseTxt(text: string): ParseResult {
  const b = new Builder();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) continue;
    const m = SPEAKER.exec(line);
    const words = m ? m[1].trim().split(/\s+/).length : 0;
    if (m && words <= 4 && !/^(https?|ftp|mailto)$/i.test(m[1].trim())) b.add(m[1], m[3], m[2]);
    else b.add(NARRATOR, line);
  }
  return b.done();
}

/** RFC 4180 rows: quotes, doubled quotes, commas and newlines inside quotes. Also semicolon or tab files. */
export function csvRows(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = (first.match(/\t/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? "\t" : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const COLS = {
  character: /^(character|char|speaker|name|actor|who|voice|role)$/i,
  text: /^(line|text|dialogue|dialog|says|content|script|subtitle|en|english)$/i,
  direction: /^(direction|directions|emotion|mood|delivery|note|notes|tone|style)$/i,
  key: /^(id|key|line_id|lineid|line id|code|name_id)$/i,
};

export function parseCsv(text: string): ParseResult {
  const b = new Builder();
  const rows = csvRows(text.replace(/^\uFEFF/, ""));
  if (!rows.length) return b.done();
  const head = rows[0].map((h) => h.trim());
  const find = (re: RegExp) => head.findIndex((h) => re.test(h));
  let ci = find(COLS.character), ti = find(COLS.text);
  const di = find(COLS.direction), ki = find(COLS.key);
  const hasHeader = ti >= 0 || (ci >= 0 && head.length > 1);
  if (!hasHeader) { ci = 0; ti = 1; }
  if (ti < 0) ti = ci === 0 ? 1 : 0;
  rows.slice(hasHeader ? 1 : 0).forEach((r, i) => {
    const t = r[ti] ?? "";
    const added = b.add(ci >= 0 ? r[ci] ?? "" : NARRATOR, t, di >= 0 ? (r[di] ?? "").trim() || undefined : undefined, ki >= 0 ? (r[ki] ?? "").trim() || undefined : undefined);
    if (!added && !t.trim() && !b.capped) b.warnings.push(`Row ${i + 2} has no line, so it was skipped.`);
  });
  return b.done();
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const pick = (o: Obj, names: string[]): string | undefined => {
  for (const n of names) {
    const v = o[n];
    if (typeof v === "string" && v.trim()) return v;
    if (typeof v === "number") return String(v);
  }
  return undefined;
};
const SPEAKER_KEYS = ["character", "speaker", "name", "actor", "who", "char", "role"];
const TEXT_KEYS = ["text", "line", "dialogue", "dialog", "says", "content", "subtitle"];
const DIR_KEYS = ["direction", "emotion", "mood", "delivery", "note", "tone"];
const KEY_KEYS = ["id", "key", "line_id", "lineId"];
const LIST_KEYS = ["lines", "dialogue", "dialog", "script", "entries", "items"];

function isEntry(v: unknown): v is Obj {
  return isObj(v) && pick(v, TEXT_KEYS) !== undefined;
}

export function parseDialogueJson(text: string): ParseResult {
  const b = new Builder();
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (e) {
    b.warnings.push(`That JSON can't be read: ${(e as Error).message.slice(0, 120)}`);
    return b.done();
  }
  const addEntry = (o: Obj, fallbackKey?: string) => b.add(pick(o, SPEAKER_KEYS) ?? NARRATOR, pick(o, TEXT_KEYS) ?? "", pick(o, DIR_KEYS), pick(o, KEY_KEYS) ?? fallbackKey);
  const addList = (list: unknown[], prefix?: string) => list.forEach((x, i) => { if (isEntry(x)) addEntry(x, prefix ? `${prefix}_${i + 1}` : undefined); });
  if (Array.isArray(data)) addList(data);
  else if (isObj(data)) {
    const listKey = LIST_KEYS.find((k) => Array.isArray(data[k]));
    const convs = Array.isArray(data.conversations) ? data.conversations : Array.isArray(data.scenes) ? data.scenes : null;
    if (listKey) addList(data[listKey] as unknown[]);
    else if (convs) {
      for (const c of convs) {
        if (!isObj(c)) continue;
        const inner = LIST_KEYS.find((k) => Array.isArray(c[k]));
        if (inner) addList(c[inner] as unknown[], pick(c, ["id", "name", "key"]));
      }
    } else {
      // {"greet_1": {"speaker": …, "text": …}, …}
      for (const [k, v] of Object.entries(data)) if (isEntry(v)) addEntry(v, k);
    }
  }
  if (!b.lines.length && !b.warnings.length) b.warnings.push("No lines found. Each line needs a speaker and a text field.");
  return b.done();
}

/** Picks the parser from the file name, else from the text itself. */
export function parseScript(fileName: string, text: string): ParseResult {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (ext === "csv" || ext === "tsv") return parseCsv(text);
  if (ext === "json") return parseDialogueJson(text);
  if (ext === "txt" || ext === "md" || ext === "fountain") return parseTxt(text);
  const t = text.trimStart();
  if (t.startsWith("[") || t.startsWith("{")) return parseDialogueJson(text);
  const first = t.split(/\r?\n/, 1)[0] ?? "";
  if (/^[^:]*,[^:]*$/.test(first) && /(speaker|character|text|line)/i.test(first)) return parseCsv(text);
  return parseTxt(text);
}

/** Splits long narration into parts of at most `max` characters, at sentence ends (words if it must). */
export function splitNarration(text: string, max = 400): string[] {
  const sentences = text.replace(/\s+/g, " ").trim().match(/[^.!?…]+[.!?…]+["')\]]*|\S[^.!?…]*$/g) ?? [];
  const out: string[] = [];
  let cur = "";
  const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ""; };
  for (const s0 of sentences) {
    const s = s0.trim();
    if (s.length > max) {
      push();
      let piece = "";
      for (const w of s.split(" ")) {
        if ((piece + " " + w).trim().length > max) { out.push(piece.trim()); piece = w; } else piece = (piece + " " + w).trim();
      }
      cur = piece;
      continue;
    }
    if ((cur + " " + s).trim().length > max) push();
    cur = (cur + " " + s).trim();
  }
  push();
  return out;
}

/** Character names in order of first appearance (case-insensitive). */
export function characterNames(lines: ScriptLine[]): string[] {
  const seen = new Map<string, string>();
  for (const l of lines) {
    const k = l.character.toLowerCase();
    if (!seen.has(k)) seen.set(k, l.character);
  }
  return [...seen.values()];
}

export interface MappableVoice {
  key: string;
  name: string;
  styles?: string[];
  gender?: string;
}

/** Role words → voice styles that suit them. */
const ROLE_STYLES: [RegExp, string[]][] = [
  [/narrat|storytell|teller|chronicler/, ["storyteller", "narrator", "audiobook"]],
  [/host|announcer|presenter/, ["host", "announcer"]],
  [/assistant|computer|ai\b|robot|android/, ["assistant", "robot"]],
  [/villain|evil|dark lord|witch/, ["villain", "menacing", "dark"]],
  [/king|queen|lord|lady|noble/, ["regal", "noble"]],
];

/**
 * Maps each character to a voice key: an earlier pick that still exists, else a voice with the same name,
 * else one whose styles suit the role ("Narrator" → a storyteller voice). Others stay unmapped.
 */
export function autoMap(names: string[], voices: MappableVoice[], existing: Record<string, string>): Record<string, string> {
  const keys = new Set(voices.map((v) => v.key));
  const out: Record<string, string> = {};
  for (const n of names) {
    const prev = existing[n];
    if (prev && keys.has(prev)) { out[n] = prev; continue; }
    const low = n.toLowerCase();
    const same = voices.find((v) => v.name.toLowerCase() === low);
    if (same) { out[n] = same.key; continue; }
    const role = ROLE_STYLES.find(([re]) => re.test(low));
    if (role) {
      const v = voices.find((x) => (x.styles ?? []).some((s) => role[1].includes(s.toLowerCase())));
      if (v) out[n] = v.key;
    }
  }
  return out;
}

export function unmappedCharacters(names: string[], map: Record<string, string>): string[] {
  return names.filter((n) => !map[n]);
}

/** Plain text from an Omnex document (rich HTML or block JSON) or note, ready to voice as narration. */
export function plainFromDoc(content: string): string {
  const t = content.trim();
  if (t.startsWith("{") || t.startsWith("[")) {
    try {
      const out: string[] = [];
      const walk = (v: unknown) => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if ((k === "text" || k === "content") && typeof x === "string") out.push(x); else walk(x); }
      };
      walk(JSON.parse(t));
      if (out.length) return out.join("\n").replace(/[ \t]+/g, " ").trim();
    } catch { /* not JSON: treat as text */ }
  }
  return t
    .replace(/<(br|\/p|\/h\d|\/li|\/div)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/^#{1,6}\s+/gm, "").replace(/[*_`>]+/g, "")
    .replace(/[ \t]+/g, " ").replace(/ *\n[\s]*/g, "\n").trim();
}
