// gen-c: the 10 layout skeletons from docs/page-layouts/SPEC.md. Each takes page content (HTML strings)
// and returns the page area, so every page shares the same header heights, spacing and panes.
(() => {
  const { I, esc } = window.K;
  const crumb = (hub, title) => `<div class="x-crumb">${hub ? `<span>${hub}</span><span class="sl">/</span>` : ""}<b>${title}</b></div>`;
  const top = (o) => `<header class="x-topbar">${crumb(o.hub, o.title)}${o.sub ? `<span class="x-topsub">${o.sub}</span>` : ""}${o.mid ?? ""}<div class="x-acts">${o.right ?? ""}</div></header>`;

  // List rows, groups and similar parts shared by several layouts.
  const item = (o) => `<div class="x-li ${o.on ? "on" : ""}">${o.lead ?? ""}<div class="x-li-t"><b>${o.title}</b>${o.sub ? `<small>${o.sub}</small>` : ""}</div>${o.right ? `<div class="x-li-r">${o.right}</div>` : ""}</div>`;
  const group = (title, items, right = "") => `<div class="x-lg"><div class="x-lg-h"><span>${title}</span>${right ? `<span>${right}</span>` : ""}</div>${items.join("")}</div>`;
  const tile = (o) => `<section class="x-tile ${o.cls ?? ""}" style="grid-column:span ${o.c ?? 3};grid-row:span ${o.r ?? 1}">${o.title ? `<div class="x-tile-h"><span class="x-tile-t">${o.icon ? I(o.icon, 14) : ""}${o.title}</span>${o.right ? `<span class="x-tile-r">${o.right}</span>` : ""}</div>` : ""}<div class="x-tile-b">${o.body}</div></section>`;
  const card = (o) => `<section class="x-card ${o.cls ?? ""}">${o.title ? `<div class="x-card-h"><div class="x-card-t">${o.lead ?? ""}<div><b>${o.title}</b>${o.sub ? `<small>${o.sub}</small>` : ""}</div></div>${o.right ? `<div class="x-card-r">${o.right}</div>` : ""}</div>` : ""}${o.body ? `<div class="x-card-b">${o.body}</div>` : ""}</section>`;
  const kcard = (o) => `<div class="x-kc ${o.cls ?? ""}"><div class="x-kc-h">${o.lead ?? ""}<div class="x-kc-t"><b>${o.title}</b>${o.sub ? `<small>${o.sub}</small>` : ""}</div>${o.badge ?? ""}${o.act ?? ""}</div>${o.body ? `<div class="x-kc-b">${o.body}</div>` : ""}${o.foot ? `<div class="x-kc-f">${o.foot}</div>` : ""}</div>`;
  const table = (cols, rows, o = {}) => `<table class="x-table ${o.cls ?? ""}"><colgroup>${cols.map((c) => `<col style="${c.w ? `width:${c.w}px` : ""}">`).join("")}</colgroup><thead><tr>${cols.map((c) => `<th class="${c.r ? "r" : ""}">${c.t}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr class="${r.sel ? "sel" : ""}">${r.cells.map((v, i) => `<td class="${cols[i].r ? "r" : ""} ${cols[i].cls ?? ""}">${v}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const node = (o) => `<div class="x-node ${o.on ? "on" : ""} ${o.sub ? "sub" : ""}" style="padding-left:${8 + (o.d ?? 0) * 16}px">${o.chev ? I(o.chev === "open" ? "chevD" : "chevR", 12, "x-nchev") : `<span class="x-nsp"></span>`}${o.icon ?? ""}<span class="x-nt">${o.t}</span>${o.right ? `<span class="x-nr">${o.right}</span>` : ""}</div>`;
  const day = (t, sub = "") => `<div class="x-day"><b>${t}</b>${sub ? `<span>${sub}</span>` : ""}</div>`;
  const ev = (o) => `<div class="x-ev"><span class="x-ev-time">${o.time}</span><span class="x-ev-dot ${o.tone ?? ""}">${I(o.icon ?? "check", 13)}</span><div class="x-ev-c"><div class="x-ev-h"><b>${o.title}</b>${o.badge ?? ""}</div>${o.body ? `<div class="x-ev-b">${o.body}</div>` : ""}${o.foot ? `<div class="x-ev-f">${o.foot}</div>` : ""}</div></div>`;
  const isec = (title, body, right = "") => `<div class="x-isec">${title ? `<div class="x-isec-h"><span>${title}</span>${right}</div>` : ""}${body}</div>`;

  window.L = {
    top, item, group, tile, card, kcard, table, node, day, ev, isec,
    // 1. Command header: big header, summary, stats strip, main action right; stacked sections below.
    command: (o) => `<div class="l1">
      <header class="l1-head"><div class="l1-t">${o.hub ? `<div class="x-eyebrow">${o.hub}</div>` : ""}<h1>${o.title}</h1><p>${o.summary}</p></div><div class="x-acts">${o.actions}</div></header>
      <div class="l1-stats x-stats">${o.stats}</div>
      <div class="l1-body">${o.body}</div></div>`,
    // 2. List and detail: filterable list on the left, the selected item's detail on the right.
    listDetail: (o) => `${top(o.top)}<div class="l2"><aside class="l2-list"><div class="l2-tools">${o.tools}</div><div class="l2-items">${o.list}</div>${o.listFoot ? `<div class="l2-foot">${o.listFoot}</div>` : ""}</aside><section class="l2-detail">${o.detail}</section></div>`,
    // 3. Bento grid: tiles of different sizes.
    bento: (o) => `${top(o.top)}<div class="l3"><div class="l3-grid" style="grid-template-rows:repeat(${o.rows ?? 4}, 1fr)">${o.grid}</div></div>`,
    // 4. Tabs and toolbar: tab strip under the title, toolbar with search, filter and sort, tidy grid.
    tabs: (o) => `<div class="l4"><header class="l4-head"><div><h2>${o.title}</h2>${o.summary ? `<p>${o.summary}</p>` : ""}</div><div class="x-acts">${o.actions ?? ""}</div></header>
      <nav class="x-tabs">${o.tabs}</nav><div class="l4-tool">${o.toolbar}</div><div class="l4-content">${o.content}</div></div>`,
    // 5. Inspector: main content in the center, inspector on the right.
    inspector: (o) => `${top(o.top)}<div class="l5"><section class="l5-main">${o.main}</section><aside class="l5-insp">${o.insp}</aside></div>`,
    // 6. Columns: grouped into status or category columns.
    columns: (o) => `${top(o.top)}${o.toolbar ? `<div class="l6-tool">${o.toolbar}</div>` : ""}<div class="l6" style="grid-template-columns:repeat(${o.cols.length}, 1fr)">${o.cols
      .map((c) => `<section class="x-col"><div class="x-col-h">${c.dot ?? ""}<b>${c.title}</b><em>${c.count ?? ""}</em><span class="sp"></span>${c.right ?? ""}</div><div class="x-col-b">${c.cards}</div>${c.foot ? `<div class="x-col-f">${c.foot}</div>` : ""}</section>`)
      .join("")}</div>`,
    // 7. Table first: dense table, sticky header, bulk-actions bar, filter chips.
    tableFirst: (o) => `${top(o.top)}<div class="l7"><div class="l7-chips">${o.chips}</div>${o.bulk ? `<div class="l7-bulk">${o.bulk}</div>` : ""}<div class="l7-table">${o.table}</div><div class="l7-foot">${o.foot}</div></div>`,
    // 8. Focus: one centered column, minimal chrome, floating action bar.
    focus: (o) => `<div class="l8"><div class="l8-chrome">${o.crumb}<span class="sp"></span>${o.right ?? ""}</div><div class="l8-col">${o.body}</div><div class="x-float">${o.bar}</div></div>`,
    // 9. Timeline: chronological feed with day separators and a small filter/calendar rail.
    timeline: (o) => `${top(o.top)}<div class="l9"><aside class="l9-rail">${o.rail}</aside><section class="l9-feed">${o.feed}</section></div>`,
    // 10. Workspace: three panes (tree / main / preview), like a pro tool.
    workspace: (o) => `${o.top ? top(o.top) : ""}<div class="l10" style="grid-template-columns:${o.cols ?? "264px 1fr 400px"}"><aside class="l10-tree">${o.tree}</aside><section class="l10-main">${o.main}</section><aside class="l10-prev">${o.preview}</aside></div>${o.status ? `<footer class="x-status">${o.status}</footer>` : ""}`,
  };
  void esc;
})();
