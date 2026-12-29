// HTML for the generated chapters of the complete index: the A–Z glossary, the lists from data/*.json and the
// topic index. Pure string building (no browser); build.mjs prints it. Every cross-reference is an <a href="#id">,
// and every page number is <span class="pg" data-pg="id">, which build.mjs fills after the first print.
import { slug, covers } from "./collect.mjs";

// No "@" may appear in the PDF (the repo is public): "@-mentions" reads "at-mentions", a lone "@" reads "the at sign".
export const esc = (s) => String(s ?? "").replace(/@-/g, "at-").replace(/@\s?/g, "the at sign ").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\{/g, "&#123;").replace(/\}/g, "&#125;");
export const pg = (id) => `<span class="pg" data-pg="${id}"></span>`;
/** omnex://x and omnex:x are different events, so their anchors differ too. */
export const evAnchor = (name) => `r-ev-${slug(name.replace("://", "-tauri-"))}`;
const base = (f) => String(f).split("/").pop();
const ln = (id, text) => `<a href="#${id}">${text}</a>`;

/** Anchors of the generated rows and sections, so the glossary can link to what it explains. */
export function anchors(d) {
  const a = new Map(); // item id -> anchor
  const label = new Map(); // anchor -> text
  const put = (item, anchor, text) => { a.set(item, anchor); if (!label.has(anchor)) label.set(anchor, text); };
  for (const p of d.phrases) put(p.id, `vg-${slug(p.group)}`, `voice: ${p.group}`);
  for (const x of d.actions) put(x.id, `ag-${slug(x.group)}`, `actions: ${x.group}`);
  for (const s of d.settings) put(s.id, `sa-${slug(s.area)}`, `settings: ${s.area}`);
  for (const g of d.gestures) put(g.id, `r-gesture-${slug(g.gesture)}`, g.label);
  for (const g of d.gestureActions) put(g.id, `r-gact-${slug(g.action)}`, g.label);
  for (const t of d.tauri) put(t.id, `tm-${slug(t.module)}`, t.module);
  for (const e of d.events) put(e.id, evAnchor(e.name), e.name);
  for (const p of d.ports) put(p.id, `r-port-${p.port}`, `port ${p.port}`);
  for (const f of d.files) put(f.id, `r-file-${slug(f.name)}`, f.name);
  for (const p of d.pages) put(p.id, `r-page-${slug(p.page)}`, p.label);
  return { a, label, rows: new Set() };
}

/** The list links of one term: every pattern it covers, resolved to row or section anchors (deduplicated). */
function termLinks(t, d, anc, itemsAlt) {
  const out = [];
  const seen = new Set();
  for (const p of t.covers) {
    if (p.startsWith("setting:") && !p.endsWith("*")) {
      const an = `r-set-${slug(p.slice(8))}`;
      anc.label.set(an, p.slice(8));
      anc.rows.add(an);
      if (!seen.has(an)) { seen.add(an); out.push(an); }
      continue;
    }
    for (const it of itemsAlt) {
      if (![it.id, ...it.alt].some((id) => covers(p, id))) continue;
      const an = anc.a.get(it.id);
      if (an && !seen.has(an)) { seen.add(an); out.push(an); }
    }
  }
  return out;
}

// ------------------------------------------------------------------ glossary
export function glossaryHtml(terms, d, anc, itemsAlt) {
  const key = (t) => t.term.replace(/^[^A-Za-z0-9]+/, "").toLowerCase();
  const sorted = [...terms].sort((x, y) => (key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0));
  const byId = new Map(terms.map((t) => [t.id, t]));
  const letters = [...new Set(sorted.map((t) => (/[a-z]/.test(key(t)[0]) ? key(t)[0].toUpperCase() : "#")))];
  let h = `<section><h2 id="glossary">A–Z glossary</h2>
<p class="grp-intro">Every term of Omnex and Argus, A to Z: features, characters, parts, voice, camera, sync, backend modules, events, ports, data files and pages. "In the lists" links jump to the generated rows each term explains {cite:core-glossary}.</p>
<div class="letters">${letters.map((l) => ln(`gl-${l === "#" ? "num" : l}`, l)).join(" ")}</div>`;
  let cur = "";
  for (const t of sorted) {
    const l = /[a-z]/.test(key(t)[0]) ? key(t)[0].toUpperCase() : "#";
    if (l !== cur) { cur = l; h += `<h3 class="notoc letter" id="gl-${l === "#" ? "num" : l}">${l}</h3>`; }
    const see = t.see.filter((s) => byId.has(s)).map((s) => ln(`g-${s}`, esc(byId.get(s).term)));
    const links = termLinks(t, d, anc, itemsAlt);
    const shown = links.slice(0, 14).map((an) => `${ln(an, esc(anc.label.get(an)))} ${pg(an)}`);
    if (links.length > 14) shown.push(`and ${links.length - 14} more`);
    h += `<div class="ge" id="g-${t.id}"><div class="gt"><b>${esc(t.term)}</b> <span class="area">${esc(t.area)}</span></div><div class="gd">${esc(t.def)}</div>`;
    if (see.length) h += `<div class="gs"><i>See also:</i> ${see.join(", ")}</div>`;
    if (shown.length) h += `<div class="gs"><i>In the lists:</i> ${shown.join("; ")}</div>`;
    h += `</div>`;
  }
  return h + `</section>`;
}

// ------------------------------------------------------------------ topic index
const AREA_ORDER = ["Product and pages", "Characters", "Argus", "Companion", "Voice control", "Camera and gestures", "AI and models", "Sync, phone and servers", "Echo device", "Settings", "Data files", "Ports", "Events", "Backend modules", "Development and releases"];
const AREA_LISTS = {
  "Product and pages": [["tbl-pages", "Pages and tabs"], ["tbl-releases", "Releases and roadmap"]],
  Argus: [["vg-argus", "Argus phrases"], ["vg-argus-control", "Control phrases"], ["vg-argus-hands", "Hands phrases"], ["sa-argus-talk", "Talk settings"]],
  Companion: [["vg-companion", "Companion phrases"], ["sa-companion", "Companion settings"]],
  "Voice control": [["tbl-voice", "Voice phrases"], ["tbl-actions", "Voice actions"]],
  "Camera and gestures": [["tbl-gestures", "Gestures"], ["vg-camera", "Camera phrases"], ["sa-camera", "Camera settings"]],
  "AI and models": [["tbl-models", "Models"]],
  "Sync, phone and servers": [["tbl-ports", "Ports"], ["technical", "Technical reference"]],
  "Echo device": [["echo", "Echo chapter"]],
  Settings: [["tbl-settings", "Settings"]],
  "Data files": [["tbl-files", "Data files and storage keys"]],
  Ports: [["tbl-ports", "Ports"]],
  Events: [["tbl-events", "Events"]],
  "Backend modules": [["tbl-tauri", "Tauri commands"]],
  "Development and releases": [["tbl-releases", "Releases and roadmap"], ["decisions", "Decisions and versions"]],
};
export function topicIndexHtml(terms) {
  const areas = [...new Set([...AREA_ORDER, ...terms.map((t) => t.area)])].filter((a) => terms.some((t) => t.area === a));
  let h = `<section><h2 id="topic-index">Topic index</h2>
<p class="grp-intro">Every glossary term, grouped by topic, with its page. Click a term or a page number to jump there.</p>`;
  for (const a of areas) {
    const list = terms.filter((t) => t.area === a).sort((x, y) => (x.term.toLowerCase() < y.term.toLowerCase() ? -1 : 1));
    h += `<h3 id="ti-${slug(a)}" class="notoc">${esc(a)}</h3>`;
    const lists = (AREA_LISTS[a] || []).map(([id, text]) => `${ln(id, text)} ${pg(id)}`);
    if (lists.length) h += `<p class="small">Lists: ${lists.join("; ")}</p>`;
    h += `<div class="tix">${list.map((t) => `<div>${ln(`g-${t.id}`, esc(t.term))}<span class="dots"></span>${pg(`g-${t.id}`)}</div>`).join("")}</div>`;
  }
  return h + `</section>`;
}

// ------------------------------------------------------------------ the lists
const termLink = (owner, byId, id) => { const t = byId.get(owner.get(id)); return t ? ln(`g-${t.id}`, esc(t.term)) : ""; };
const groupBy = (list, f) => { const m = new Map(); for (const x of list) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };

export function listsHtml(d, terms, owner, exactAnchors) {
  const byId = new Map(terms.map((t) => [t.id, t]));
  const out = [];
  const rowId = (an) => (exactAnchors.has(an) ? ` id="${an}"` : "");

  // Voice phrases.
  let h = `<section><h2 id="tbl-voice">Voice phrases</h2>
<p class="grp-intro">Every built-in phrasing of voice control, the companion and Argus: ${d.phrases.length} entries in ${groupBy(d.phrases, (p) => p.group).size} groups. Patterns: (a|b) is one of the words, [x] is optional and &#123;slot&#125; is any words. Matching uses no AI and no tokens {cite:core-catalog}.</p>`;
  for (const [g, list] of groupBy(d.phrases, (p) => p.group)) {
    h += `<h3 id="vg-${slug(g)}">${esc(g)} <span class="cnt">${list.length}</span></h3><p class="small">Explained in: ${termLink(owner, byId, list[0].id)}</p>
<table class="cmd idx"><colgroup><col style="width:28%"><col style="width:55%"><col style="width:17%"></colgroup><thead><tr><th>What it does (example)</th><th>Ways to say it</th><th>File</th></tr></thead><tbody>`;
    for (const p of list) h += `<tr><td><b>${esc(p.describe)}</b><span class="say">"${esc(p.example)}"</span></td><td class="ph">${p.phrases.map(esc).join(" · ")}</td><td class="fl">${esc(base(p.source))}</td></tr>`;
    h += `</tbody></table>`;
  }
  out.push(h + `</section>`);

  // Voice actions.
  h = `<section><h2 id="tbl-actions">Voice actions</h2>
<p class="grp-intro">The action registry: ${d.actions.length} actions that phrases, the home AI, custom commands and chains turn into steps. "confirm" actions ask first {cite:core-commands}.</p>`;
  for (const [g, list] of groupBy(d.actions, (x) => x.group)) {
    h += `<h3 id="ag-${slug(g)}">${esc(g)} <span class="cnt">${list.length}</span></h3><p class="small">Explained in: ${termLink(owner, byId, list[0].id)}</p>
<table class="sm idx"><colgroup><col style="width:17%"><col style="width:40%"><col style="width:19%"><col style="width:8%"><col style="width:16%"></colgroup><thead><tr><th>Action</th><th>What it does</th><th>Parameters</th><th>Risk</th><th>Examples</th></tr></thead><tbody>`;
    for (const x of list) h += `<tr><td><code>${esc(x.action)}</code>${x.pc ? ' <span class="tag">PC</span>' : ""}</td><td>${esc(x.describe)}</td><td class="ph">${x.params.map(esc).join("<br>")}</td><td>${esc(x.risk)}</td><td class="say">${x.examples.map((e) => `"${esc(e)}"`).join(", ")}</td></tr>`;
    h += `</tbody></table>`;
  }
  out.push(h + `</section>`);

  // Settings.
  const areas = groupBy(d.settings, (s) => s.area);
  h = `<section><h2 id="tbl-settings">Settings</h2>
<p class="grp-intro">Every setting with its stored key, type and default: ${d.settings.length} keys in ${areas.size} areas. Keys that start with <code>device.</code> stay on one device; the others sync. Booleans are stored as 1 or 0 {cite:core-settings}, {cite:core-settings-parts}, {cite:core-tune}. "Other stored keys" are string constants found in the app code; "Backend stored keys" are found in the Rust code.</p>
<div class="chips">${[...areas.keys()].map((a) => `${ln(`sa-${slug(a)}`, esc(a))} ${pg(`sa-${slug(a)}`)}`).join(" · ")}</div>`;
  const perRow = new Set(["App", "Other stored keys", "Backend stored keys"]);
  for (const [a, list] of areas) {
    h += `<h3 id="sa-${slug(a)}">${esc(a)} <span class="cnt">${list.length}</span></h3><p class="small">Source: <code>${esc([...new Set(list.map((s) => s.source))].slice(0, 3).join(", "))}</code>${perRow.has(a) ? "" : `. Explained in: ${termLink(owner, byId, list[0].id)}`}</p>
<table class="set idx"><colgroup><col class="k"><col class="t"><col class="d"><col class="m"></colgroup><thead><tr><th>Key</th><th>Type</th><th>Default</th><th>What it does</th></tr></thead><tbody>`;
    for (const s of list) {
      const an = `r-set-${slug(s.key)}`;
      const see = perRow.has(a) ? ` ${termLink(owner, byId, s.id)}` : "";
      h += `<tr${rowId(an)}><td class="ph">${esc(s.key)}${s.note ? ` <span class="small">(${esc(s.note)})</span>` : ""}</td><td class="ph">${esc(s.type)}</td><td class="ph">${esc(s.default)}</td><td>${esc(s.doc)}${see ? ` <span class="see">→${see}</span>` : ""}</td></tr>`;
    }
    h += `</tbody></table>`;
  }
  out.push(h + `</section>`);

  // Gestures.
  h = `<section><h2 id="tbl-gestures">Gestures</h2>
<p class="grp-intro">Every gesture the Gestures hub lists (${d.gestures.length}), every gesture action (${d.gestureActions.length}) and the contexts that can change a gesture's meaning {cite:core-gestures}.</p>
<h3 id="tbl-gesture-list">Gestures and what they do by default</h3>
<table class="sm idx"><colgroup><col style="width:17%"><col style="width:17%"><col style="width:13%"><col style="width:35%"><col style="width:6%"><col style="width:12%"></colgroup><thead><tr><th>Id</th><th>Name</th><th>Kind</th><th>Default action</th><th>Sens.</th><th>Glossary</th></tr></thead><tbody>`;
  for (const g of d.gestures) h += `<tr id="r-gesture-${slug(g.gesture)}"><td class="ph">${esc(g.gesture)}</td><td>${esc(g.label)}</td><td>${esc(g.kindLabel)}</td><td>${esc(g.does) || '<span class="small">nothing by default</span>'}</td><td class="c">${g.sensable ? "yes" : ""}</td><td>${termLink(owner, byId, g.id)}</td></tr>`;
  h += `</tbody></table><h3 id="tbl-gesture-actions">Gesture actions</h3><div class="two">`;
  const half = Math.ceil(d.gestureActions.length / 2);
  for (const part of [d.gestureActions.slice(0, half), d.gestureActions.slice(half)]) {
    h += `<table class="sm idx"><thead><tr><th>Action id</th><th>What it does</th></tr></thead><tbody>`;
    for (const g of part) h += `<tr id="r-gact-${slug(g.action)}"><td class="ph">${esc(g.action)}</td><td>${esc(g.label)}</td></tr>`;
    h += `</tbody></table>`;
  }
  h += `</div><h3 id="tbl-gesture-contexts">Gesture contexts</h3><table class="sm idx"><thead><tr><th>Context</th><th>Meaning applies</th></tr></thead><tbody>${d.gestureContexts.map((c) => `<tr><td class="ph">${esc(c.context)}</td><td>${esc(c.words)}</td></tr>`).join("")}</tbody></table>`;
  out.push(h + `</section>`);

  // Pages.
  h = `<section><h2 id="tbl-pages">Pages and tabs</h2>
<p class="grp-intro">Every page of the app, grouped by the hub that holds it (${d.pages.length} pages). Pages marked Advanced show only in Advanced mode {cite:core-hubs}.</p>
<table class="sm idx"><colgroup><col style="width:15%"><col style="width:20%"><col style="width:18%"><col style="width:10%"><col style="width:37%"></colgroup><thead><tr><th>Page id</th><th>Label</th><th>Hub</th><th>Advanced</th><th>Glossary</th></tr></thead><tbody>`;
  for (const p of d.pages) h += `<tr id="r-page-${slug(p.page)}"><td class="ph">${esc(p.page)}</td><td>${esc(p.label)}</td><td>${esc(p.hub)}</td><td class="c">${p.advanced ? "yes" : ""}</td><td>${termLink(owner, byId, p.id)}</td></tr>`;
  h += `</tbody></table><h3 id="tbl-places">The seven places (second menu layout)</h3><table class="sm idx"><thead><tr><th>Place</th><th>Pages</th></tr></thead><tbody>${d.places.map((p) => `<tr><td><b>${esc(p.label)}</b></td><td class="ph">${p.pages.map(esc).join(", ")}</td></tr>`).join("")}</tbody></table>`;
  out.push(h + `</section>`);

  // Tauri commands.
  const mods = groupBy(d.tauri, (t) => t.module);
  h = `<section><h2 id="tbl-tauri">Tauri commands</h2>
<p class="grp-intro">Every Rust function marked <code>#[tauri::command]</code>: ${d.tauri.length} commands in ${mods.size} modules. The window calls them with invoke. "not listed" means the function is not in the handler list in handlers.rs, so the window cannot call it {cite:core-handlers}. The text is the function's doc comment, where it has one.</p>
<div class="chips">${[...mods.keys()].map((m) => ln(`tm-${slug(m)}`, esc(m))).join(" · ")}</div>
<table class="sm idx tauri"><colgroup><col style="width:31%"><col style="width:57%"><col style="width:12%"></colgroup><thead><tr><th>Command</th><th>What it does</th><th>Notes</th></tr></thead><tbody>`;
  for (const [m, list] of mods) {
    h += `<tr class="grp" id="tm-${slug(m)}"><td colspan="3">${esc(m)} <span class="small">(${esc(list[0].file)})</span> · ${termLink(owner, byId, list[0].id)}</td></tr>`;
    for (const t of list) h += `<tr><td class="ph">${esc(t.name)}</td><td>${esc(t.doc)}</td><td class="small">${[t.async ? "async" : "", t.registered ? "" : "not listed"].filter(Boolean).join(", ")}</td></tr>`;
  }
  out.push(h + `</tbody></table></section>`);

  // Events.
  h = `<section><h2 id="tbl-events">Events</h2>
<p class="grp-intro">Every event name in the code: ${d.events.length}. Tauri events (omnex://) travel between windows and the backend. Window events (omnex:) stay inside one window {cite:core-architecture}.</p>`;
  for (const [k, list] of groupBy(d.events, (e) => e.kind)) {
    h += `<h3 id="ev-${slug(k).slice(0, 20)}">${esc(k)} <span class="cnt">${list.length}</span></h3><table class="sm idx"><colgroup><col style="width:29%"><col style="width:35%"><col style="width:22%"><col style="width:14%"></colgroup><thead><tr><th>Name</th><th>Comment in code</th><th>Used in</th><th>Glossary</th></tr></thead><tbody>`;
    for (const e of list) h += `<tr id="${evAnchor(e.name)}"><td class="ph">${esc(e.name)}</td><td>${esc(e.doc)}</td><td class="fl">${e.files.slice(0, 4).map((f) => esc(base(f))).join(", ")}${e.files.length > 4 ? ` +${e.files.length - 4}` : ""}</td><td>${termLink(owner, byId, e.id)}</td></tr>`;
    h += `</tbody></table>`;
  }
  out.push(h + `</section>`);

  // Ports.
  h = `<section><h2 id="tbl-ports">Ports</h2>
<p class="grp-intro">Every local port the code, the setup scripts or the voice lab notes name: ${d.ports.length}. The technical chapter says who starts each one and whether it is reachable from the network.</p>
<table class="sm idx"><colgroup><col style="width:8%"><col style="width:50%"><col style="width:28%"><col style="width:14%"></colgroup><thead><tr><th>Port</th><th>What</th><th>Found in</th><th>Glossary</th></tr></thead><tbody>`;
  for (const p of d.ports) { const t = byId.get(owner.get(p.id)); h += `<tr id="r-port-${p.port}"><td class="num"><b>${p.port}</b></td><td>${t ? esc(t.def) : ""}</td><td class="fl">${p.files.slice(0, 4).map(esc).join(", ")}</td><td>${termLink(owner, byId, p.id)}</td></tr>`; }
  out.push(h + `</tbody></table></section>`);

  // Files.
  h = `<section><h2 id="tbl-files">Data files and storage keys</h2>
<p class="grp-intro">Omnex keeps its data in the app data folder, <code>%APPDATA%\\com.omnex.app</code> on Windows. These are the files and folders the Rust code writes there (${d.files.length}), and the browser storage keys the window keeps (${d.storage.length}) {cite:core-architecture}.</p>
<h3 id="tbl-files-appdata">App data folder</h3>
<table class="sm idx"><colgroup><col style="width:20%"><col style="width:50%"><col style="width:30%"></colgroup><thead><tr><th>Name</th><th>What it holds</th><th>Written by</th></tr></thead><tbody>`;
  for (const f of d.files) { const t = byId.get(owner.get(f.id)); h += `<tr id="r-file-${slug(f.name)}"><td class="ph">${esc(f.name)}</td><td>${t ? `${esc(t.def)} ${ln(`g-${t.id}`, "→")}` : ""}</td><td class="fl">${f.files.map((x) => esc(x.replace("src-tauri/src/", ""))).join(", ")}</td></tr>`; }
  h += `</tbody></table><h3 id="tbl-storage">Browser storage keys (localStorage)</h3><p class="small">These keys live in the window's own storage on this device. They do not sync.</p><table class="sm idx"><colgroup><col style="width:38%"><col style="width:62%"></colgroup><thead><tr><th>Key</th><th>Used in</th></tr></thead><tbody>`;
  for (const s of d.storage) h += `<tr><td class="ph">${esc(s.key)}</td><td class="fl">${s.files.slice(0, 3).map((x) => esc(x.replace(/^src\//, ""))).join(", ")}</td></tr>`;
  out.push(h + `</tbody></table></section>`);

  // Models.
  h = `<section><h2 id="tbl-models">Models</h2>
<p class="grp-intro">The ${d.models.length} Ollama models the AI models page offers, with their sizes where the Ollama library shows them {cite:core-models}. The quick and hard models of Argus are qwen3:1.7b and qwen4 {cite:core-memory}.</p>
<table class="sm idx"><colgroup><col style="width:14%"><col style="width:13%"><col style="width:14%"><col style="width:27%"><col style="width:32%"></colgroup><thead><tr><th>Model</th><th>Family</th><th>Labels</th><th>Sizes</th><th>About</th></tr></thead><tbody>`;
  for (const m of d.models) h += `<tr><td class="ph"><b>${esc(m.name)}</b></td><td>${esc(m.family)}</td><td>${m.labels.map(esc).join(", ")}</td><td class="fl">${m.tags.map(esc).join(", ")}</td><td>${esc(m.about)}</td></tr>`;
  out.push(h + `</tbody></table></section>`);

  // Releases and roadmap.
  h = `<section><h2 id="tbl-releases">Releases and roadmap</h2>
<p class="grp-intro">Published versions from CHANGELOG.md with their git tag dates, then the releases and features of docs/roadmap.json {cite:core-changelog}, {cite:core-roadmap}. The narrative history is in <a href="#decisions">Decisions and versions</a>.</p>
<h3 id="tbl-versions">Published versions</h3><table class="sm idx"><colgroup><col style="width:8%"><col style="width:10%"><col style="width:10%"><col style="width:22%"><col style="width:50%"></colgroup><thead><tr><th>Version</th><th>Date</th><th>Tag date</th><th>Name</th><th>First changes listed</th></tr></thead><tbody>`;
  for (const v of d.versions) h += `<tr><td class="ph"><b>${esc(v.version)}</b></td><td class="nw">${esc(v.date)}</td><td class="nw">${esc(v.tagDate)}</td><td>${esc(v.name)}</td><td>${v.first.map((b) => esc(b.length > 160 ? b.slice(0, b.lastIndexOf(" ", 157)) + " ..." : b)).join("<br>")}</td></tr>`;
  h += `</tbody></table><h3 id="tbl-roadmap-releases">Roadmap releases</h3><table class="sm idx"><colgroup><col style="width:7%"><col style="width:18%"><col style="width:9%"><col style="width:40%"><col style="width:26%"></colgroup><thead><tr><th>Id</th><th>Name</th><th>Status</th><th>Goal</th><th>Features</th></tr></thead><tbody>`;
  for (const r of d.roadmapReleases) h += `<tr id="r-rel-${slug(r.release)}"><td class="ph"><b>${esc(r.release)}</b></td><td>${esc(r.name)}</td><td>${esc(r.status)}</td><td>${esc(r.goal)}</td><td class="fl">${r.features.map((f) => ln(`r-feat-${slug(f)}`, esc(f))).join(", ")}</td></tr>`;
  h += `</tbody></table><h3 id="tbl-roadmap-features">Roadmap features</h3><table class="sm idx"><colgroup><col style="width:7%"><col style="width:28%"><col style="width:55%"><col style="width:10%"></colgroup><thead><tr><th>Id</th><th>Feature</th><th>About</th><th>Release</th></tr></thead><tbody>`;
  const relIds = new Set(d.roadmapReleases.map((r) => r.release));
  for (const f of d.roadmapFeatures) h += `<tr id="r-feat-${slug(f.feature)}"><td class="ph">${esc(f.feature)}</td><td>${esc(f.name)}</td><td>${esc(f.about)}</td><td>${f.release && relIds.has(f.release) ? ln(`r-rel-${slug(f.release)}`, esc(f.release)) : ""}</td></tr>`;
  out.push(h + `</tbody></table></section>`);
  return out.join("\n");
}
