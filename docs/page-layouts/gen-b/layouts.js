// The 10 layout frames from docs/page-layouts/SPEC.md. Each takes the page's content for that
// layout and returns the page area (.pg). The side panel is added by K.shell().
(() => {
  const { I } = window.K;
  const NAMES = ["Command header", "List and detail", "Bento grid", "Tabs and toolbar", "Inspector", "Columns", "Table first", "Focus", "Timeline", "Workspace"];
  const L = {
    // 1. Command header: big header, summary, stats strip, main action right; stacked sections below.
    1: (d) => `<div class="pg l1">
      <header class="l1-hd"><div class="l1-top"><div class="l1-tt">${d.eyebrow ? `<div class="l1-eb">${d.eyebrow}</div>` : ""}<h1 class="k-h1">${d.title}</h1><p class="k-sub">${d.summary}</p></div><div class="l1-act">${d.actions}</div></div>
      ${window.K.stats(d.stats)}</header>
      <div class="l1-bd" style="${d.bodyStyle ?? ""}">${d.body}</div></div>`,
    // 2. List and detail: filterable list left, selected item's detail right.
    2: (d) => `<div class="pg l2">
      <div class="l2-l"><div class="l2-lh">${d.listHead}</div><div class="l2-items">${d.items}</div>${d.listFoot ? `<div class="l2-lf">${d.listFoot}</div>` : ""}</div>
      <div class="l2-d">${d.detailHead ?? ""}<div class="l2-db" style="${d.detailStyle ?? ""}">${d.detail}</div></div></div>`,
    // 3. Bento grid: tiles of different sizes, the most important biggest.
    3: (d) => `<div class="pg l3">${window.K.hdr(d.head, d.right ?? "", "k-hd", "padding-bottom:20px")}
      <div class="l3-g" style="grid-template-columns:${d.cols};grid-template-rows:${d.rows}">${d.tiles.map((t) => `<div class="k-card ${t.cls ?? ""}" style="grid-column:${t.c};grid-row:${t.r};${t.style ?? ""}">${t.title != null ? `<div class="k-card-h">${t.icon ? I(t.icon, 14, "mut") : ""}<span class="k-cap">${t.title}</span>${t.extra ?? ""}</div>` : ""}${t.html}</div>`).join("")}</div></div>`,
    // 4. Tabs and toolbar: tab strip under the title, toolbar with search/filter/sort, tidy grid.
    4: (d) => `<div class="pg l4">${window.K.hdr(d.head, d.right ?? "", "k-hd", "padding-bottom:14px")}${d.tabs}
      <div class="l4-tb">${d.toolbar}</div>
      <div class="l4-g" style="grid-template-columns:${d.cols};${d.gridStyle ?? ""}">${d.body}</div></div>`,
    // 5. Inspector: main content center, properties and actions on the right.
    5: (d) => `<div class="pg l5"><header class="k-bar">${d.bar}</header>
      <div class="l5-b"><div class="l5-m" style="${d.mainStyle ?? ""}">${d.main}</div><aside class="l5-i">${d.insp}</aside></div></div>`,
    // 6. Columns: content grouped into status or category columns.
    6: (d) => `<div class="pg l6">${window.K.hdr(d.head, d.right ?? "", "k-hd", "padding-bottom:16px")}${d.sub ?? ""}
      <div class="l6-b" style="grid-template-columns:repeat(${d.cols.length},1fr)">${d.cols.map((c) => `<div class="l6-c"><div class="l6-ch">${c.lead ?? ""}<b>${c.title}</b><span class="n">${c.n}</span><span class="sp"></span>${c.right ?? ""}</div><div class="l6-cc">${c.cards}</div>${c.add ? `<div class="l6-add">${I("plus", 13)}${c.add}</div>` : ""}</div>`).join("")}</div></div>`,
    // 7. Table first: dense table, sticky header, bulk-actions bar, filter chips.
    7: (d) => `<div class="pg l7">${window.K.hdr(d.head, d.right ?? "", "k-hd", "padding-bottom:16px")}
      <div class="l7-chips">${d.chips}</div><div class="l7-bulk">${d.bulk}</div>
      <div class="l7-t">${d.table}</div><div class="l7-f">${d.foot}</div></div>`,
    // 8. Focus: one centered column, minimal chrome, floating action bar at the bottom.
    8: (d) => `<div class="pg l8"><div class="l8-top">${d.top}</div><div class="l8-c" style="${d.style ?? ""}">${d.body}</div><div class="k-fab">${d.fab}</div></div>`,
    // 9. Timeline: chronological feed with day separators and a filter/calendar rail.
    9: (d) => `<div class="pg l9">${window.K.hdr(d.head, d.right ?? "", "k-hd", "padding-bottom:16px")}
      <div class="l9-b"><div class="l9-f">${d.feed}</div><aside class="l9-r">${d.rail}</aside></div></div>`,
    // 10. Workspace: three panes (tree or sections / main / preview), like a pro tool.
    10: (d) => `<div class="pg l10"><div class="l10-top">${d.top}</div>
      <div class="l10-b"><nav class="l10-t">${d.tree}</nav><div class="l10-m">${d.main}</div><aside class="l10-p">${d.preview}</aside></div></div>`,
  };
  window.LAYOUT = L;
  window.LAYOUT_NAMES = NAMES;
})();
