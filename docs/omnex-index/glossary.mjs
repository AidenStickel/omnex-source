// The hand-written glossary of the complete index: docs/omnex-index/glossary/*.json, one array of terms per file.
// A term: { "id", "term", "area", "def", "see": [term ids], "covers": [item ids or patterns ending in *] }.
// "covers" ties a term to the code-generated items it explains (voice:…, action:…, setting:…, gesture:…,
// gesture-action:…, tauri:…, event:…, port:…, file:…, page:…, plus the alt ids setting-area:… and action-group:…).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { covers, patternOk } from "./collect.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

export function loadGlossary() {
  const dir = path.join(here, "glossary");
  const terms = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort()) {
    const list = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    for (const t of list) terms.push({ see: [], covers: [], ...t, file: f });
  }
  return terms;
}

/** Which items no term covers, which patterns are too broad and which match nothing. */
export function coverage(terms, items) {
  const pats = terms.flatMap((t) => t.covers);
  const badPatterns = pats.filter((p) => !patternOk(p));
  const exact = new Set(pats.filter((p) => !p.endsWith("*")));
  const wild = pats.filter((p) => p.endsWith("*") && patternOk(p));
  const used = new Set();
  const missing = [];
  for (const it of items) {
    const ids = [it.id, ...(it.alt || [])];
    let ok = false;
    for (const id of ids) {
      if (exact.has(id)) { used.add(id); ok = true; }
      for (const w of wild) if (covers(w, id)) { used.add(w); ok = true; }
    }
    if (!ok) missing.push(it.id);
  }
  const unused = pats.filter((p) => !used.has(p));
  return { missing, badPatterns, unused };
}

/** term id -> the term, and item id -> the terms that cover it (first match wins for links). */
export function indexGlossary(terms, items) {
  const byId = new Map(terms.map((t) => [t.id, t]));
  const owner = new Map();
  for (const it of items) {
    const ids = [it.id, ...(it.alt || [])];
    const t = terms.find((t) => t.covers.some((p) => ids.some((id) => covers(p, id))));
    if (t) owner.set(it.id, t.id);
  }
  return { byId, owner };
}
