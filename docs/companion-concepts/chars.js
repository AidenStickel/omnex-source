// Omnex Companion: 10 original characters, each drawn as SVG in 4 states (idle, listening, thinking, talking).
// window.CHARS[i].svg(state, size) returns one SVG. Pixel characters use a 26 x 24 grid (sprite 16 x 16 at 5,5);
// vector characters use a 200 x 200 box. None of them is a cat: owls, axolotls, frogs, robots, orbs, a flame,
// a ghost blob, a paper plane and a drone.
(() => {
  const STATES = ["idle", "listening", "thinking", "talking"];
  let n = 0;
  const uid = () => "cx" + (++n);

  // ================= pixel helpers =================
  const runs = (rows, pal, ox = 5, oy = 5) => {
    let s = "";
    rows.forEach((r, y) => {
      if (r.length !== 16) console.warn("pixel row length", r.length, r);
      let x = 0;
      while (x < r.length) {
        const c = r[x];
        let k = 1;
        while (x + k < r.length && r[x + k] === c) k++;
        if (c !== "." && pal[c]) s += `<rect x="${x + ox}" y="${y + oy}" width="${k}" height="1" fill="${pal[c]}"/>`;
        x += k;
      }
    });
    return s;
  };
  const P = (list, color, op = 1) => list.map(([x, y, w = 1, h = 1]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}"${op < 1 ? ` opacity="${op}"` : ""}/>`).join("");
  const mirror = (list) => list.map(([x, y, w = 1, h = 1]) => [26 - x - w, y, w, h]);
  const pxListen = (c) => {
    const small = [[22, 10], [23, 11, 1, 2], [22, 13]];
    const big = [[23, 7], [24, 8], [25, 9, 1, 6], [24, 15], [23, 16]];
    return P(small, c) + P(mirror(small), c) + P(big, c, 0.55) + P(mirror(big), c, 0.55);
  };
  const pxThink = (c) => P([[20, 0, 5, 1], [19, 1, 7, 3], [20, 4, 5, 1]], "#f1edff") + P([[20, 2], [22, 2], [24, 2]], c) + P([[21, 6]], "#f1edff") + P([[20, 7]], "#f1edff", 0.6);
  const pxTalk = (c) => {
    const l = [[22, 9], [23, 8], [22, 12, 3, 1], [22, 15], [23, 16]];
    return P(l, c) + P(mirror(l), c, 0.55);
  };
  const pxShadow = () => P([[7, 21, 12, 1]], "#000", 0.4) + P([[9, 22, 8, 1]], "#000", 0.2);
  const pxSvg = (body, size, state, c) => `<svg class="ch-svg" viewBox="0 0 26 24" width="${size}" height="${Math.round(size * 24 / 26)}" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg">${pxShadow()}${body}${state === "listening" ? pxListen(c) : state === "thinking" ? pxThink(c) : state === "talking" ? pxTalk(c) : ""}</svg>`;
  const swap = (rows, patch) => rows.map((r, i) => patch[i] ?? r);

  // ---------- 3 Nyx, pixel owl ----------
  const NYX_PAL = { k: "#2b1a14", b: "#7a4e33", d: "#5c3824", l: "#b07a4f", f: "#efd7a8", c: "#d9b07a", s: "#a87c4c", a: "#f2a93b", p: "#1d1310", w: "#fffaf0", y: "#f6c04a", Y: "#c98a1c" };
  const NYX = [
    "..k..........k..",
    ".klk........klk.",
    ".kbbk......kbbk.",
    ".kbbbkkkkkkbbbk.",
    "kbbffffbbffffbbk",
    "kbffaaffffaaffbk",
    "kbfawpaffawpafbk",
    "kbfappaYYappafbk",
    "kbffaaffyyaaffbk",
    "kbbffffbbffffbbk",
    "kbbbbbbbbbbbbbbk",
    "kdbbccccccccbbdk",
    "kdbcsccsccsccbdk",
    ".kdbccccccccbdk.",
    "..kkbbbbbbbbkk..",
    "....kyyk.kyyk...",
  ];
  const nyxState = {
    idle: NYX,
    listening: swap(NYX, { 0: ".lk..........kl.", 1: ".kak........kak.", 5: "kbfaaaaffaaaafbk", 6: "kbfawpaffawpafbk", 7: "kbfappaYYappafbk", 8: "kbfaaaayyaaaafbk" }),
    thinking: swap(NYX, { 6: "kbfaawpffaawpfbk", 7: "kbfaaaaYYaaaafbk" }),
    talking: swap(NYX, { 8: "kbffaaffkkaaffbk", 9: "kbbffffyyffffbbk" }),
  };

  // ---------- 4 Axo, pixel axolotl ----------
  const AXO_PAL = { k: "#4a1838", p: "#f6a6c6", l: "#ffd6e6", g: "#d9407a", G: "#ff86b0", e: "#2a0f1f", w: "#ffffff", m: "#a62c5a", c: "#ff7fa6", r: "#ff5d8a" };
  const AXO = [
    "................",
    ".g............g.",
    ".gG..kkkkkk..Gg.",
    "..gGkllllllkGg..",
    "...kppppppppk...",
    "gGgkpweppwepkgGg",
    ".ggkpeeppeepkgg.",
    "...kcppppppck...",
    ".ggkppmppmppkgg.",
    "gG.kpppmmpppk.Gg",
    "....kppppppk....",
    "...kpllllllpk...",
    "..kppllllllppk..",
    "..kppllllllppk..",
    "...kppppppppk...",
    "....kkk..kkk....",
  ];
  const axoState = {
    idle: AXO,
    listening: swap(AXO, { 5: "GGGkpweppwepkGGG", 6: ".GGkpeeppeepkGG.", 1: ".G............G.", 2: ".GG..kkkkkk..GG.", 3: "..GGkllllllkGG..", 8: ".GGkppmppmppkGG.", 9: "GG.kpppmmpppk.GG" }),
    thinking: swap(AXO, { 5: "gGgkpeeppeepkgGg", 6: ".ggkppppppppkgg.", 8: ".ggkppppppppkgg.", 9: "gG.kppppmmmpk.Gg" }),
    talking: swap(AXO, { 8: ".ggkppmmmmppkgg.", 9: "gG.kppmrrmppk.Gg" }),
  };

  // ---------- 5 Moss, pixel frog ----------
  const MOSS_PAL = { k: "#10301c", g: "#5fbf5a", d: "#3f9a45", l: "#a6e58a", y: "#eaf6c6", w: "#ffffff", e: "#16201a", m: "#1f4d26", c: "#ff9aa8", r: "#c2405a" };
  const MOSS = [
    "................",
    "..kkkk....kkkk..",
    ".kgllgk..kgllgk.",
    ".kwwwwkkkkwwwwk.",
    "kgweewggggweewgk",
    "kgwwwwggggwwwwgk",
    "kgggdggggggdgggk",
    "kgcmggggggggmcgk",
    "kggmmmmmmmmmmggk",
    ".kggggggggggggk.",
    ".kgdyyyyyyyydgk.",
    "kgdgyyyyyyyygdgk",
    "kgdkyyyyyyyykdgk",
    "kgggkyyyyyykgggk",
    "kllgkkkkkkkkgllk",
    ".kkk........kkk.",
  ];
  const mossState = {
    idle: MOSS,
    listening: swap(MOSS, { 3: ".kweewkkkkweewk.", 4: "kgweewggggweewgk", 5: "kgwwwwggggwwwwgk" }),
    thinking: swap(MOSS, { 3: ".kwweekkkkwweek.", 4: "kgwwwwggggwwwwgk", 7: "kgcgggggggggmcgk", 8: "kggggmmmmmmmmggk" }),
    talking: swap(MOSS, { 7: "kgcmmmmmmmmmmcgk", 8: "kggmrrrrrrrrmggk", 9: ".kggmmmmmmmmggk." }),
  };

  // ---------- 6 Byte, pixel robot ----------
  const BYTE_PAL = { k: "#14202b", s: "#9fb3c2", d: "#6b8193", l: "#dbe6ee", v: "#0c1a23", c: "#4de0c8", b: "#ffb347", B: "#ffe2a8", a: "#6b8193", o: "#ff6b6b" };
  const BYTE = [
    ".......bb.......",
    ".......aa.......",
    "..kkkkkkkkkkkk..",
    ".kllllllllllllk.",
    ".klsvvvvvvvvsdk.",
    "dklsvccvvccvsdkd",
    "dklsvccvvccvsdkd",
    ".klsvvvvvvvvsdk.",
    ".klsvcvvvvcvsdk.",
    ".klsvvccccvvsdk.",
    ".klssssssssssdk.",
    "..kddddddddddk..",
    ".....kddddk.....",
    "...kssllllssk...",
    "..kdsslcclssdk..",
    "..kkkkkkkkkkkk..",
  ];
  const byteState = {
    idle: BYTE,
    listening: swap(BYTE, { 0: "......BbbB......", 5: "dklsvccvvccvsdkd", 8: ".klsvvcvvcvvsdk.", 9: ".klsvcvccvcvsdk." }),
    thinking: swap(BYTE, { 5: "dklsvvccvvccsdkd", 6: "dklsvvvvvvvvsdkd", 8: ".klsvvvvvvvvsdk.", 9: ".klsvvvcccvvsdk." }),
    talking: swap(BYTE, { 8: ".klsvccccccvsdk.", 9: ".klsvcvvvvcvsdk." }),
  };

  // ================= vector helpers =================
  const arcsL = (x, y, c) => `<g fill="none" stroke="${c}" stroke-linecap="round" stroke-width="4"><path d="M${x} ${y - 13} Q${x - 9} ${y} ${x} ${y + 13}"/><path d="M${x - 11} ${y - 24} Q${x - 27} ${y} ${x - 11} ${y + 24}" opacity=".5"/></g>`;
  const arcsR = (x, y, c) => `<g fill="none" stroke="${c}" stroke-linecap="round" stroke-width="4"><path d="M${x} ${y - 13} Q${x + 9} ${y} ${x} ${y + 13}"/><path d="M${x + 11} ${y - 24} Q${x + 27} ${y} ${x + 11} ${y + 24}" opacity=".5"/></g>`;
  const vListen = (a, c) => arcsL(a.lx, a.y, c) + arcsR(a.rx, a.y, c);
  const vThink = (c) => `<g><circle cx="146" cy="50" r="3.5" fill="#f1edff" opacity=".7"/><circle cx="155" cy="38" r="5.5" fill="#f1edff" opacity=".9"/><rect x="152" y="6" width="44" height="24" rx="12" fill="#f1edff"/><circle cx="163" cy="18" r="3" fill="${c}"/><circle cx="174" cy="18" r="3" fill="${c}"/><circle cx="185" cy="18" r="3" fill="${c}"/></g>`;
  const vTalk = (a, c) => `<g fill="none" stroke="${c}" stroke-linecap="round" stroke-width="4"><path d="M${a.tx} ${a.ty - 9} Q${a.tx + 6} ${a.ty} ${a.tx} ${a.ty + 9}"/><path d="M${a.tx + 10} ${a.ty - 17} Q${a.tx + 21} ${a.ty} ${a.tx + 10} ${a.ty + 17}" opacity=".6"/><path d="M${a.tx + 20} ${a.ty - 25} Q${a.tx + 36} ${a.ty} ${a.tx + 20} ${a.ty + 25}" opacity=".3"/></g>`;
  const over = (state, a, c) => state === "listening" ? vListen(a, c) : state === "thinking" ? vThink(c) : state === "talking" ? vTalk(a, c) : "";
  const vSvg = (inner, size) => `<svg class="ch-svg" viewBox="0 0 200 200" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
  const wave = (cx, cy, hs, w = 4, gap = 3, fill = "#fff") => { const tot = hs.length * w + (hs.length - 1) * gap; return hs.map((h, i) => `<rect x="${cx - tot / 2 + i * (w + gap)}" y="${cy - h / 2}" width="${w}" height="${h}" rx="${w / 2}" fill="${fill}"/>`).join(""); };

  // ---------- 1 Nova, glowing orb ----------
  const nova = (state, size) => {
    const id = uid(), acc = "#a78bfa";
    const glow = { idle: 0.55, listening: 0.85, thinking: 0.6, talking: 0.95 }[state];
    let eyes = "", mouth = "";
    if (state === "idle") { eyes = `<rect x="82" y="86" width="10" height="18" rx="5"/><rect x="108" y="86" width="10" height="18" rx="5"/>`; mouth = `<path d="M92 110 Q100 116 108 110" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`; }
    if (state === "listening") { eyes = `<rect x="80" y="83" width="12" height="22" rx="6"/><rect x="108" y="83" width="12" height="22" rx="6"/>`; mouth = `<circle cx="100" cy="112" r="3.5" fill="#fff"/>`; }
    if (state === "thinking") { eyes = `<rect x="86" y="82" width="10" height="12" rx="5"/><rect x="111" y="80" width="10" height="12" rx="5"/>`; mouth = `<path d="M94 110 L107 108" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`; }
    if (state === "talking") { eyes = `<path d="M81 98 Q87 88 93 98 M107 98 Q113 88 119 98" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`; mouth = wave(100, 110, [4, 8, 12, 7, 4], 4, 3); }
    const ringDots = state === "thinking" ? [0.6, 1.3, 2.0].map((t, i) => `<circle cx="${(74 * Math.cos(t)).toFixed(1)}" cy="${(19 * Math.sin(t)).toFixed(1)}" r="${5 - i}" fill="#efe9ff"/>`).join("") : "";
    const pulse = state === "listening" ? `<circle cx="100" cy="100" r="60" fill="none" stroke="${acc}" stroke-width="2" opacity=".55"/><circle cx="100" cy="100" r="70" fill="none" stroke="${acc}" stroke-width="1.5" opacity=".28"/>` : "";
    return vSvg(`<defs>
      <radialGradient id="${id}g" cx=".38" cy=".33" r=".78"><stop offset="0" stop-color="#f3eeff"/><stop offset=".3" stop-color="#bfa8ff"/><stop offset=".68" stop-color="#7c4ef0"/><stop offset="1" stop-color="#341d7a"/></radialGradient>
      <radialGradient id="${id}h"><stop offset="0" stop-color="#8b5cf6" stop-opacity=".9"/><stop offset=".55" stop-color="#8b5cf6" stop-opacity=".25"/><stop offset="1" stop-color="#8b5cf6" stop-opacity="0"/></radialGradient>
      <filter id="${id}b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
      <ellipse cx="100" cy="182" rx="30" ry="5" fill="#000" opacity=".35"/>
      <circle cx="100" cy="100" r="88" fill="url(#${id}h)" opacity="${glow}"/>${pulse}
      <g transform="translate(100 108) rotate(-14)"><path d="M-74 0 A74 19 0 0 1 74 0" fill="none" stroke="#c4b5fd" stroke-width="3" opacity=".4"/></g>
      <circle cx="100" cy="100" r="48" fill="url(#${id}g)"/>
      <circle cx="100" cy="100" r="47.2" fill="none" stroke="#e4dcff" stroke-width="1.4" opacity=".55"/>
      <ellipse cx="80" cy="76" rx="14" ry="8" fill="#fff" opacity=".45" transform="rotate(-32 80 76)"/>
      <g fill="#fff" filter="url(#${id}b)">${eyes}</g>${mouth}
      <g transform="translate(100 108) rotate(-14)"><path d="M-74 0 A74 19 0 0 0 74 0" fill="none" stroke="#ddd3ff" stroke-width="3.5"/>${ringDots}</g>
      <path d="M158 54 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2z" fill="#e9e1ff" opacity="${state === "thinking" ? 0 : 0.85}"/>
      <path d="M44 140 l1.4 4 4 1.4 -4 1.4 -1.4 4 -1.4 -4 -4 -1.4 4 -1.4z" fill="#e9e1ff" opacity=".7"/>
      ${over(state, { lx: 30, rx: 170, y: 100, tx: 158, ty: 112 }, acc)}`, size);
  };

  // ---------- 2 Wisp, energy flame ----------
  const wisp = (state, size) => {
    const id = uid(), acc = "#67e8f9";
    const outer = state === "listening"
      ? "M100 24 C108 46 122 54 128 70 C135 60 136 50 134 40 C152 62 158 90 154 116 C150 146 129 167 100 167 C71 167 50 146 46 116 C43 92 52 74 64 60 C64 72 68 81 75 86 C75 62 88 44 100 24 Z"
      : "M100 32 C108 52 122 58 128 74 C134 64 134 56 132 48 C150 66 156 92 152 116 C148 146 128 166 100 166 C72 166 52 146 48 116 C45 94 54 78 66 66 C66 76 70 84 76 88 C76 66 88 50 100 32 Z";
    let eyes = "", mouth = "";
    const eye = (x, y, rx, ry, hx = -2, hy = -3) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#06303b"/><circle cx="${x + hx}" cy="${y + hy}" r="2" fill="#fff"/>`;
    if (state === "idle") { eyes = eye(89, 118, 5.5, 8) + eye(111, 118, 5.5, 8); mouth = `<path d="M95 132 Q100 136 105 132" fill="none" stroke="#06303b" stroke-width="2.6" stroke-linecap="round"/>`; }
    if (state === "listening") { eyes = eye(88, 117, 7, 9) + eye(112, 117, 7, 9); mouth = `<ellipse cx="100" cy="133" rx="3" ry="3.2" fill="#06303b"/>`; }
    if (state === "thinking") { eyes = eye(92, 113, 5.5, 6, -1, -2.5) + eye(114, 111, 5.5, 6, -1, -2.5); mouth = `<path d="M95 132 L106 130" fill="none" stroke="#06303b" stroke-width="2.6" stroke-linecap="round"/>`; }
    if (state === "talking") { eyes = `<path d="M83 121 Q89 112 95 121 M105 121 Q111 112 117 121" fill="none" stroke="#06303b" stroke-width="3.4" stroke-linecap="round"/>`; mouth = `<ellipse cx="100" cy="134" rx="7" ry="6" fill="#06303b"/><ellipse cx="100" cy="137" rx="4" ry="2.2" fill="#ff8fa8"/>`; }
    const embers = state === "thinking"
      ? `<circle cx="70" cy="40" r="3" fill="${acc}"/><circle cx="58" cy="58" r="2" fill="${acc}" opacity=".7"/><circle cx="132" cy="30" r="2.4" fill="${acc}" opacity=".8"/><circle cx="80" cy="22" r="1.8" fill="#cffafe"/>`
      : `<circle cx="64" cy="48" r="2.6" fill="${acc}" opacity=".8"/><circle cx="142" cy="40" r="2" fill="${acc}" opacity=".6"/>`;
    return vSvg(`<defs>
      <linearGradient id="${id}o" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a5f3fc"/><stop offset=".45" stop-color="#22d3ee"/><stop offset="1" stop-color="#0e7490"/></linearGradient>
      <linearGradient id="${id}i" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ecfeff"/><stop offset="1" stop-color="#7ae6f5"/></linearGradient>
      <radialGradient id="${id}h"><stop offset="0" stop-color="#22d3ee" stop-opacity=".7"/><stop offset="1" stop-color="#22d3ee" stop-opacity="0"/></radialGradient></defs>
      <ellipse cx="100" cy="184" rx="28" ry="5" fill="#000" opacity=".35"/>
      <ellipse cx="100" cy="112" rx="80" ry="80" fill="url(#${id}h)" opacity="${state === "talking" || state === "listening" ? 0.85 : 0.55}"/>
      <path d="${outer}" fill="url(#${id}o)" stroke="#0b6b80" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M100 72 C110 88 128 100 128 121 C128 141 116 153 100 153 C84 153 72 141 72 121 C72 105 86 93 100 72 Z" fill="url(#${id}i)"/>
      <path d="M68 92 C62 104 62 118 66 128" fill="none" stroke="#ecfeff" stroke-width="3" stroke-linecap="round" opacity=".6"/>
      ${eyes}${mouth}${embers}
      <ellipse cx="80" cy="128" rx="5" ry="3" fill="#7dd3fc" opacity=".55"/><ellipse cx="120" cy="128" rx="5" ry="3" fill="#7dd3fc" opacity=".55"/>
      ${over(state, { lx: 34, rx: 166, y: 112, tx: 160, ty: 120 }, acc)}`, size);
  };

  // ---------- 7 Sona, vector robot ----------
  const sona = (state, size) => {
    const id = uid(), acc = "#a78bfa", eyeC = "#d6c8ff";
    let face = "";
    if (state === "idle") face = `<rect x="80" y="70" width="11" height="17" rx="5.5"/><rect x="109" y="70" width="11" height="17" rx="5.5"/>`;
    if (state === "listening") face = `<rect x="78" y="67" width="13" height="22" rx="6.5"/><rect x="109" y="67" width="13" height="22" rx="6.5"/>`;
    if (state === "thinking") face = `<circle cx="86" cy="81" r="5" opacity=".45"/><circle cx="100" cy="81" r="5" opacity=".75"/><circle cx="114" cy="81" r="5"/>`;
    if (state === "talking") face = `<path d="M79 78 Q85.5 69 92 78 M108 78 Q114.5 69 121 78" fill="none" stroke="${eyeC}" stroke-width="3.6" stroke-linecap="round"/>${wave(100, 92, [3, 7, 11, 7, 3], 3.4, 2.6, eyeC)}`;
    const bulb = state === "listening" || state === "talking" ? `<circle cx="100" cy="22" r="11" fill="${acc}" opacity=".3"/><circle cx="100" cy="22" r="6" fill="#e2d8ff"/>` : `<circle cx="100" cy="22" r="6" fill="${acc}"/>`;
    return vSvg(`<defs>
      <linearGradient id="${id}w" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#dfe5ee"/><stop offset="1" stop-color="#aab5c4"/></linearGradient>
      <linearGradient id="${id}v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b2135"/><stop offset="1" stop-color="#0b0e18"/></linearGradient>
      <filter id="${id}b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.8" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
      <ellipse cx="100" cy="182" rx="34" ry="5.5" fill="#000" opacity=".35"/>
      <circle cx="58" cy="140" r="9" fill="url(#${id}w)" stroke="#8a95a8" stroke-width="1.4"/><circle cx="142" cy="140" r="9" fill="url(#${id}w)" stroke="#8a95a8" stroke-width="1.4"/>
      <rect x="72" y="122" width="56" height="40" rx="20" fill="url(#${id}w)" stroke="#8a95a8" stroke-width="1.4"/>
      <circle cx="100" cy="142" r="5" fill="${acc}"/><circle cx="100" cy="142" r="9" fill="${acc}" opacity=".25"/>
      <rect x="92" y="112" width="16" height="12" rx="3" fill="#8f9aab"/>
      <line x1="100" y1="44" x2="100" y2="27" stroke="#8a95a8" stroke-width="3" stroke-linecap="round"/>${bulb}
      <rect x="42" y="68" width="12" height="26" rx="6" fill="#7c4ef0"/><rect x="146" y="68" width="12" height="26" rx="6" fill="#7c4ef0"/>
      <rect x="50" y="42" width="100" height="76" rx="34" fill="url(#${id}w)" stroke="#8a95a8" stroke-width="1.5"/>
      <path d="M66 56 Q76 46 96 46" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".9"/>
      <rect x="61" y="56" width="78" height="48" rx="22" fill="url(#${id}v)"/>
      <path d="M70 64 Q78 59 92 59" fill="none" stroke="#3a4466" stroke-width="2.5" stroke-linecap="round"/>
      <g fill="${eyeC}" filter="url(#${id}b)">${face}</g>
      ${over(state, { lx: 34, rx: 166, y: 81, tx: 162, ty: 84 }, acc)}`, size);
  };

  // ---------- 8 Mochi, ghost blob ----------
  const mochi = (state, size) => {
    const id = uid(), acc = "#c4b5fd", ink = "#2a2150";
    let eyes = "", mouth = "", arms = `<ellipse cx="50" cy="120" rx="8" ry="11" transform="rotate(25 50 120)" fill="url(#${id}m)" stroke="#b7a9f0" stroke-width="1.4"/><ellipse cx="150" cy="120" rx="8" ry="11" transform="rotate(-25 150 120)" fill="url(#${id}m)" stroke="#b7a9f0" stroke-width="1.4"/>`;
    const eye = (x, y, rx, ry, hx = 2, hy = -3) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${ink}"/><circle cx="${x + hx}" cy="${y + hy}" r="2.2" fill="#fff"/>`;
    if (state === "idle") { eyes = eye(86, 98, 6, 8) + eye(114, 98, 6, 8); mouth = `<path d="M95 113 Q100 118 105 113" fill="none" stroke="${ink}" stroke-width="2.6" stroke-linecap="round"/>`; }
    if (state === "listening") { eyes = eye(85, 97, 7.5, 9) + eye(115, 97, 7.5, 9); mouth = `<ellipse cx="100" cy="115" rx="3" ry="3.4" fill="${ink}"/>`; arms = `<ellipse cx="50" cy="120" rx="8" ry="11" transform="rotate(25 50 120)" fill="url(#${id}m)" stroke="#b7a9f0" stroke-width="1.4"/><ellipse cx="152" cy="92" rx="8" ry="11" transform="rotate(-50 152 92)" fill="url(#${id}m)" stroke="#b7a9f0" stroke-width="1.4"/>`; }
    if (state === "thinking") { eyes = eye(89, 94, 6, 7, 1, -3.5) + eye(117, 92, 6, 7, 1, -3.5); mouth = `<path d="M94 114 Q97 111 100 114 Q103 117 106 114" fill="none" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"/>`; }
    if (state === "talking") { eyes = `<path d="M79 101 Q86 92 93 101 M107 101 Q114 92 121 101" fill="none" stroke="${ink}" stroke-width="3.6" stroke-linecap="round"/>`; mouth = `<ellipse cx="100" cy="116" rx="7" ry="6" fill="${ink}"/><ellipse cx="100" cy="119" rx="4" ry="2.2" fill="#ff9ab8"/>`; }
    return vSvg(`<defs>
      <linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#efeaff"/><stop offset="1" stop-color="#c9bdfb"/></linearGradient>
      <radialGradient id="${id}h"><stop offset="0" stop-color="#a78bfa" stop-opacity=".55"/><stop offset="1" stop-color="#a78bfa" stop-opacity="0"/></radialGradient></defs>
      <ellipse cx="100" cy="184" rx="30" ry="5" fill="#000" opacity=".3"/>
      <circle cx="100" cy="105" r="82" fill="url(#${id}h)" opacity="${state === "idle" ? 0.4 : 0.7}"/>
      ${arms}
      <path d="M52 112 C52 72 74 44 100 44 C126 44 148 72 148 112 L148 150 Q140 164 130 152 Q120 140 110 154 Q100 166 90 154 Q80 140 70 152 Q60 164 52 150 Z" fill="url(#${id}m)" stroke="#b7a9f0" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M140 84 C146 104 146 128 140 146" fill="none" stroke="#b9acf5" stroke-width="5" stroke-linecap="round" opacity=".45"/>
      <ellipse cx="78" cy="66" rx="10" ry="6" fill="#fff" transform="rotate(-30 78 66)"/>
      ${eyes}${mouth}
      <ellipse cx="74" cy="112" rx="7" ry="4" fill="#ffb3c9" opacity=".8"/><ellipse cx="126" cy="112" rx="7" ry="4" fill="#ffb3c9" opacity=".8"/>
      ${over(state, { lx: 30, rx: 170, y: 104, tx: 160, ty: 116 }, acc)}`, size);
  };

  // ---------- 9 Glide, paper-plane spirit ----------
  const glide = (state, size) => {
    const id = uid(), acc = "#a78bfa", ink = "#2b2550", st = `stroke="#4b4470" stroke-width="1.8" stroke-linejoin="round"`;
    const trail = state === "thinking"
      ? `<path d="M10 168 C30 128 76 176 60 136 C50 112 72 114 80 120" fill="none" stroke="url(#${id}t)" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 9"/>`
      : `<path d="M8 158 C30 150 46 128 76 122" fill="none" stroke="url(#${id}t)" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 9"/>`;
    let eyes = "", mouth = "";
    const eye = (x, y, rx, ry, hx = 1.5, hy = -2.5) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${ink}"/><circle cx="${x + hx}" cy="${y + hy}" r="1.7" fill="#fff"/>`;
    if (state === "idle") { eyes = eye(97, 95, 4.2, 5.6) + eye(117, 88, 4.2, 5.6); mouth = `<path d="M104 102 Q109 105 113 100" fill="none" stroke="${ink}" stroke-width="2.3" stroke-linecap="round"/>`; }
    if (state === "listening") { eyes = eye(97, 94, 5.2, 6.6) + eye(117, 87, 5.2, 6.6); mouth = `<circle cx="109" cy="102" r="2.6" fill="${ink}"/>`; }
    if (state === "thinking") { eyes = eye(99, 92, 4.2, 4.8, 1, -2.2) + eye(119, 85, 4.2, 4.8, 1, -2.2); mouth = `<path d="M104 102 L113 99" fill="none" stroke="${ink}" stroke-width="2.3" stroke-linecap="round"/>`; }
    if (state === "talking") { eyes = `<path d="M92 97 Q97 89 102 95 M112 90 Q117 82 122 88" fill="none" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`; mouth = `<ellipse cx="109" cy="103" rx="5" ry="4.4" fill="${ink}" transform="rotate(-18 109 103)"/>`; }
    const tilt = state === "listening" ? "rotate(-5 104 104)" : state === "talking" ? "rotate(3 104 104)" : "";
    return vSvg(`<defs>
      <linearGradient id="${id}t" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="${acc}" stop-opacity="0"/><stop offset="1" stop-color="${acc}"/></linearGradient>
      <linearGradient id="${id}p" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#ece8f7"/></linearGradient>
      <radialGradient id="${id}h"><stop offset="0" stop-color="#8b5cf6" stop-opacity=".45"/><stop offset="1" stop-color="#8b5cf6" stop-opacity="0"/></radialGradient></defs>
      <ellipse cx="108" cy="186" rx="34" ry="5" fill="#000" opacity=".3"/>
      <circle cx="108" cy="104" r="80" fill="url(#${id}h)" opacity="${state === "idle" ? 0.45 : 0.75}"/>
      ${trail}
      <path d="M26 136 l1.4 4 4 1.4 -4 1.4 -1.4 4 -1.4 -4 -4 -1.4 4 -1.4z" fill="#e9e1ff" opacity=".8"/>
      <g transform="${tilt}">
        <polygon points="40,104 96,116 82,130" fill="#e2ddf2" ${st}/>
        <polygon points="96,116 172,60 108,148" fill="#cfc8e8" ${st}/>
        <polygon points="40,104 172,60 96,116" fill="url(#${id}p)" ${st}/>
        <path d="M58 104 L150 72" stroke="#fff" stroke-width="2" opacity=".8"/>
        ${eyes}${mouth}
        <ellipse cx="90" cy="104" rx="4.5" ry="2.6" fill="#ffb3c9" opacity=".85" transform="rotate(-18 90 104)"/><ellipse cx="126" cy="93" rx="4.5" ry="2.6" fill="#ffb3c9" opacity=".85" transform="rotate(-18 126 93)"/>
      </g>
      ${over(state, { lx: 34, rx: 178, y: 104, tx: 170, ty: 118 }, acc)}`, size);
  };

  // ---------- 10 Zip, tiny drone ----------
  const zip = (state, size) => {
    const id = uid(), acc = "#ffb547";
    const ir = state === "listening" ? 14 : state === "thinking" ? 10 : 12;
    const ix = state === "thinking" ? 105 : 100, iy = state === "thinking" ? 103 : 108;
    const leds = state === "talking" ? wave(100, 140, [5, 11, 16, 10, 5], 4, 3, acc) : [0, 1, 2, 3, 4].map((i) => `<rect x="${84 + i * 7}" y="138" width="4" height="4" rx="1" fill="${acc}" opacity="${state === "listening" ? 1 : [0.35, 0.6, 1, 0.6, 0.35][i]}"/>`).join("");
    const orbit = state === "thinking" ? [0, 1, 2].map((i) => { const a = -1.9 + i * 0.7; return `<circle cx="${(100 + 29 * Math.cos(a)).toFixed(1)}" cy="${(108 + 29 * Math.sin(a)).toFixed(1)}" r="${3.6 - i * 0.6}" fill="${acc}"/>`; }).join("") : "";
    const rotor = (x) => `<ellipse cx="${x}" cy="66" rx="30" ry="5.5" fill="#aab4c4" opacity=".28"/><ellipse cx="${x}" cy="66" rx="30" ry="5.5" fill="none" stroke="#c9d1dd" stroke-width="1.2" opacity=".55"/><path d="M${x - 22} 66 L${x + 22} 66" stroke="#dbe2ec" stroke-width="2.4" stroke-linecap="round" opacity=".7"/><circle cx="${x}" cy="70" r="6" fill="#4a5262" stroke="#6b7586" stroke-width="1.4"/>`;
    return vSvg(`<defs>
      <radialGradient id="${id}b" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#5b6475"/><stop offset=".6" stop-color="#2b313c"/><stop offset="1" stop-color="#15181e"/></radialGradient>
      <radialGradient id="${id}i" cx=".42" cy=".38" r=".7"><stop offset="0" stop-color="#ffe7b8"/><stop offset=".45" stop-color="#ffa53a"/><stop offset="1" stop-color="#a24f00"/></radialGradient>
      <radialGradient id="${id}h"><stop offset="0" stop-color="#ffb547" stop-opacity=".45"/><stop offset="1" stop-color="#ffb547" stop-opacity="0"/></radialGradient></defs>
      <ellipse cx="100" cy="186" rx="26" ry="4.5" fill="#000" opacity=".35"/>
      <circle cx="100" cy="110" r="64" fill="url(#${id}h)" opacity="${state === "idle" ? 0.35 : 0.7}"/>
      <path d="M78 98 L52 74 M122 98 L148 74" stroke="#3b4250" stroke-width="8" stroke-linecap="round"/>
      <path d="M78 98 L52 74 M122 98 L148 74" stroke="#5b6475" stroke-width="2.5" stroke-linecap="round" opacity=".7"/>
      ${rotor(50)}${rotor(150)}
      <circle cx="22" cy="66" r="2.6" fill="#ff6b6b"/><circle cx="178" cy="66" r="2.6" fill="#5ee08f"/>
      <circle cx="100" cy="112" r="38" fill="url(#${id}b)" stroke="#5b6475" stroke-width="2"/>
      <path d="M74 96 Q86 80 106 78" fill="none" stroke="#8a95a8" stroke-width="3" stroke-linecap="round" opacity=".7"/>
      <circle cx="100" cy="108" r="21" fill="#0c0e12" stroke="#6b7586" stroke-width="3"/>
      <circle cx="${ix}" cy="${iy}" r="${ir}" fill="url(#${id}i)"/><circle cx="${ix}" cy="${iy}" r="${ir * 0.42}" fill="#1f0f00"/><circle cx="${ix - ir * 0.38}" cy="${iy - ir * 0.4}" r="${ir * 0.24}" fill="#fff" opacity=".9"/>
      ${orbit}${leds}
      ${over(state, { lx: 46, rx: 154, y: 116, tx: 148, ty: 124 }, acc)}`, size);
  };

  const pix = (pal, st, acc) => (state, size) => pxSvg(runs(st[state], pal), size, state, acc);

  window.CHARS = [
    { id: "nova", name: "Nova", kind: "Glowing orb", group: "Orb / energy", acc: "#a78bfa", svg: nova, pal: ["#f3eeff", "#bfa8ff", "#7c4ef0", "#341d7a"],
      desc: "A violet energy orb with an orbiting ring, in Omnex's own color. It glows brighter when it talks.",
      notes: ["Soft glow, slow ring", "Pulse rings, eyes wide", "Eyes up, dots ride the ring", "Happy eyes, sound-wave mouth"] },
    { id: "wisp", name: "Wisp", kind: "Energy flame", group: "Orb / energy", acc: "#67e8f9", svg: wisp, pal: ["#ecfeff", "#a5f3fc", "#22d3ee", "#0e7490"],
      desc: "A cyan flame spirit. Embers drift up while it thinks, and the flame stretches when it hears you.",
      notes: ["Calm flame, two embers", "Flame stretches up", "Eyes up, embers rise", "Open mouth, sound arcs"] },
    { id: "nyx", name: "Nyx", kind: "Pixel owl", group: "Pixel creature", acc: "#f2a93b", svg: pix(NYX_PAL, nyxState, "#f6c04a"), pal: ["#efd7a8", "#b07a4f", "#7a4e33", "#f2a93b"],
      desc: "A night owl in 16 x 16 pixel art. Big amber eyes; the ear tufts light up when it hears you.",
      notes: ["Big amber eyes", "Tufts lit, eyes round", "Looks up and to the side", "Beak opens, sound lines"] },
    { id: "axo", name: "Axo", kind: "Pixel axolotl", group: "Pixel creature", acc: "#ff7aa8", svg: pix(AXO_PAL, axoState, "#ff86b0"), pal: ["#ffd6e6", "#f6a6c6", "#d9407a", "#4a1838"],
      desc: "A pink pixel axolotl with a wide smile. Its gills light up while it listens.",
      notes: ["Wide smile", "Gills light up", "Eyes up, side smirk", "Mouth open"] },
    { id: "moss", name: "Moss", kind: "Pixel frog", group: "Pixel creature", acc: "#9be07f", svg: pix(MOSS_PAL, mossState, "#a6e58a"), pal: ["#eaf6c6", "#a6e58a", "#5fbf5a", "#10301c"],
      desc: "A green pixel frog with a big grin. Calm and easygoing; good for the Calm assistant personality.",
      notes: ["Big grin", "Pupils wide", "Eyes to the corner", "Wide open mouth"] },
    { id: "byte", name: "Byte", kind: "Pixel robot", group: "Robot", acc: "#4de0c8", svg: pix(BYTE_PAL, byteState, "#4de0c8"), pal: ["#dbe6ee", "#9fb3c2", "#4de0c8", "#ffb347"],
      desc: "A retro pixel robot with a screen face and an amber antenna light.",
      notes: ["Screen smile", "Antenna lit, wave mouth", "Eyes up, flat mouth", "Screen mouth opens"] },
    { id: "sona", name: "Sona", kind: "Visor robot", group: "Robot", acc: "#a78bfa", svg: sona, pal: ["#ffffff", "#dfe5ee", "#7c4ef0", "#0b0e18"],
      desc: "A smooth white robot with a dark visor. Its face turns into a sound wave when it speaks.",
      notes: ["Visor eyes", "Antenna glows, eyes tall", "Loading dots on the visor", "Happy eyes + sound wave"] },
    { id: "mochi", name: "Mochi", kind: "Ghost blob", group: "Extra", acc: "#c4b5fd", svg: mochi, pal: ["#ffffff", "#efeaff", "#c9bdfb", "#2a2150"],
      desc: "A soft floating blob with wobbly edges and a shy blush. It cups a hand to listen.",
      notes: ["Floats, shy blush", "Hand to its ear", "Eyes up, wavy mouth", "Happy eyes, mouth open"] },
    { id: "glide", name: "Glide", kind: "Paper-plane spirit", group: "Extra", acc: "#a78bfa", svg: glide, pal: ["#ffffff", "#e2ddf2", "#cfc8e8", "#4b4470"],
      desc: "A folded paper plane with a light trail. It tips its nose up to listen and loops while it thinks.",
      notes: ["Glides, light trail", "Nose tips up", "Trail loops", "Mouth open, tips forward"] },
    { id: "zip", name: "Zip", kind: "Tiny drone", group: "Extra", acc: "#ffb547", svg: zip, pal: ["#ffe7b8", "#ffa53a", "#2b313c", "#15181e"],
      desc: "A tiny hover drone with one big camera eye. A natural fit for screen vision (\"what's this?\").",
      notes: ["Eye calm, lights dim", "Eye opens, lights on", "Dots circle the eye", "Lights become a sound wave"] },
  ];
  window.CHARS.STATES = STATES;
  window.CHAR = (idOrIdx) => (typeof idOrIdx === "number" ? window.CHARS[idOrIdx] : window.CHARS.find((c) => c.id === idOrIdx));
})();
