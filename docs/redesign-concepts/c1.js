// Concept 1 "Carbon Calm": grouped left sidebar (collapses to icons) + page header + view tabs + one calm column.
// The sidebar picks the page; tabs pick the view inside it. AI answers use a serif, like the Claude app.
(() => {
  const X = window.RC;
  const { ic, btn, ib, chip, tag, tog, cb, rad, kbd, seg, av, pi, meter, dot, logo, pic, MAPS, CHATS, SESSIONS, STEPS, DIFF, AIS, STATS, TASKS, VOICE, SETTINGS_GROUPS, CHAT } = X;
  const GI = { Home: "home", Chat: "chat", Build: "code", Voice: "voice", Knowledge: "book", Automate: "auto", Track: "usage", Setup: "plug" };
  const groups = MAPS[1].filter((g) => g.g !== "Footer");

  // ---- sidebar: groups; the current group open; a short contextual list under it ----
  const side = (page, o = {}) => {
    const cur = groups.find((g) => g.p.includes(page));
    const rows = groups.map((g) => {
      if (g !== cur) return `<div class="s1-it grp">${ic(GI[g.g], 16)}<span>${g.g}</span>${ic("chevR", 13, "car")}</div>`;
      return `<div class="s1-it grp">${ic(GI[g.g], 16)}<span>${g.g}</span>${ic("chevD", 13, "car")}</div>` +
        g.p.map((p) => `<div class="s1-it sub ${p === page ? "on" : ""}">${p}${p === "Inbox" ? "<em>3</em>" : ""}${p === "Code" ? "<em>1</em>" : ""}</div>`).join("") + (o.after ?? "");
    }).join("");
    return `<aside class="s1">
      <div class="s1-top">${logo(22)}<span>Omnex</span><span class="sp"></span>${ib("side", { s: 16, t: "Collapse to icons (Ctrl B)" })}</div>
      <div class="s1-new">${ic("plus", 16)}<span>New chat</span><span class="sp"></span>${kbd("Ctrl N")}</div>
      <div class="s1-it">${ic("search", 16)}<span>Search or jump to…</span><span class="sp"></span>${kbd("Ctrl K")}</div>
      <div style="height:8px"></div>
      ${rows}
      <div class="s1-foot">${av("A", 30)}<div class="grow"><b>Alex</b><small>Main account</small></div>${ib("gift", { s: 15, cls: "news", t: "What's New" })}${ib("settings", { s: 15, t: "Settings", on: page === "Settings" })}</div>
    </aside>`;
  };
  const rail = () => `<aside class="s1 rail">
    <div style="padding:2px 0 14px">${logo(24)}</div>
    <div class="s1-it">${ic("plus", 18)}</div><div class="s1-it">${ic("search", 18)}</div><div style="height:10px"></div>
    ${groups.map((g) => `<div class="s1-it ${g.g === "Home" ? "on" : ""}">${ic(GI[g.g], 18)}</div>`).join("")}
    <div style="margin-top:auto" class="s1-it">${ic("settings", 18)}</div>${av("A", 30)}
  </aside>`;
  const head = (title, sub, acts = "", tabs = null, on = 0) => `<div class="ph"><div class="ph-row"><div class="grow"><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ""}</div>${acts}</div>${tabs ? `<div class="tabs">${tabs.map(([t, n], i) => `<span class="${i === on ? "on" : ""}">${t}${n ? `<em>${n}</em>` : ""}</span>`).join("")}</div>` : ""}</div>`;
  const page = (sideHtml, mainHtml) => `${sideHtml}<main class="main">${mainHtml}</main>`;

  const S = {};
  S.home = () => page(side("Overview"), `
    ${head("Good morning, Alex", "Friday, December 26 · everything Omnex is doing, at a glance", btn("Usage", { icon: "usage" }) + btn("New chat", { pri: true, icon: "plus" }), [["Today"], ["Activity"], ["Devices", "3"]])}
    <div class="pc">
      <div class="card stats">${STATS.map(([v, l, n]) => `<div class="stat"><b>${v}</b><span>${l}</span><small>${n}</small></div>`).join("")}</div>
      <div class="ov">
        <div class="col" style="gap:18px">
          <div class="card brief"><div class="ch">${ic("sun", 15, "acc")}Briefing</div>
            <div class="brief-t">3 tasks finished overnight</div>
            <p>The weekly report is ready, Slack #design is summarized, and Fix Arrange menu drag passed its tests. One coding session needs you.</p>
            <div class="row">${btn("Daily digest", { pri: true, sm: true, icon: "sparkle" })}${btn("Continue: Weekly usage report", { sm: true, icon: "undo" })}</div></div>
          <div class="card"><div class="ch">Continue<a>All chats →</a></div>
            ${CHATS.slice(0, 4).map((c) => `<div class="li">${pi(c.ai, 22)}<span class="grow ell">${c.t}</span><small>${c.m} · ${c.when}</small></div>`).join("")}
          </div>
        </div>
        <div class="col" style="gap:18px">
          <div class="card"><div class="ch">Your AIs<a>Limits →</a></div>
            ${AIS.map((a) => `<div class="ai">${pi(a.id, 26)}<div class="row"><b class="grow">${a.n}</b><small class="mut" style="font-size:12px">${a.pct}% used</small></div>${meter(a.pct, a.tone)}<small>${a.plan} · ${a.note}</small></div>`).join("")}
          </div>
          <div class="card"><div class="ch">Coding sessions<a>Code →</a></div>
            ${SESSIONS.slice(0, 3).map((s) => `<div class="li">${dot(s.tone)}<span class="grow ell">${s.t}</span>${tag(s.st, s.tone)}</div>`).join("")}
          </div>
        </div>
      </div>
    </div>`);

  S.chat = () => page(side("AI Chat", { after: `<div class="s1-lab">Recent chats</div>${CHATS.slice(0, 6).map((c, i) => `<div class="s1-rec ${i === 0 ? "on" : ""}"><span>${c.t}</span></div>`).join("")}` }), `
    ${head(CHAT.title, `${pi("anthropic", 14)} &nbsp;Claude · Opus 5.5 · Main account · 4 messages`.replace(/^/, ""), ib("star") + ib("external", { t: "Share" }) + ib("more"))}
    <div class="chat">
      <div class="thread">
        <div class="mu">${CHAT.u1}</div>
        <div class="ma"><p>${CHAT.a1}</p>${X.chatTable()}<p>${CHAT.a1b}</p>${X.toolLine()}
          <div class="macts">${ib("copy", { s: 14 })}${ib("refresh", { s: 14 })}${ib("heart", { s: 14 })}<span style="margin-left:6px">Claude · Opus 5.5 · 2.1 s</span></div></div>
        <div class="mu">${CHAT.u2}</div>
        <div class="ma"><p>${CHAT.a2}</p></div>
      </div>
      <div class="comp"><div class="ph2">Reply to Claude…</div>
        <div class="row">${ib("plus", { s: 16 })}${chip("Web", { icon: "globe" })}${chip("About you", { icon: "accounts", on: true })}<span class="sp"></span>${btn("Smart pick · Claude Opus 5.5", { sm: true, ghost: true, caret: true, icon: "star" })}${ib("voice", { s: 16 })}<span class="send">${ic("send", 16)}</span></div>
      </div>
    </div>`);

  S.code = () => page(side("Code", { after: `<div class="s1-lab">Omnex · 3 sessions</div>${SESSIONS.filter((s) => s.env === "Omnex").map((s, i) => `<div class="s1-rec ${i === 0 ? "on" : ""}">${dot(s.tone)}&nbsp;&nbsp;<span>${s.t}</span></div>`).join("")}<div class="s1-rec"><span>${ic("plus", 13)}&nbsp; New session</span></div>` }), `
    ${head("Companion wake word setting", `${ic("branch", 13)} companion-part1d-chat · worktree · Claude Code in Omnex · running 6 min`, btn("Terminal", { icon: "terminal" }) + btn("Open pull request", { pri: true, icon: "branch" }), [["Session"], ["Changes", "4"], ["Terminal"], ["Files"], ["Run"]])}
    <div class="code">
      <div class="tr">
        <div class="mu" style="align-self:flex-end;max-width:520px;background:var(--surface2);border:1px solid var(--line);padding:10px 15px;border-radius:16px 16px 6px 16px">Add a setting so the mic stays on for the companion wake word.</div>
        <div style="font-family:var(--serif);font-size:15.5px;line-height:1.6;margin:4px 0">I'll add an <code>alwaysListen</code> setting, wire it into the listener, and show it under How to call it.</div>
        ${STEPS.map(([i, a, f, d]) => `<div class="step">${ic(i, 14)}<span>${a}</span><code>${f}</code><span class="d ${d.includes("passed") ? "ok" : ""}">${d}</span></div>`).join("")}
        <div class="perm">${ic("terminal", 18, "acc")}<div class="grow"><b>Claude Code wants to run a command</b><code>git commit -m "Companion: Always listen for my wake word"</code></div>${btn("Deny", { sm: true })}${btn("Allow", { sm: true, pri: true })}</div>
        <div class="comp" style="width:auto;margin:auto 0 18px"><div class="ph2">Ask Claude Code to change something… Type @ for files</div>
          <div class="row">${btn("Ask", { sm: true, caret: true, icon: "check" })}${btn("Claude Code", { sm: true, caret: true, icon: "code" })}${btn("Smart pick · Opus 5.5", { sm: true, caret: true, icon: "star" })}${btn("High", { sm: true })}<span class="sp"></span><span class="send">${ic("send", 16)}</span></div></div>
      </div>
      <div class="side">
        <div class="side-h">${ic("diff", 15)}Changes<span class="sp"></span><span class="mut" style="font-weight:500;font-size:12.5px">+65 −11</span></div>
        <div class="files">
          <div class="file on">${ic("page", 13)}HomeParts.tsx<span class="p">+38</span><span class="m">−4</span></div>
          <div class="file">${ic("page", 13)}listen.ts<span class="p">+21</span><span class="m">−7</span></div>
          <div class="file">${ic("page", 13)}settings.ts<span class="p">+6</span></div>
        </div>
        <div class="diff">${DIFF.map(([k, n, t]) => `<div class="dl ${k}"><i>${n}</i>${X.ic ? t.replace(/</g, "&lt;") : t}</div>`).join("")}</div>
      </div>
    </div>`);

  S.voice = () => page(side("Voice"), `
    ${head("Voice", VOICE.sub, chip("Listening for “Hey Omnex”", { dot: "ok" }) + btn("Test my voice", { icon: "target" }), [["Home"], ["Commands", "268"], ["Listening"], ["Voices", "12"], ["Activity"]])}
    <div class="pc">
      <div class="vbar">${ic("search", 16, "dim")}<span class="ph2">Say or type a command, or search voice: “close notepad”, “wake word”, “Luna”…</span>${kbd("Ctrl F")}${btn("Run", { sm: true, icon: "play" })}</div>
      <div class="row" style="margin-top:12px;gap:8px">${VOICE.servers.map(([n, a]) => chip(`${n} <span class="mono" style="font-size:11px">${a}</span>`, { dot: "ok" })).join("")}</div>
      <div class="tiles">${VOICE.tiles.map(([i, t, s], k) => `<div class="tile ${k === 0 ? "on" : ""}"><span class="ti">${ic(i, 18)}</span><div><b>${t}</b><small>${s}</small></div></div>`).join("")}</div>
      <div class="vlow">
        <div class="card"><div class="ch">Last command<a>History →</a></div>
          <div class="row" style="font-size:15px">${ic("voice", 15, "acc")}<b>“${VOICE.last.said}”</b><span class="dim">→</span><span class="mut">${VOICE.last.did}</span></div>
          <div class="lat"><div><b>${VOICE.last.heard}</b><small>Heard</small></div><div><b>${VOICE.last.und}</b><small>Understood</small></div><div><b>${VOICE.last.done}</b><small>Done</small></div><span class="sp"></span>${btn("Again", { sm: true, icon: "refresh" })}</div></div>
        <div class="card"><div class="ch">Waiting for your OK<a>All 3</a></div>
          ${VOICE.waiting.map(([c, w]) => `<div class="li">${ic("sparkle", 14, "acc")}<b>${c}</b><small class="grow">${w}</small>${btn("OK", { sm: true, pri: true })}${btn("No", { sm: true, ghost: true })}</div>`).join("")}</div>
      </div>
      <div class="card" style="margin-top:16px;padding:14px 20px 6px"><div class="ch" style="margin-bottom:4px">Most used this week<a>All 268 commands →</a></div>
        <div class="vgrid">${VOICE.cmds.filter((r) => r[2] !== "Waiting").slice(0, 6).map(([c, d, by, n]) => `<div class="li">${ic("voice", 14, "dim")}<b style="white-space:nowrap">“${c}”</b><small class="grow ell">${d}</small><small>${n}×</small></div>`).join("")}</div></div>
    </div>`);

  S.companion = () => page(side("Companion"), `
    ${head("Companion", X.CP_SUB, `<span class="b">${tog(true)}<span>Companion on</span></span>` + btn("What's new") + btn("Test it", { pri: true, icon: "play" }), X.CP_TABS)}
    <div class="pc" style="padding-top:18px">${X.companionGrid()}</div>`);

  S.settings = () => {
    const th = [["Carbon", true, ["#101010", "#1c1c1c", "#8b5cf6"]], ["Paper", false, ["#f1efe9", "#ffffff", "#7c3aed"]], ["Midnight", false, ["#0b0f19", "#151b2a", "#6f8dff"]]];
    return page(side("Settings"), `
    ${head("Settings", "Every setting in one place. Type to find one.", `<span class="sel" style="width:260px;height:34px">${ic("search", 14, "dim")}<span class="dim">Find a setting</span><span class="sp"></span>${kbd("Ctrl F")}</span>`, SETTINGS_GROUPS.filter(([, t]) => !["Phone & devices", "Developer"].includes(t)).map(([, t]) => [t]), 1)}
    <div class="pc" style="padding-top:22px">
      <div class="set">
        <div><div class="sec-t">Theme</div><div class="card" style="padding:16px 20px"><div class="themes">${th.map(([n, on, c]) => `<div class="th ${on ? "on" : ""}"><div class="pv"><i style="width:30%;background:${c[0]}"></i><i style="flex:1;background:${c[1]};position:relative"><b style="position:absolute;left:12px;top:14px;width:50px;height:6px;border-radius:3px;background:${c[2]}"></b><b style="position:absolute;left:12px;top:28px;width:70px;height:5px;border-radius:3px;background:${on ? "#333" : "#ccc"};opacity:.6"></b></i></div><span>${on ? ic("check", 12, "acc") : ""}${n}</span></div>`).join("")}</div>
          <div class="row" style="margin-top:14px;gap:10px"><span class="mut" style="font-size:12.5px;width:64px">Accent</span>${["#8b5cf6", "#6f8dff", "#3fae8c", "#d9822b", "#d45d8b", "#8a8a8a"].map((c, i) => `<span class="acc-dot ${i === 0 ? "on" : ""}" style="background:${c}"></span>`).join("")}<span class="sp"></span><span class="mut" style="font-size:12.5px">Follow Windows light and dark</span>${tog(false)}</div></div></div>
        <div><div class="sec-t">Menu and layout</div><div class="card" style="padding:0">
          <div class="sr"><div class="grow"><b>Sidebar</b><small>Grouped pages. Collapse to icons with Ctrl B.</small></div>${seg(["Full", "Icons only", "Auto-hide"], "Full")}</div>
          <div class="sr"><div class="grow"><b>Density</b><small>Space between rows and cards</small></div>${seg(["Comfortable", "Compact"], "Comfortable")}</div>
          <div class="sr"><div class="grow"><b>AI answer font</b><small>How chat answers read</small></div>${seg(["Serif", "Sans"], "Serif")}</div>
          <div class="sr"><div class="grow"><b>Text size</b><small>All pages</small></div><span class="rng" style="width:140px"><i style="width:40%"></i></span><span class="mut num" style="width:44px;text-align:right">14 px</span></div>
        </div></div>
        <div><div class="sec-t">Start-up</div><div class="card" style="padding:0">
          <div class="sr"><div class="grow"><b>Logo animation</b><small>The hex logo moves while AI is working</small></div>${tog(true)}</div>
          <div class="sr"><div class="grow"><b>Play the intro when Omnex starts</b><small>With sound at 40% volume</small></div>${tog(true)}</div>
        </div></div>
      </div>
    </div>`);
  };

  S.map = () => page(rail(), `
    ${head("All pages", "41 pages in 8 groups. The sidebar shows the groups; Ctrl K jumps to any page by name.", btn("Expand sidebar", { icon: "side", kbd: "Ctrl B" }))}
    <div class="pc" style="padding-top:20px"><div class="map">
      ${MAPS[1].map((g) => `<div class="mg"><h3>${ic(GI[g.g] ?? "settings", 15)}${g.g === "Footer" ? "Sidebar footer" : g.g}<small>${g.p.length} pages</small></h3><p class="mg-d">${g.d}</p><ul>${g.p.map((p) => `<li>${pic(p, 13)}${p}</li>`).join("")}</ul></div>`).join("")}
    </div>
    <div class="tips">${[["side", "Sidebar", "Click a group to open it. The page you are on stays highlighted."], ["search", "Ctrl K", "Type any page, chat, setting or command."], ["cmd", "Ctrl 1 … 8", "Jump to a group. Ctrl B folds the sidebar to icons, like here."]].map(([i, t, d]) => `<div class="tip">${ic(i, 18, "acc")}<div><b>${t}</b><small>${d}</small></div></div>`).join("")}</div>
    </div>`);

  window.CONCEPTS = window.CONCEPTS || {};
  window.CONCEPTS[1] = { cls: "k1", themes: ["carbon", "paper", "midnight"], screens: S, get: "Installs" };
})();
