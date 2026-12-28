// Omnex overhaul looks: draws one screen. OX.screen({ l, h, t, m, c }) returns the HTML of a 1440 x 900 screen:
// l = look 1-10, h = hub id, t = "light" for the light version, m = "adv" for Advanced mode, c = Settings category.
(() => {
  const OX = window.OX;
  const { btn } = OX;
  OX.LOOKS = [];
  OX.addLook = (look) => { OX.LOOKS[look.n - 1] = look; };

  // The hub's header buttons: Simple shows at most one; Advanced adds the rest.
  OX.actions = (ctx) => {
    const a = ctx.adv;
    switch (ctx.h) {
      case "argus": return [btn("Talk to Argus", { icon: "mic", kind: "pri" }), ...(a ? [btn("Test my voice"), btn("Calibrate")] : [])];
      case "camera": return [btn("Teach a new gesture", { icon: "sparkle" }), ...(a ? [btn("Calibrate"), btn("Force camera off", { cls: "btn-danger" })] : [])];
      case "code": return a ? [btn("Pull requests 2", { kind: "ghost" }), btn("Open in VS Code", { kind: "ghost" })] : [];
      case "library": return [btn("New note", { icon: "plus", kind: "pri" }), ...(a ? [btn("Import")] : [])];
      case "ai": return [btn("Get models", { icon: "dl" }), ...(a ? [btn("Benchmark"), btn("Add connection")] : [])];
      case "system": return a ? [btn("Docker", { kind: "ghost" }), btn("Logs", { kind: "ghost" })] : [];
      case "chat": return a ? [btn("Export", { kind: "ghost" })] : [];
      default: return [];
    }
  };

  OX.ctx = (q) => {
    const l = Math.min(10, Math.max(1, Number(q.l) || 1));
    const h = OX.hub(q.h) ? q.h : "home";
    return { l, h, t: q.t === "light" ? "light" : "dark", adv: q.m === "adv", c: q.c || "", menu: q.menu === "1", look: OX.LOOKS[l - 1] };
  };

  OX.screen = (q) => {
    const ctx = OX.ctx(q);
    const look = ctx.look;
    const body = ctx.h === "home" ? look.home(ctx) : OX.body[ctx.h](ctx, (look.lay || {})[ctx.h]);
    const page = look.page ? look.page(ctx, body) : `<main class="pg">${OX.header(ctx, { sub: OX.hub(ctx.h).desc, actions: OX.actions(ctx), ...(look.hdr ? look.hdr(ctx) : {}) })}<div class="pg-b">${body}</div></main>`;
    return `<div class="scr lk${look.n} ${ctx.t === "light" ? "light" : ""} hub-${ctx.h} ${ctx.adv ? "adv" : ""}">${look.shell(ctx, page)}</div>`;
  };
})();
