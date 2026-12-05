// 15 AI models (AI & Setup → Local models, and Installs → AI models): src/pages/LocalModelsPage.tsx,
// AiModelsPage.tsx, components/LocalTools.tsx, LocalTuningButton.tsx, lib/modelCatalog.ts. Mock data only.
(() => {
  const { I, PI, MT, btn, chip, badge, dot, tog, cb, rd, seg, input, sel, meter, kv, h3, link, stat, ring, spark, bars, cal } = window.K;
  const L = window.L;

  const RAM_FREE = 18.4;
  const MODELS = [
    { id: "qwen3:8b", gb: 5.2, p: "8.2B", q: "Q4_K_M", type: "llm", ctx: "40,960", loaded: true, tps: 62, used: "2m ago", labels: ["tools", "thinking"] },
    { id: "llama3.2:3b", gb: 2.0, p: "3.2B", q: "Q4_K_M", type: "llm", ctx: "131,072", loaded: false, tps: 118, used: "3h ago", labels: ["tools"] },
    { id: "qwen2.5-coder:7b", gb: 4.7, p: "7.6B", q: "Q4_K_M", type: "llm", ctx: "32,768", loaded: false, tps: 66, used: "5h ago", labels: ["coding", "tools"] },
    { id: "gemma3:12b", gb: 8.1, p: "12.2B", q: "Q4_K_M", type: "llm", ctx: "131,072", loaded: false, tps: 41, used: "yesterday", labels: ["vision"] },
    { id: "deepseek-r1:14b", gb: 9.0, p: "14.8B", q: "Q4_K_M", type: "llm", ctx: "131,072", loaded: false, tps: 34, used: "2d ago", labels: ["thinking"] },
    { id: "nomic-embed-text", gb: 0.27, p: "137M", q: "F16", type: "embedding", ctx: "8,192", loaded: false, tps: null, used: "today", labels: ["embedding"] },
  ];
  const POPULAR = [
    { n: "qwen3", fam: "Alibaba", d: "Qwen3 dense and mixture-of-experts models. Strong all-rounder with a thinking mode.", labels: ["tools", "thinking"], tags: [["0.6b", 0.52], ["1.7b", 1.4], ["4b", 2.5], ["8b", 5.2], ["14b", 9.3], ["30b", 19], ["32b", 20]] },
    { n: "gemma3", fam: "Google", d: "Google model built to run on a single GPU, with image input.", labels: ["vision"], tags: [["270m", 0.29], ["1b", 0.81], ["4b", 3.4], ["12b", 8.2], ["27b", 17]] },
    { n: "deepseek-r1", fam: "DeepSeek", d: "Open reasoning models that think step by step before answering.", labels: ["tools", "thinking"], tags: [["1.5b", 1.1], ["7b", 4.7], ["8b", 5.2], ["14b", 9.0], ["32b", 20], ["70b", 43]] },
    { n: "gpt-oss", fam: "OpenAI", d: "OpenAI's open-weight reasoning and agentic models.", labels: ["tools", "thinking"], tags: [["20b", 14], ["120b", 65]] },
    { n: "llama3.2", fam: "Meta", d: "Small Meta Llama 3.2 models for fast answers on modest hardware.", labels: ["tools"], tags: [["1b", 1.3], ["3b", 2.0]] },
    { n: "qwen2.5-coder", fam: "Alibaba", d: "Code-specialized Qwen2.5 for writing and fixing code.", labels: ["tools", "coding"], tags: [["1.5b", 1.0], ["7b", 4.7], ["14b", 9.0], ["32b", 20]] },
    { n: "phi4", fam: "Microsoft", d: "Microsoft Phi-4 14B: strong reasoning for its size.", labels: [], tags: [["14b", 9.1]] },
    { n: "mistral-nemo", fam: "Mistral AI", d: "12B model with a 128K context, built with NVIDIA.", labels: ["tools"], tags: [["12b", 7.1]] },
    { n: "qwen3-vl", fam: "Alibaba", d: "Qwen vision-language model: reads screenshots, photos and documents.", labels: ["vision", "tools"], tags: [["4b", 3.3], ["8b", 6.1], ["30b", 20]] },
    { n: "nomic-embed-text", fam: "Nomic", d: "Embedding model for Knowledge meaning search. Small and fast.", labels: ["embedding"], tags: [["latest", 0.27]] },
  ];
  const fitOf = (gb) => (gb * 1.2 <= RAM_FREE ? "fits" : gb <= RAM_FREE ? "tight" : "big");
  const FIT = { fits: ["Fits your PC", "ok"], tight: ["Tight fit", "warn"], big: ["Too big", "bad"] };
  const fit = (gb) => `<span class="x-small t-${FIT[fitOf(gb)][1]}" style="white-space:nowrap">● ${FIT[fitOf(gb)][0]}</span>`;
  const best = (m) => { const ok = m.tags.filter((t) => fitOf(t[1]) === "fits"); return ok.length ? ok[ok.length - 1] : m.tags[0]; };
  const size = (gb) => (gb < 1 ? `${Math.round(gb * 1024)} MB` : `${gb} GB`);
  const hub = "AI &amp; Setup";
  const speedBtn = btn("Local AI speed: Balanced", { icon: "gauge" });
  const meterRow = (label, v, text, tone = "") => `<div class="x-gap8"><div class="x-row"><span class="x-grow">${label}</span><b>${text}</b></div>${meter(v, tone)}</div>`;
  const live = `${meterRow("CPU", 22, "22%")}${meterRow("Memory", 43, "13.6 of 32.0 GB")}${meterRow("GPU load", 34, "34%", "acc")}${meterRow("GPU memory", 66, "7.9 of 12.0 GB", "acc")}`;
  const temps = `<div class="x-row" style="gap:24px"><span class="x-row x-small" style="gap:6px">${I("thermo", 14)}CPU <b style="color:var(--text)">54 °C</b></span><span class="x-row x-small" style="gap:6px">${I("thermo", 14)}GPU <b style="color:var(--text)">61 °C</b></span><span class="x-row x-small" style="gap:6px">${I("gpu", 14)}NVIDIA GeForce RTX 4070</span></div>`;
  const modelRow = (m, o = {}) => `<div class="x-r ${o.sel ? "sel" : ""}">${MT(m.id, 36)}<div class="x-r-t"><b>${m.id} ${m.loaded ? badge("1 loaded", "ok") : badge(m.type === "embedding" ? "Embedding" : "On disk")}</b><small>${size(m.gb)} · ${m.p} · ${m.q} · ${m.type} · Context ${m.ctx}</small></div><div class="x-r-a">${m.tps ? `<span class="x-small" style="width:72px;text-align:right">${m.tps} tok/s</span>` : `<span style="width:72px"></span>`}${m.loaded ? btn("Unload", { sm: true }) : btn("Load", { sm: true })}${btn("Run benchmark", { sm: true, ghost: m.type === "embedding" })}</div></div>`;
  const PICKS = [["Quick questions", "llama3.2:3b", "Fastest here (118 tok/s) · 41 thumbs up"], ["Coding", "qwen2.5-coder:7b", "Most answers that worked (23 of 26)"], ["Writing", "gemma3:12b", "Most thumbs up on emails and posts"], ["Reasoning", "deepseek-r1:14b", "Best on multi-step questions"]];

  const layouts = {
    1: () => L.command({
      hub: `${hub} · Local models`, title: "Local AI Center", summary: "Manage downloaded models, monitor memory and compare performance on this computer.",
      actions: speedBtn + btn("Open AI models", { pri: true, icon: "fwd", cls: "lg" }),
      stats: stat("6", "Models on this PC", { icon: "layers", sub: "29.3 GB on disk" }) + stat("qwen3:8b", "Loaded now", { icon: "bolt", sub: "5.9 GB on the GPU" }) + stat("18.4 GB", "Free memory", { icon: "memory", meter: 57, meterTone: "acc" }) + stat("34% · 61 °C", "GPU", { icon: "gpu", sub: "RTX 4070 · 12 GB" }) + stat("118 tok/s", "Fastest here", { icon: "gauge", sub: "llama3.2:3b" }),
      body: `<div class="x-grid2" style="grid-template-columns:1.1fr 1fr">
          ${L.card({ title: "This computer, live", right: `<span class="x-small">AMD Ryzen 7 7700 · 16 cores</span>`, body: `<div class="x-grid2" style="gap:16px 24px">${live}</div><div style="margin-top:14px">${temps}</div>` })}
          ${L.card({ title: "Best model for each task", right: `<span class="x-small">From your last 60 days</span>`, body: `<div class="x-gap8">${PICKS.map(([t, m, why]) => `<div class="x-row" style="gap:12px;min-height:32px"><b style="width:120px">${t}</b><span class="mono x-grow">${m}</span>${btn("Use", { sm: true })}</div>`).join("")}</div>` })}
        </div>
        <section class="x-card flush"><div class="x-card-h"><div class="x-card-t"><div><b>Downloaded models <span class="t-mut" style="font-weight:500">· Ollama</span></b></div></div>${input("Search downloaded models by name, size or quantization", { w: 380, cls: "sm" })}<span class="x-small">6 of 6</span></div><div class="x-rows">${MODELS.map((m) => modelRow(m)).join("")}</div></section>`,
    }),

    2: () => {
      const m = MODELS[0];
      return L.listDetail({
        top: { hub, title: "Local models", sub: "Ollama · 6 models · 29.3 GB", right: speedBtn + btn("Refresh models", { icon: "refresh" }) },
        tools: `<div class="x-row">${sel("Runtime: Ollama", { w: 200 })}${chip("● Running", { on: false })}</div>` + input("Search downloaded models") + `<div class="x-row">${chip("All", { on: true, count: 6 })}${chip("LLM", { count: 5 })}${chip("Embedding", { count: 1 })}${chip("Loaded", { count: 1 })}</div>`,
        list: L.group("Downloaded", MODELS.map((x, i) => L.item({ on: i === 0, lead: MT(x.id, 34), title: x.id, sub: `${size(x.gb)} · ${x.p} · ${x.q}`, right: x.loaded ? badge("Loaded", "ok") : x.tps ? `${x.tps} tok/s` : "" })), "29.3 GB") + L.group("Downloading", [L.item({ lead: MT("gemma3:27b", 34), title: "gemma3:27b", sub: `${meter(46, "acc")}`, right: "46%" })]),
        listFoot: `${I("installs", 14)}<span class="x-grow">Browse and download in Installs → AI models</span>${link("Open →")}`,
        detail: `<div class="l2-dhead">${MT(m.id, 56)}<div class="x-grow"><h2><span class="mono">${m.id}</span> ${badge("1 loaded", "ok")}</h2><p>Alibaba · tools, thinking · last used ${m.used}</p></div><div class="x-acts">${btn("Unload")}${btn("Chat", { icon: "chat" })}${btn("Run benchmark", { pri: true, icon: "gauge" })}</div></div>
          <div class="l2-dbody">
            <div class="x-stats">${stat("5.2 GB", "On disk")}${stat("8.2B", "Parameters")}${stat("Q4_K_M", "Quantization")}${stat("40,960", "Context")}${stat("5.9 GB", "GPU allocation", { sub: "Runtime-reported" })}</div>
            <div class="x-note ok">${I("okc", 15)}<span>Estimated weights fit available RAM; context and runtime overhead still need additional memory.</span></div>
            <div class="x-grid2" style="align-items:start">
              ${L.card({ title: "Last benchmark", sub: "Fixed tasks, warm start · today 09:20", body: L.table([{ t: "Task" }, { t: "Time", w: 70, r: true }, { t: "Speed", w: 90, r: true }], [["Quick answer", "1.8 s", "62 tok/s"], ["An email", "4.6 s", "58 tok/s"], ["A small function", "6.9 s", "55 tok/s"]].map((r) => ({ cells: r.map((v, i) => (i ? `<span class="mono">${v}</span>` : v)) })), { cls: "dense" }) })}
              ${L.card({ title: "Best for", sub: "From your own answers and votes", body: `<div class="x-gap12">${[["General chat", "38 answers · 31 thumbs up", 82], ["Tools and agents", "12 runs · 10 worked", 76], ["Coding", "qwen2.5-coder:7b does better", 48]].map(([t, s, v]) => `<div class="x-gap8"><div class="x-row"><b class="x-grow">${t}</b><span class="x-small">${s}</span></div>${meter(v, "acc")}</div>`).join("")}</div>` })}
            </div>
            <div class="x-grid2">
              ${L.card({ title: "Speed over the last 14 days", right: `<span class="x-small">tok/s</span>`, body: spark([58, 61, 60, 63, 59, 62, 64, 61, 57, 62, 63, 60, 62, 62], 400, 72) })}
              ${L.card({ title: "Memory estimate", right: `<span class="x-small">of 18.4 GB free</span>`, body: `<div style="display:flex;height:12px;border-radius:99px;overflow:hidden;background:#262626"><i style="width:28%;background:var(--accent-soft)"></i><i style="width:4%;background:#8a74d6"></i><i style="width:3%;background:#5f5394"></i></div><div class="x-row x-small" style="margin-top:12px;gap:16px"><span class="x-row" style="gap:6px">${dot("acc")}Weights 5.2 GB</span><span>Context 0.7 GB</span><span>Runtime 0.6 GB</span></div><p class="x-small" style="margin-top:10px">About 6.5 GB in use when loaded. KV cache and context length add memory.</p>` })}
            </div>
            <p class="x-small mono">C:\\Users\\Alex\\.ollama\\models\\manifests\\registry.ollama.ai\\library\\qwen3\\8b</p>
          </div>`,
      });
    },

    3: () => L.bento({
      top: { hub, title: "Local models", sub: "Ollama · running", right: speedBtn + btn("Open AI models", { pri: true, icon: "fwd" }) },
      grid:
        L.tile({ c: 5, r: 2, cls: "hero", title: "This computer, live", icon: "activity", right: "Updated every 3 s", body: `<div class="x-grid2" style="gap:18px 28px">${live}</div><div style="margin:24px 0 10px">${spark([18, 22, 20, 35, 48, 41, 30, 26, 22, 24, 38, 52, 46, 34, 28, 22, 26, 31, 44, 39, 30, 27], 500, 190)}</div><div class="x-row x-small"><span class="x-grow">GPU load, last 5 minutes</span>${temps.replace('NVIDIA GeForce RTX 4070', 'RTX 4070')}</div>` }) +
        L.tile({ c: 4, r: 2, title: "Loaded now", icon: "bolt", right: badge("1 loaded", "ok"), body: `<div class="x-row" style="gap:14px">${MT("qwen3:8b", 52)}<div><div class="mono" style="font-size:18px;font-weight:650">qwen3:8b</div><div class="x-small">5.2 GB · 8.2B · Q4_K_M</div></div></div>${kv([["GPU allocation", "5.9 GB"], ["Context", "40,960"], ["Speed", "62 tok/s"], ["Unloads", "after 5 min idle (Normal)"]], { w: 112, cls: "" }).replace('class="x-kv ', 'style="margin-top:18px" class="x-kv ')}<div class="x-gap8" style="margin-top:22px;padding-top:16px;border-top:1px solid var(--line)"><div class="x-row x-small"><span class="x-grow">Memory when loaded</span><span>6.5 of 18.4 GB free</span></div><div style="display:flex;height:10px;border-radius:99px;overflow:hidden;background:#262626"><i style="width:28%;background:var(--accent-soft)"></i><i style="width:4%;background:#8a74d6"></i><i style="width:3%;background:#5f5394"></i></div><div class="x-row x-small" style="gap:14px"><span>Weights 5.2 GB</span><span>Context 0.7 GB</span><span>Runtime 0.6 GB</span></div></div><div class="x-row" style="margin-top:auto">${btn("Unload", { sm: true })}${btn("Chat", { sm: true, icon: "chat" })}${btn("Run benchmark", { sm: true })}</div>` }) +
        L.tile({ c: 3, r: 2, title: "Downloading", icon: "installs", right: "1", body: `<div class="x-row" style="gap:10px">${MT("gemma3:27b", 36)}<div><b class="mono">gemma3:27b</b><div class="x-small t-warn">● Tight fit</div></div></div><div class="x-gap8" style="margin-top:16px">${meter(46, "acc")}<div class="x-row x-small"><span class="x-grow">downloading · 46%</span><span>7.8 / 17.0 GB</span></div></div><div class="x-row" style="margin-top:12px">${btn("Cancel", { sm: true })}</div><div class="x-gap8" style="margin-top:20px;padding-top:16px;border-top:1px solid var(--line)"><b style="font-size:12.5px">Download by name</b>${input("qwen3:4b", { icon: false, cls: "sm" })}${btn("Download", { sm: true })}</div><div class="x-note" style="margin-top:auto">${I("info", 14)}<span>Ollama progress is per layer. Refresh models after it finishes.</span></div>` }) +
        L.tile({ c: 4, r: 2, title: "Speed on this PC", icon: "gauge", right: "tok/s", body: bars(MODELS.filter((m) => m.tps).map((m) => [m.id.split(":")[0].replace("qwen2.5-coder", "coder"), Math.round((m.tps / 120) * 80), m.loaded, m.tps]), { h: 290 }) + `<p class="x-small" style="margin-top:auto">Fixed 128-token test; results depend on warm or cold loading.</p>` }) +
        L.tile({ c: 5, r: 2, title: "Best model for each task", icon: "star", right: "Last 60 days", body: `<div class="x-gap8">${[...PICKS, ["Embeddings", "nomic-embed-text", "Used by Knowledge meaning search"]].map(([t, m, why]) => `<div class="x-row" style="gap:12px;min-height:56px;border-bottom:1px solid var(--line)"><div class="x-grow"><b>${t}</b><div class="x-small">${why}</div></div><span class="mono x-small" style="color:var(--text)">${m}</span>${btn("Use", { sm: true })}</div>`).join("")}</div><p class="x-small" style="margin-top:auto">"Use" adds a Smart Router rule so that kind of message goes there when Auto is on.</p>` }) +
        L.tile({ c: 3, r: 2, title: "On disk", icon: "db", right: "29.3 GB", body: `<div class="x-gap8">${MODELS.map((m) => `<div class="x-row x-small" style="min-height:26px"><span class="mono x-grow" style="color:#cfcfcf">${m.id}</span><span>${size(m.gb)}</span></div>`).join("")}</div><div class="x-gap8" style="margin-top:18px"><div class="x-row x-small"><span class="x-grow">Drive C:</span><span>412 GB free</span></div>${meter(38)}</div><div class="x-tgl" style="margin-top:auto;padding-bottom:0"><div><b style="font-size:12.5px">Weekly updates</b><small>Only what changed</small></div>${tog(true)}</div>` }),
    }),

    4: () => {
      const card = (m) => { const r = best(m); const name = `${m.n}:${r[0]}`; const have = MODELS.some((x) => x.id === name || x.id === m.n); return `<div class="x-gc"><div class="x-gc-h">${MT(m.n, 36)}<div><b class="mono">${m.n}</b><small>${m.fam} · ${m.tags.map((t) => t[0]).slice(0, 4).join(" · ")}</small></div></div><p>${m.d}</p><div class="x-gc-f">${fit(r[1])}<span class="x-small">${r[0]} · ${size(r[1])}</span><span class="sp"></span>${have ? `<span class="x-small t-ok">✓ Installed</span>` : btn("Pull", { sm: true })}</div></div>`; };
      return L.tabs({
        title: "AI models", summary: "Browse models and download them in one place. Running, tuning and benchmarks stay in AI & Setup → Local models.",
        actions: `<span class="x-small">${RAM_FREE} GB free memory</span>` + sel("Download to: Ollama", { w: 200 }),
        tabs: [["🤗 Hugging Face"], ["Popular for Ollama", null, true], ["On this PC", 6]].map(([t, n, on]) => `<span class="${on ? "on" : ""}">${t}${n != null ? `<em>${n}</em>` : ""}</span>`).join(""),
        toolbar: input("Search popular models by name, maker, size or use", { w: 400 }) + ["All", "Tools", "Thinking", "Vision", "Coding", "Embedding"].map((l) => chip(l, { on: l === "All" })).join("") + `<span class="sp"></span><span class="x-small">24 models · checked Dec 1</span>`,
        content: `<div class="x-gap16"><div class="x-card" style="background:linear-gradient(120deg,#1c1830,#181818 60%);border-color:#2d2545"><div class="x-row" style="padding:18px 20px;gap:18px">${MT("qwen3", 52)}<div class="x-grow"><div class="x-row" style="gap:10px">${chip("★ Recommended for your PC", { on: true })}<span class="x-small">by Alibaba · Ollama library</span></div><div class="mono" style="font-size:18px;font-weight:650;margin-top:8px">qwen3:14b</div><p class="x-small" style="margin-top:2px">Qwen3 dense and mixture-of-experts models. Strong all-rounder with a thinking mode. ${fit(9.3)}</p></div>${btn("All sizes")}${btn("↓ Download 9.3 GB", { pri: true })}</div></div>
          <div class="x-grid3">${POPULAR.slice(1, 10).map(card).join("")}</div></div>`,
      });
    },

    5: () => {
      const m = POPULAR[8];
      const card = (x, on) => { const r = best(x); return `<div class="x-gc ${on ? "on" : ""}" style="padding:14px"><div class="x-gc-h">${MT(x.n, 36)}<div><b class="mono">${x.n}</b><small>${x.fam} · ${x.labels.join(", ") || "chat"}</small></div></div><div class="x-gc-f">${fit(r[1])}<span class="x-small">${r[0]}</span><span class="sp"></span>${MODELS.some((y) => y.id === `${x.n}:${r[0]}`) ? `<span class="x-small t-ok">✓ Installed</span>` : btn("Pull", { sm: true })}</div></div>`; };
      return L.inspector({
        top: { hub: "Installs", title: "AI models", sub: "Popular for Ollama", mid: `<span style="margin-left:8px">${seg(["🤗 Hugging Face", "Popular for Ollama", "On this PC · 6"], "Popular for Ollama")}</span>`, right: sel("Download to: Ollama", { w: 190, cls: "sm" }) },
        main: `<div class="x-row">${input("Search popular models by name, maker, size or use", { cls: "grow" })}${["All", "Tools", "Thinking", "Vision", "Coding"].map((l) => chip(l, { on: l === "Vision" })).join("")}</div>
          <div class="x-row x-small"><span class="x-grow">6 models with vision · from the Ollama library, checked Dec 1</span><span>${RAM_FREE} GB free memory</span></div>
          <div class="x-grid3">${[POPULAR[1], POPULAR[8], { n: "qwen3.5", fam: "Alibaba", labels: ["vision", "tools", "thinking"], tags: [["0.8b", 1.3], ["2b", 3.1], ["4b", 4.0], ["9b", 7.6], ["27b", 20]] }, { n: "llava", fam: "LLaVA", labels: ["vision"], tags: [["7b", 4.7], ["13b", 8.0], ["34b", 20]] }, { n: "qwen2.5vl", fam: "Alibaba", labels: ["vision"], tags: [["3b", 3.2], ["7b", 6.0], ["32b", 21]] }, { n: "gemma4", fam: "Google", labels: ["vision", "tools", "thinking", "audio"], tags: [["e2b", 7.5], ["e4b", 9.5], ["12b", 8.0], ["26b", 19]] }].map((x, i) => card(x, i === 1)).join("")}</div>
          ${L.card({ title: "On this PC", sub: "Ollama · 6 models · 29.3 GB", right: btn("Benchmarks and tuning in Local models →", { sm: true }), body: `<div class="x-row x-wrap" style="gap:8px">${MODELS.map((x) => chip(`${x.id}${x.loaded ? " · loaded" : ""}`, { on: x.loaded })).join("")}</div>` })}
          <div class="x-grid2">${L.card({ title: "Downloads", sub: "Progress shows here and at the top of this tab", body: `<div class="x-row" style="gap:12px">${MT("gemma3:27b", 32)}<div class="x-grow x-gap8"><div class="x-row"><b class="mono x-grow">gemma3:27b</b><span class="x-small">downloading · 46%</span></div>${meter(46, "acc")}</div>${btn("Cancel", { sm: true })}</div>` })}${L.card({ title: "Download by name", sub: "Any Ollama model, or a Hugging Face model address", body: `<div class="x-row">${input("Ollama model name, e.g. qwen3:4b", { icon: false, cls: "grow" })}${btn("Download")}</div>` })}</div>
          <p class="x-small">Downloads require internet and free disk space. Ollama progress is per layer. Refresh models after completion.</p>`,
        insp: `<div class="x-insp-head">${MT(m.n, 44)}<div><b class="mono">qwen3-vl</b><small>by Alibaba · Ollama library</small></div></div>
          <div class="x-insp-body">
            ${L.isec("", `<p class="x-small" style="color:#cfcfcf">${m.d}</p><div class="x-row" style="margin-top:12px;gap:6px">${chip("vision")}${chip("tools")}${chip("3 sizes")}</div>`)}
            ${L.isec("Choose a size", `<div class="x-card" style="overflow:hidden">${m.tags.map((t) => { const rec = t[0] === best(m)[0]; return `<div class="x-row" style="padding:9px 12px;border-top:1px solid var(--line);gap:10px;${rec ? "background:#1b1924" : ""}"><span class="mono" style="width:44px">${t[0]}</span><span class="x-small" style="width:56px">${size(t[1])}</span>${fit(t[1])}<span class="sp"></span>${rec ? badge("Recommended", "acc") : ""}</div>`; }).join("")}</div>`)}
            ${L.isec("", `<p class="x-small">Sizes are download sizes from the Ollama library (checked Dec 1). Fit compares the size plus about 20% working memory with your free RAM.</p>`)}
            ${L.isec("Good for", `<div class="x-row x-wrap" style="gap:6px">${chip("Screenshots")}${chip("Photos")}${chip("Scanned documents")}</div><p class="x-small" style="margin-top:12px">You already have one vision model: gemma3:12b (installed).</p>`)}
          </div>
          <div class="x-insp-foot">${btn("↓ Download recommended (8b · 6.1 GB)", { pri: true })}${btn("Open the model card", { icon: "external" })}</div>`,
      });
    },

    6: () => {
      const kc = (m, extra = {}) => L.kcard({ lead: MT(m.id, 32), title: `<span class="mono">${m.id}</span>`, sub: `${size(m.gb)} · ${m.p} · ${m.q}`, act: extra.act ?? (m.loaded ? btn("Unload", { sm: true }) : btn("Load", { sm: true })), foot: extra.foot ?? `${m.labels.map((l) => badge(l)).join("")}<span class="sp"></span><span class="x-small">${m.tps ? m.tps + " tok/s" : "embedding"}</span>` });
      const rec = (n, tag, gb, why) => L.kcard({ lead: MT(n, 32), title: `<span class="mono">${n}:${tag}</span>`, sub: `${size(gb)} · ${why}`, act: btn("Pull", { sm: true }), foot: `${fit(gb)}` });
      return L.columns({
        top: { hub, title: "Local models", sub: "Ollama · by state", right: speedBtn + btn("Open AI models", { pri: true, icon: "fwd" }) },
        toolbar: `${sel("Runtime: Ollama", { w: 190, cls: "sm" })}${input("Search downloaded models", { w: 300, cls: "sm" })}<span class="sp"></span><span class="x-row x-small" style="gap:16px"><span>${I("memory", 14)} 18.4 GB free</span><span>${I("gpu", 14)} 7.9 of 12.0 GB GPU</span><span>${I("thermo", 14)} 61 °C</span></span>`,
        cols: [
          { title: "Loaded", count: "1", dot: dot("ok"), cards: kc(MODELS[0]) + L.kcard({ title: "Memory now", sub: "Live system reading", body: `<div class="x-gap12" style="margin-top:4px">${meterRow("Memory", 43, "13.6 / 32 GB")}${meterRow("GPU memory", 66, "7.9 / 12 GB", "acc")}</div>` }) + L.kcard({ title: "Last benchmark", sub: "qwen3:8b · today 09:20", body: `<div class="x-gap8" style="margin-top:2px">${[["Quick answer", "1.8 s", "62 tok/s"], ["An email", "4.6 s", "58 tok/s"], ["A small function", "6.9 s", "55 tok/s"]].map(([t, a, b]) => `<div class="x-row"><span class="x-grow">${t}</span><span class="mono" style="width:48px;text-align:right">${a}</span><span class="mono" style="width:72px;text-align:right;color:var(--text)">${b}</span></div>`).join("")}</div>` }) + `<div class="x-note">${I("info", 14)}<span>Normal computer use keeps a model loaded 5 minutes after the last message.</span></div>`, foot: `${I("gauge", 13)} Local AI speed: Balanced · Normal` },
          { title: "On disk", count: "5", dot: dot(), cards: MODELS.slice(1).map((m) => kc(m)).join(""), foot: `${I("db", 13)} 29.3 GB in Ollama` },
          { title: "Downloading", count: "1", dot: dot("acc"), cards: L.kcard({ lead: MT("gemma3:27b", 32), title: `<span class="mono">gemma3:27b</span>`, sub: "17 GB · tight fit for your PC", act: btn("Cancel", { sm: true }), body: `<div class="x-gap8" style="margin-top:2px">${meter(46, "acc")}<div class="x-row"><span class="x-grow">downloading · 46%</span><span>7.8 / 17.0 GB</span></div></div>` }) + `<div class="x-note">${I("info", 14)}<span>Ollama progress is per layer. Downloads need internet and free disk space.</span></div>` + L.kcard({ title: "Finished recently", sub: "Refresh models after a download", body: `<div class="x-gap8" style="margin-top:2px">${[["qwen3:8b", "5.2 GB · today 09:12"], ["llama3.2:3b", "update · 310 MB · Fri"], ["nomic-embed-text", "update · 12 MB · Fri"]].map(([n, d]) => `<div class="x-row"><span class="mono x-grow" style="color:#cfcfcf">${n}</span><span>${d}</span></div>`).join("")}</div>` }) + L.kcard({ title: "Download by name", sub: "Any Ollama model, e.g. qwen3:4b", body: `<div class="x-row" style="margin-top:4px">${input("qwen3:4b", { icon: false, cls: "grow sm" })}${btn("Download", { sm: true })}</div>` }), foot: `${I("installs", 13)} Weekly updates: on` },
          { title: "Recommended for your PC", count: "6", dot: dot("acc"), cards: rec("qwen3", "14b", 9.3, "all-rounder") + rec("gpt-oss", "20b", 14, "reasoning") + rec("phi4", "14b", 9.1, "reasoning") + rec("qwen3-vl", "8b", 6.1, "reads screenshots") + rec("mistral-nemo", "12b", 7.1, "128K context") + rec("deepseek-r1", "8b", 5.2, "thinks step by step"), foot: `${I("star", 13)} Picked for 18.4 GB free memory` },
        ],
      });
    },

    7: () => {
      const selIds = new Set(["gemma3:12b", "deepseek-r1:14b"]);
      return L.tableFirst({
        top: { hub, title: "Local models", sub: "Ollama · 6 on this PC · 8 recommended", right: speedBtn + btn("Run benchmark", { pri: true, icon: "gauge" }) },
        chips: `${chip("Runtime: Ollama", { on: true, x: true })}${chip("Show: On this PC + recommended", { chev: true })}${chip("Hide too big", { on: true, x: true })}${chip("Add filter", { icon: "plus", dashed: true })}<span class="sp"></span>${input("Search models by name, size or quantization", { w: 320, cls: "sm" })}${sel("Sort: Status", { icon: "sort", cls: "sm", w: 150 })}`,
        bulk: `${cb(true)}<b>2 selected</b><span class="x-small">17.1 GB on disk</span><span class="sp"></span>${btn("Run benchmark", { sm: true, icon: "gauge" })}${btn("Load", { sm: true })}${btn("Update", { sm: true, icon: "refresh" })}${btn("Remove", { sm: true, danger: true, icon: "trash" })}${btn("Clear", { sm: true, ghost: true })}`,
        table: L.table(
          [{ t: cb(false), w: 44 }, { t: "Model", w: 240 }, { t: "Size", w: 84, r: true }, { t: "Parameters", w: 100, r: true }, { t: "Quantization", w: 112 }, { t: "Type", w: 100 }, { t: "Fit", w: 128 }, { t: "Status", w: 144 }, { t: "Speed", w: 92, r: true }, { t: "Last used" }, { t: "", w: 92, r: true }],
          [...MODELS, { id: "gemma3:27b", gb: 17, p: "27.4B", q: "Q4_K_M", type: "llm", dl: true, tps: null, used: "—" }, ...[["qwen3:14b", 9.3, "14.8B"], ["gpt-oss:20b", 14, "20.9B"], ["phi4:14b", 9.1, "14.7B"], ["qwen3-vl:8b", 6.1, "8.8B"], ["mistral-nemo:12b", 7.1, "12.2B"], ["deepseek-r1:8b", 5.2, "8.2B"], ["qwen3:4b", 2.5, "4.0B"]].map(([id, gb, p]) => ({ id, gb, p, q: "Q4_K_M", type: "llm", rec: true, tps: null, used: "—" }))].map((m) => ({ sel: selIds.has(m.id), cells: [cb(selIds.has(m.id)), `<span class="x-cell">${MT(m.id, 26)}<span class="mono"><b>${m.id}</b></span></span>`, size(m.gb), m.p, `<span class="mono">${m.q}</span>`, m.type, fit(m.gb), m.loaded ? badge("1 loaded", "ok") : m.dl ? badge("Downloading 46%", "acc") : m.rec ? badge("Recommended") : badge("On disk"), m.tps ? `<span class="mono">${m.tps} tok/s</span>` : `<span class="t-dim">—</span>`, m.used, `<span class="x-row" style="justify-content:flex-end">${m.dl ? btn("Cancel", { sm: true }) : m.rec ? btn("Pull", { sm: true }) : m.loaded ? btn("Unload", { sm: true }) : btn("Load", { sm: true, ghost: m.type === "embedding" })}</span>`] })),
        ),
        foot: `<span>GPU memory: 7.9 of 12.0 GB in use · Model allocation is not total GPU capacity. LM Studio does not report VRAM through this API.</span>`,
      });
    },

    8: () => L.focus({
      crumb: `<div class="x-crumb"><span>${hub}</span><span class="sl">/</span><span>Local models</span><span class="sl">/</span><b>Benchmark</b></div>`,
      right: `<span class="x-small">Runs on this PC · no cost</span>`,
      body: `<h1>Benchmark a model</h1><p class="l8-lead">Runs the same three short tasks (a quick answer, an email, a small function) and times them on this PC. Results also feed AI status and the best-model picks.</p>
        <div class="x-row">${sel("qwen3:8b · Ollama", { icon: "layers", w: 300 })}<span class="x-small">Loaded · 5.2 GB · Q4_K_M</span><span class="sp"></span>${badge("Warm start")}</div>
        ${L.card({ title: "Results", sub: "Today 09:20 · fixed 128-token test", cls: "flush", body: L.table([{ t: "Task" }, { t: "Time", w: 90, r: true }, { t: "Speed", w: 110, r: true }, { t: "Answer starts" }], [["Quick answer", "1.8 s", "62 tok/s", "Paris is the capital of France…"], ["An email", "4.6 s", "58 tok/s", "Hi Sam, thanks for the update on…"], ["A small function", "6.9 s", "55 tok/s", "def parse_date(text: str) -> date:"]].map((r) => ({ cells: [r[0], `<span class="mono">${r[1]}</span>`, `<span class="mono">${r[2]}</span>`, `<span class="t-mut">${r[3]}</span>`] }))) })}
        ${L.card({ title: "Compared with your other models", sub: "Average tokens per second on this PC", body: `<div class="x-gap12">${MODELS.filter((m) => m.tps).map((m) => `<div class="x-row" style="gap:12px"><span class="mono" style="width:150px">${m.id}</span>${meter((m.tps / 120) * 100, m.loaded ? "acc" : "")}<b style="width:72px;text-align:right">${m.tps} tok/s</b></div>`).join("")}</div>` })}
        <div class="x-note acc">${I("star", 14)}<span>qwen3:8b is your best pick for general chat. "Use" adds a Smart Router rule so that kind of message goes there when Auto is on.</span></div>`,
      bar: `<span class="x-ftxt">${I("gauge", 14)}62 tok/s average</span><span class="x-fsep"></span>${btn("Run again", { icon: "refresh" })}${btn("Use for general chat", { icon: "star" })}${btn("Run benchmark on all", { pri: true, icon: "gauge" })}`,
    }),

    9: () => L.timeline({
      top: { hub, title: "Local models", sub: "Activity", right: speedBtn + btn("Open AI models", { pri: true, icon: "fwd" }) },
      rail: `${cal({ marks: [1, 3, 4, 5] })}<div><div class="x-rail-h">Show</div>${[["Downloads", 3, true], ["Load and unload", 6, true], ["Benchmarks", 2, true], ["Heat warnings", 1, true], ["Updates", 2, true]].map(([n, c, on]) => `<div class="x-filt">${cb(on)}<span>${n}</span><em>${c}</em></div>`).join("")}</div><div><div class="x-rail-h">Heat warnings</div><div class="x-gap8"><div class="x-tgl" style="padding:0;border:0"><div><b style="font-size:12.5px">Warn me when it runs hot</b></div>${tog(true)}</div><div class="x-row x-small"><span class="x-grow">GPU limit</span><b style="color:var(--text)">85 °C</b></div><div class="x-row x-small"><span class="x-grow">CPU limit</span><b style="color:var(--text)">95 °C</b></div></div></div><div><div class="x-rail-h">This computer</div>${kv([["CPU", "Ryzen 7 7700"], ["Memory", "32 GB"], ["GPU", "RTX 4070 · 12 GB"]], { w: 64 })}</div>`,
      feed: L.day("Today", "Saturday, December 5") +
        L.ev({ time: "10:31", icon: "installs", tone: "acc", title: "Downloading gemma3:27b", badge: badge("46%", "acc"), body: "7.8 of 17.0 GB. Tight fit for your PC: close other apps before loading it.", foot: meter(46, "acc") }) +
        L.ev({ time: "09:20", icon: "gauge", tone: "ok", title: "Benchmark: qwen3:8b · 62 tok/s", badge: badge("Benchmark"), body: "Quick answer 1.8 s · An email 4.6 s · A small function 6.9 s." }) +
        L.ev({ time: "09:12", icon: "bolt", title: "qwen3:8b loaded", badge: badge("Load"), body: "5.9 GB on the GPU. Unloads after 5 minutes idle (Normal computer use)." }) +
        L.day("Yesterday", "Friday, December 4") +
        L.ev({ time: "22:05", icon: "thermo", tone: "warn", title: "GPU ran hot: 83 °C", badge: badge("Heat warning", "warn"), body: "While deepseek-r1:14b answered a long question. Your limit is 85 °C." }) +
        L.ev({ time: "03:00", icon: "refresh", tone: "ok", title: "Weekly update: 2 models updated", badge: badge("Updates"), body: "llama3.2:3b and nomic-embed-text. Only what changed was downloaded (310 MB)." }) +
        L.day("Thursday, December 3") +
        L.ev({ time: "14:48", icon: "star", tone: "acc", title: "Smart Router now sends coding to qwen2.5-coder:7b", badge: badge("Best model"), body: "From Best model for each task → Use." }) +
        L.ev({ time: "11:02", icon: "installs", tone: "ok", title: "Downloaded qwen2.5-coder:7b (4.7 GB)", badge: badge("Download"), body: "Fits your PC. Ready in the AI Chat model menu." }) +
        L.day("Wednesday, December 2") +
        L.ev({ time: "17:40", icon: "trash", title: "Removed mistral:7b", badge: badge("Disk"), body: "4.4 GB freed. qwen3:8b now handles quick answers." }),
    }),

    10: () => L.workspace({
      top: { hub, title: "Local models", sub: "Tuning", right: btn("Refresh models", { icon: "refresh" }) },
      tree: `<div class="x-tree-h"><span>Local AI</span>${I("plus", 14)}</div>
        ${L.node({ t: "Runtimes", chev: "open", icon: I("server", 14) })}${L.node({ d: 1, icon: PI("ollama", 18), t: "Ollama", right: dot("ok") })}${L.node({ d: 1, icon: PI("lmstudio", 18), t: "LM Studio", sub: true, right: "off" })}
        ${L.node({ t: "Models", chev: "open", icon: I("layers", 14), right: "6" })}${MODELS.map((m) => L.node({ d: 1, t: `<span class="mono">${m.id}</span>`, on: m.loaded, sub: !m.loaded, right: m.loaded ? dot("ok") : "" })).join("")}
        ${L.node({ t: "Performance profiles", chev: "open", icon: I("sliders", 14), right: "2" })}${L.node({ d: 1, t: "Coding", sub: true, right: "Fast · Max" })}${L.node({ d: 1, t: "Quick questions", sub: true, right: "Fast · Light" })}
        ${L.node({ t: "Tools", chev: "open", icon: I("gauge", 14) })}${["Benchmarks", "Best model per task", "Quantization estimate", "Download by name"].map((n) => L.node({ d: 1, t: n, sub: true })).join("")}`,
      main: `<div class="x-etabs"><span class="on">${I("layers", 14)}<span class="mono">qwen3:8b</span></span><span>${I("sliders", 14)}Local AI speed</span><span>${I("gauge", 14)}Benchmarks</span></div>
        <div class="x-mhead">${MT("qwen3:8b", 40)}<div class="x-grow"><h2 class="mono">qwen3:8b</h2><div class="x-small">Ollama · 5.2 GB · 8.2B · Q4_K_M · Context 40,960</div></div>${badge("1 loaded", "ok")}${btn("Unload")}${btn("Save as profile", { pri: true })}</div>
        <div class="x-mbody">
          <div class="x-field"><label>Local AI speed</label><div class="x-grid3">${[["Fast", "Short answers, small memory. Quickest replies.", false], ["Balanced", "Good answers at normal speed.", true], ["Quality", "Longer, more thorough answers. Slower.", false]].map(([n, d, on]) => `<div class="x-opt ${on ? "on" : ""}">${rd(on)}<div><b>${n}</b><small>${d}</small></div></div>`).join("")}</div></div>
          <div class="x-field"><label>Computer use</label><div class="x-grid3">${[["Light", "Uses ~¼ of your CPU; unloads the model after 1 min.", false], ["Normal", "Uses ~½ of your CPU; keeps the model loaded 5 min.", true], ["Max", "Uses all CPU cores; keeps the model loaded 30 min.", false]].map(([n, d, on]) => `<div class="x-opt ${on ? "on" : ""}">${rd(on)}<div><b>${n}</b><small>${d}</small></div></div>`).join("")}</div></div>
          <p class="x-small">Applies to Ollama and LM Studio from your next message.</p>
          <div class="x-grid2">
            ${L.card({ title: "Quantization & memory estimate", body: `<div class="x-grid2" style="gap:12px"><div class="x-field"><label>Parameters (billions)</label>${input("", { icon: false, value: "8.2" })}</div><div class="x-field"><label>Bits per weight</label>${sel("4 bit")}</div></div><p style="margin-top:14px"><b>About 4.6 GiB</b> <span class="x-small">for weights with 20% estimated overhead.</span></p>` })}
            ${L.card({ title: "Performance profiles", sub: "Apply before loading a model", body: `<div class="x-gap8">${[["Coding", "Fast · Max"], ["Quick questions", "Fast · Light"]].map(([n, v]) => `<div class="x-row" style="min-height:34px"><b class="x-grow">${n}</b><span class="x-small">${v}</span>${btn("Apply", { sm: true })}</div>`).join("")}<div class="x-row" style="margin-top:6px">${input("Profile name", { icon: false, cls: "grow sm" })}${btn("Save current", { sm: true })}</div></div>` })}
          </div>
          <div class="x-grid2">
            ${L.card({ title: "Heat warnings", body: `<div class="x-tgl" style="padding-top:0"><div><b>Warn me when it runs hot</b></div>${tog(true)}</div><div class="x-row" style="gap:16px;padding-top:12px;border-top:1px solid var(--line)"><span class="x-small">GPU limit</span>${input("", { icon: false, value: "85", w: 64, cls: "sm" })}<span class="x-small">°C</span><span class="x-small" style="margin-left:12px">CPU limit</span>${input("", { icon: false, value: "95", w: 64, cls: "sm" })}<span class="x-small">°C</span></div>` })}
            ${L.card({ title: "Keep local models up to date", body: `<div class="x-tgl" style="padding-top:0"><div><b>Once a week</b><small>Download newer versions of my Ollama models (only what changed)</small></div>${tog(true)}</div><div class="x-row" style="padding-top:12px;border-top:1px solid var(--line)"><span class="x-small x-grow">Last run Friday 03:00 · 2 updated</span>${btn("Update now", { sm: true })}</div>` })}
          </div>
        </div>`,
      preview: `<div class="x-phead">${I("activity", 15)}Live<span class="sp"></span><span class="x-small" style="font-weight:500">every 3 s</span></div>
        <div class="x-pbody">
          ${meterRow("CPU", 22, "22%")}${meterRow("Memory", 43, "13.6 of 32.0 GB")}${meterRow("GPU memory", 66, "7.9 of 12.0 GB", "acc")}
          <div>${spark([18, 22, 20, 35, 48, 41, 30, 26, 22, 24, 38, 52, 46, 34, 28, 22], 360, 64)}<div class="x-small" style="margin-top:6px">GPU load, last 5 minutes · 61 °C</div></div>
          <div class="x-gap8" style="padding-top:14px;border-top:1px solid var(--line)"><div class="x-row"><b class="x-grow">Try it</b>${badge("Balanced · Normal")}</div><div class="x-card" style="padding:12px 14px;font-size:12.5px;line-height:1.55;color:#d4d4d4">Write a one-line commit message for a fix to the login button.</div><div class="x-card" style="padding:12px 14px;font-size:12.5px;line-height:1.55;background:#151515"><span class="mono">fix(login): keep the sign-in button enabled after a failed attempt</span></div><div class="x-row x-small"><span class="x-grow">0.9 s · 61 tok/s</span>${link("Open in AI Chat")}</div></div>
          <div class="x-gap8" style="padding-top:14px;border-top:1px solid var(--line)"><b>Best model for each task</b>${PICKS.map(([t, m]) => `<div class="x-row x-small" style="min-height:28px"><span class="x-grow">${t}</span><span class="mono" style="color:#cfcfcf">${m}</span></div>`).join("")}</div>
        </div>`,
      status: `<span>${dot("ok")} Ollama running</span><span>localhost:11434</span><span>1 loaded · 6 on disk</span><span class="sp"></span><span>${I("thermo", 12)} CPU 54 °C · GPU 61 °C</span>`,
    }),
  };

  window.PAGES[15] = {
    folder: "15-models",
    layouts,
    manifest: [
      { n: 1, name: "Command header", where: "Local AI speed and Open AI models (primary) sit top right; each downloaded model row has Load or Unload and Run benchmark at its right edge.", best: "Checking memory, the loaded model and every downloaded model in one calm page." },
      { n: 2, name: "List and detail", where: "Runtime picker, search and type chips top left; the selected model's Run benchmark (primary), Chat and Unload sit in its detail header.", best: "Getting to know one model: size, fit, speed history and what it is best at." },
      { n: 3, name: "Bento grid", where: "Local AI speed and Open AI models (primary) top right; tiles hold their own actions (Unload, Cancel, Use).", best: "A live dashboard of the PC, the loaded model, downloads and speeds at a glance." },
      { n: 4, name: "Tabs and toolbar", where: "Hugging Face, Popular for Ollama and On this PC tabs under the title; search and label chips in the toolbar; Download (primary) in the recommended banner; Download to top right.", best: "Browsing and pulling new models that fit this computer." },
      { n: 5, name: "Inspector", where: "Source switch and Download to in the header; search and label chips above the grid; the inspector's foot holds Download recommended (primary) and Open the model card.", best: "Comparing sizes of one model while browsing the catalog." },
      { n: 6, name: "Columns", where: "Runtime, search and live memory in the bar under the header; each card has Load, Unload, Cancel or Pull at its top right; Open AI models (primary) top right.", best: "Seeing what is loaded, on disk, downloading and worth getting next." },
      { n: 7, name: "Table first", where: "Filter chips, search and sort above the table; the bulk bar runs benchmarks, loads, updates or removes the selected models; Run benchmark (primary) top right.", best: "Managing many models and freeing disk space in bulk." },
      { n: 8, name: "Focus", where: "Model picker at the top of the column; the floating bar holds Run again, Use for general chat and Run benchmark on all (primary).", best: "Running and reading a benchmark without distractions." },
      { n: 9, name: "Timeline", where: "Calendar, Show filters and heat warning limits in the left rail; Open AI models (primary) top right.", best: "Tracing downloads, loads, benchmarks, heat warnings and weekly updates over time." },
      { n: 10, name: "Workspace", where: "Runtimes, models, profiles and tools in the tree; Unload and Save as profile (primary) in the model header; a live monitor and a test prompt on the right.", best: "Tuning speed and memory like a pro tool, with live feedback." },
    ],
  };
})();
