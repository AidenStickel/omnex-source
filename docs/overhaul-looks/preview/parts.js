// Omnex overhaul looks: shared building blocks (buttons, switches, the Argus hologram, CRT Bot, the Downloads bar,
// the Argus HUD panels and the Companion Live Stage). Every look styles these through its own CSS (looks.css).
(() => {
  const { I, PI } = window.R;
  const OX = window.OX;
  const D = OX.D;
  const asset = (rel) => (window.OX_ASSET_BASE ? new URL(rel, window.OX_ASSET_BASE).href : rel);
  const LOGO = () => window.OX_LOGO || asset("../../../src/assets/omnex-logo.png");

  const logo = (s = 24, cls = "") => `<img class="ox-logo ${cls}" src="${LOGO()}" width="${s}" height="${s}" alt="Omnex">`;
  const kbd = (t) => `<kbd class="kbd">${t}</kbd>`;
  const btn = (label, o = {}) => `<span class="btn ${o.kind ? "btn-" + o.kind : ""} ${o.cls || ""}">${o.icon ? I(o.icon, o.is || 15) : ""}${label ? `<span>${label}</span>` : ""}${o.kbd ? kbd(o.kbd) : ""}</span>`;
  const ib = (icon, o = {}) => `<span class="ib ${o.cls || ""}" title="${o.title || ""}">${I(icon, o.s || 16)}</span>`;
  const chip = (label, o = {}) => `<span class="chip ${o.cls || ""}">${o.dot ? `<i class="dot ${o.dot}"></i>` : ""}${o.icon ? I(o.icon, 13) : ""}${label}</span>`;
  const tog = (on = true) => `<span class="tog ${on ? "on" : ""}"><i></i></span>`;
  const seg = (opts, o = {}) => `<span class="seg ${o.cls || ""}">${opts.map((x) => { const on = x.startsWith("*"); return `<b class="${on ? "on" : ""}">${on ? x.slice(1) : x}</b>`; }).join("")}</span>`;
  const meter = (pct, cls = "") => `<span class="meter ${cls}"><i style="width:${pct}%"></i></span>`;
  const dot = (k = "ok") => `<i class="dot ${k}"></i>`;
  const av = (t = "A", cls = "") => `<span class="av ${cls}">${t}</span>`;
  const sel = (t) => `<span class="sel">${t}${I("chevD", 13)}</span>`;
  const ctl = (spec) => {
    const [k, v] = [spec.slice(0, spec.indexOf(":")), spec.slice(spec.indexOf(":") + 1)];
    if (k === "seg") return seg(v.split("|"));
    if (k === "tog") return tog(v === "1");
    if (k === "sel") return sel(v);
    if (k === "btn") return btn(v);
    return `<span class="val">${v}</span>`;
  };
  const row = (label, sub, control, cls = "") => `<div class="row ${cls}"><div class="row-t"><b>${label}</b>${sub ? `<small>${sub}</small>` : ""}</div>${control || ""}</div>`;
  const panel = (title, body, o = {}) => `<section class="pn ${o.cls || ""}" ${o.style ? `style="${o.style}"` : ""}>${title ? `<header class="pn-h">${o.icon ? I(o.icon, 15) : ""}<span>${title}</span>${o.count ? `<em>${o.count}</em>` : ""}<span class="sp"></span>${o.right || ""}</header>` : ""}<div class="pn-b">${body}</div></section>`;
  const link = (t) => `<span class="lnk">${t}</span>`;

  // ---------- links (preview: other screens; PDF: in-document anchors) ----------
  // Round 2 (finalists) screens carry ctx.v (e.g. "CS-A") and open finalist.html; round 1 screens open look.html.
  const who = (ctx) => (ctx.v ? { v: ctx.v } : { l: ctx.l });
  const pdfId = (ctx, h) => (ctx.v ? `#v${ctx.v}-${h}` : `#l${ctx.l}-${h}`);
  const page = (ctx) => (ctx.v ? "finalist.html" : "look.html");
  const href = (ctx, h, extra = {}) => {
    if (window.OX_PDF) return pdfId(ctx, h);
    const q = new URLSearchParams({ ...who(ctx), h, ...(ctx.t === "light" ? { t: "light" } : {}), ...(ctx.adv ? { m: "adv" } : {}), ...extra });
    return `${page(ctx)}?${q}`;
  };
  const toggleHref = (ctx, adv) => {
    if (window.OX_PDF) return pdfId(ctx, ctx.h);
    const q = new URLSearchParams({ ...who(ctx), h: ctx.h, ...(ctx.t === "light" ? { t: "light" } : {}), ...(adv ? { m: "adv" } : {}), ...(ctx.c ? { c: ctx.c } : {}) });
    return `${page(ctx)}?${q}`;
  };
  const navA = (ctx, h, inner, cls = "") => `<a class="${cls} ${ctx.h === h ? "on" : ""}" href="${href(ctx, h)}">${inner}</a>`;
  const simpleAdv = (ctx, cls = "") => `<span class="sa ${cls}" title="Simple hides advanced buttons and tabs"><a class="${ctx.adv ? "" : "on"}" href="${toggleHref(ctx, false)}">Simple</a><a class="${ctx.adv ? "on" : ""}" href="${toggleHref(ctx, true)}">Advanced</a></span>`;
  const gear = (ctx, cls = "") => {
    const h = OX.hub(ctx.h);
    return `<a class="gear ${cls}" href="${href(ctx, "settings", window.OX_PDF ? {} : { c: h.set })}" title="${h.label} settings">${I("gear", 16)}</a>`;
  };
  const tabsOf = (ctx) => (OX.hub(ctx.h).tabs || []).filter((t) => ctx.adv || !t[2]);
  const tabs = (ctx, cls = "") => {
    const t = tabsOf(ctx);
    if (!t.length) return "";
    return `<nav class="tabs ${cls}">${t.map(([id, label, adv], i) => `<span class="tab ${i === 0 ? "on" : ""} ${adv ? "adv" : ""}">${label}</span>`).join("")}</nav>`;
  };

  // ---------- the Argus hologram (Pulse Core rings, radial bars and core; src/lib/companion/holo/draw.ts) ----------
  const rnd = (i) => { const x = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); };
  const argus = (size = 200, o = {}) => {
    const c = 100;
    const bars = Array.from({ length: 64 }, (_, i) => {
      const a = (i / 64) * Math.PI * 2;
      const len = 6 + rnd(i + (o.seed || 0)) * (o.talk ? 22 : 12);
      const r1 = 52, r2 = r1 + len;
      return `<line x1="${(c + Math.cos(a) * r1).toFixed(1)}" y1="${(c + Math.sin(a) * r1).toFixed(1)}" x2="${(c + Math.cos(a) * r2).toFixed(1)}" y2="${(c + Math.sin(a) * r2).toFixed(1)}"/>`;
    }).join("");
    const ticks = Array.from({ length: 72 }, (_, i) => {
      const a = (i / 72) * Math.PI * 2, r1 = i % 6 ? 90 : 86, r2 = 93;
      return `<line x1="${(c + Math.cos(a) * r1).toFixed(1)}" y1="${(c + Math.sin(a) * r1).toFixed(1)}" x2="${(c + Math.cos(a) * r2).toFixed(1)}" y2="${(c + Math.sin(a) * r2).toFixed(1)}"/>`;
    }).join("");
    const id = "ag" + Math.round(rnd(size + (o.seed || 0)) * 1e6);
    return `<svg class="argus ${o.cls || ""}" width="${size}" height="${size}" viewBox="0 0 200 200" aria-label="Argus">
      <defs><radialGradient id="${id}"><stop offset="0" stop-color="#ffffff" stop-opacity=".95"/><stop offset=".35" stop-color="var(--holo)" stop-opacity=".9"/><stop offset="1" stop-color="var(--holo)" stop-opacity="0"/></radialGradient></defs>
      <circle cx="100" cy="100" r="96" fill="none" stroke="var(--holo)" stroke-opacity=".16" stroke-width="6"/>
      <g stroke="var(--holo)" stroke-opacity=".55" stroke-width="1">${ticks}</g>
      <circle cx="100" cy="100" r="80" fill="none" stroke="var(--holo)" stroke-opacity=".7" stroke-width="1.4" stroke-dasharray="38 8 6 8"/>
      <g stroke="var(--holo)" stroke-opacity=".85" stroke-width="2.2" stroke-linecap="round">${bars}</g>
      <circle cx="100" cy="100" r="46" fill="none" stroke="var(--holo)" stroke-opacity=".9" stroke-width="1.6"/>
      <circle cx="100" cy="100" r="38" fill="none" stroke="var(--holo)" stroke-opacity=".35" stroke-width="5" stroke-dasharray="3 5"/>
      <circle cx="100" cy="100" r="30" fill="url(#${id})"/>
      <circle cx="100" cy="100" r="10" fill="#fff" fill-opacity=".9"/>
    </svg>`;
  };
  const crt = (state = "idle", size = 64, cls = "") => `<img class="crt ${cls}" src="${asset(`../../redesign-concepts/crt/${state}.png`)}" width="${size}" height="${size}" alt="CRT Bot">`;

  // ---------- the Argus HUD panels (kept, restyled; src/lib/argus/talk/hud.ts: title + up to 8 lines, 3 at once) ----------
  const hud = (title, lines, cls = "") => `<div class="hud ${cls}"><div class="hud-t">${title}</div>${lines.map((l) => `<div class="hud-l">${l}</div>`).join("")}</div>`;
  const hudSet = (n = 3, cls = "") => D.hud.slice(0, n).map(([t, l]) => hud(t, l, cls)).join("");

  // ---------- the Downloads bar (kept, restyled; src/components/DownloadsBar.tsx "Steam Strip") ----------
  const dlBar = (ctx, cls = "") => {
    const d = D.downloads;
    return `<footer class="dlb ${cls}">
      <a class="dlb-side" href="${href(ctx, "system")}">${I("dl", 14)}<span>Get more in Apps</span></a>
      <a class="dlb-mid" href="${href(ctx, "system")}">
        <span class="dlb-top"><span class="dlb-lab">Downloads</span>${PI("ollama", 15)}<b>${d.name}</b><span class="dlb-pct">${d.pct}%</span><span class="sp"></span><span class="dlb-dim">${d.speed} · ${d.left}</span><span class="dlb-more">+${d.more} more</span></span>
        <span class="dlb-line"><i style="width:${d.pct}%"></i></span>
      </a>
      <span class="dlb-side r"><span class="dlb-dim">Update checks on</span><span class="dlb-ib">${I("pause", 12)}</span></span>
    </footer>`;
  };

  // ---------- the Companion Live Stage (kept, restyled; src/components/companion/StagePreview.tsx) ----------
  const STATES = ["Auto", "Idle", "Listening", "Thinking", "Talking", "Waving", "Sleeping"];
  const stage = (o = {}) => {
    const who = o.crt ? `<div class="stg-crt">${crt("talking", 88)}<div class="stg-bubble"><b>CRT Bot</b><span>Almost. qwen3.5:9b is at 62%, about 3 minutes left.</span></div></div>`
      : `<div class="stg-argus">${argus(o.size || 190, { talk: true, seed: 3 })}</div><div class="stg-huds">${hudSet(o.huds ?? 2, "sm")}</div>`;
    return `<div class="stg ${o.cls || ""}">
      <div class="stg-desk">
        <div class="stg-win w1"><i></i><i></i><i></i></div><div class="stg-win w2"><i></i><i></i></div>
        ${who}
        <span class="stg-tag">${dot("ok")}${o.crt ? "CRT Bot · talking" : "Argus · talking"}</span>
        <span class="stg-drag">drag it anywhere</span>
      </div>
      <div class="stg-ctl">${seg(STATES.slice(0, o.chips || 5).map((s, i) => (i === 4 ? "*" + s : s)), { cls: "stg-seg" })}<span class="sp"></span><span class="stg-size">Size</span><span class="slider"><i style="width:72%"></i><b style="left:72%"></b></span><span class="stg-px">400 px</span></div>
    </div>`;
  };

  // ---------- hub header (title, gear, tabs, actions, Simple/Advanced) ----------
  const header = (ctx, o = {}) => {
    const h = OX.hub(ctx.h);
    const acts = (o.actions || []).join("");
    return `<header class="hh ${o.cls || ""}">
      <div class="hh-row">
        ${o.icon === false ? "" : `<span class="hh-ic">${I(h.icon, 18)}</span>`}
        <div class="hh-t"><h1>${o.title || h.label}</h1>${o.sub ? `<p>${o.sub}</p>` : ""}</div>
        ${o.gearHere === false || ctx.h === "settings" ? "" : gear(ctx)}
        <span class="sp"></span>${acts}${o.sa === false ? "" : simpleAdv(ctx)}
      </div>
      ${o.tabs === false ? "" : tabs(ctx, o.tabsCls || "")}
    </header>`;
  };

  Object.assign(OX, { toggleHref, asset, logo, kbd, btn, ib, chip, tog, seg, meter, dot, av, sel, ctl, row, panel, link, href, navA, simpleAdv, gear, tabs, tabsOf, argus, crt, hud, hudSet, dlBar, stage, header, I, PI, rnd });
})();
