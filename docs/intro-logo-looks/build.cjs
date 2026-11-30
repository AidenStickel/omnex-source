// New Omnex logo and intro concepts for the Aurora Glass theme. Mockups only.
// Run: node docs/intro-logo-looks/build.cjs
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const dir = __dirname, work = path.join(require("os").tmpdir(), "omnex-intro-logo");
const edge = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find(fs.existsSync);
let uid = 0;
const pts = (cx, cy, R, rot = -90) => [0, 1, 2, 3, 4, 5].map((k) => { const a = (Math.PI / 180) * (60 * k + rot); return [+(cx + R * Math.cos(a)).toFixed(2), +(cy + R * Math.sin(a)).toFixed(2)]; });
const poly = (p) => "M" + p.map((x) => x.join(",")).join(" L") + "Z";

// 1. Faceted gem (from the start screen).
function gem(size, o = {}) {
  const u = ++uid, O = pts(50, 50, 44), I = pts(50, 50, 20);
  const g = [["#fff1c2", "#fbbf9a"], ["#fda4af", "#f472b6"], ["#e879f9", "#9333ea"], ["#7c3aed", "#4c1d95"], ["#a855f7", "#6d28d9"], ["#fde68a", "#f9a8d4"]];
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" style="filter:drop-shadow(0 0 ${size / 5}px rgba(244,114,182,${o.glow ?? 0.5})) drop-shadow(0 ${size / 10}px ${size / 5}px rgba(124,58,237,.45));opacity:${o.op ?? 1}"><defs>${g.map(([a, b], k) => `<linearGradient id="f${u}${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`).join("")}<radialGradient id="c${u}" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="#fbcfe8"/><stop offset="1" stop-color="#8b5cf6"/></radialGradient></defs>
${[0, 1, 2, 3, 4, 5].map((k) => `<path d="M${O[k]} L${O[(k + 1) % 6]} L${I[(k + 1) % 6]} L${I[k]}Z" fill="url(#f${u}${k})"/>`).join("")}<path d="${poly(I)}" fill="url(#c${u})"/><path d="${poly(O)}" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.2"/><ellipse cx="38" cy="27" rx="11" ry="5" fill="#fff" opacity=".55" transform="rotate(-28 38 27)"/></svg>`;
}
// 2. Glass ring: thick frosted hexagon ring with aurora light inside.
function ring(size) {
  const u = ++uid;
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" style="filter:drop-shadow(0 0 ${size / 6}px rgba(45,212,191,.45))"><defs><linearGradient id="r${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset=".5" stop-color="#f472b6"/><stop offset="1" stop-color="#2dd4bf"/></linearGradient><radialGradient id="ri${u}" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="rgba(255,255,255,.35)"/><stop offset="1" stop-color="rgba(255,255,255,0)"/></radialGradient></defs><path d="${poly(pts(50, 50, 42))}" fill="url(#ri${u})" stroke="url(#r${u})" stroke-width="11" stroke-linejoin="round"/><path d="${poly(pts(50, 50, 47))}" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="1"/><path d="${poly(pts(50, 50, 36.5))}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1"/><path d="M22 30 Q38 14 56 12" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".6" fill="none"/></svg>`;
}
// 3. Orb in hex: the glowing orb inside a thin hexagon outline.
function orbHex(size) {
  const u = ++uid;
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" style="filter:drop-shadow(0 0 ${size / 5}px rgba(244,114,182,.5))"><defs><radialGradient id="o${u}" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#fde68a"/><stop offset=".45" stop-color="#f472b6"/><stop offset="1" stop-color="#7c3aed"/></radialGradient></defs><path d="${poly(pts(50, 50, 45))}" fill="rgba(255,255,255,.05)" stroke="rgba(196,181,253,.9)" stroke-width="2.5" stroke-linejoin="round"/><circle cx="50" cy="50" r="25" fill="url(#o${u})"/><ellipse cx="42" cy="40" rx="8" ry="4" fill="#fff" opacity=".5" transform="rotate(-30 42 40)"/></svg>`;
}
// 4. Layers: three offset translucent hexagons.
function layers(size) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" style="filter:drop-shadow(0 0 ${size / 6}px rgba(167,139,250,.5))">${[["#2dd4bf", 58, 56, 0.55], ["#f472b6", 50, 50, 0.6], ["#a78bfa", 42, 44, 0.75]].map(([c, x, y, op]) => `<path d="${poly(pts(x, y, 30))}" fill="${c}" opacity="${op}" stroke="rgba(255,255,255,.6)" stroke-width="1" style="mix-blend-mode:screen"/>`).join("")}</svg>`;
}
// 5. Prism: an extruded 3D hexagon (isometric).
function prism(size) {
  const u = ++uid, top = pts(50, 38, 32, -90).map(([x, y]) => [x, 38 + (y - 38) * 0.55]), d = 26;
  const side = (a, b, c) => `<path d="M${top[a]} L${top[b]} L${top[b][0]},${top[b][1] + d} L${top[a][0]},${top[a][1] + d}Z" fill="${c}"/>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" style="filter:drop-shadow(0 ${size / 12}px ${size / 6}px rgba(124,58,237,.55))"><defs><linearGradient id="p${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fef3c7"/><stop offset=".5" stop-color="#f9a8d4"/><stop offset="1" stop-color="#c4b5fd"/></linearGradient></defs>${side(1, 2, "#db2777")}${side(2, 3, "#7c3aed")}${side(3, 4, "#5b21b6")}<path d="${poly(top)}" fill="url(#p${u})" stroke="rgba(255,255,255,.7)" stroke-width="1"/><path d="${poly(top.map(([x, y]) => [50 + (x - 50) * 0.45, 38 + (y - 38) * 0.45]))}" fill="rgba(255,255,255,.35)"/></svg>`;
}
// 6. Neon outline with an orbiting dot.
function neon(size) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" style="filter:drop-shadow(0 0 6px #22d3ee) drop-shadow(0 0 ${size / 8}px rgba(167,139,250,.8))"><path d="${poly(pts(50, 50, 38))}" fill="none" stroke="#e9d5ff" stroke-width="3.5" stroke-linejoin="round"/><path d="${poly(pts(50, 50, 22))}" fill="none" stroke="#5eead4" stroke-width="2" stroke-linejoin="round" opacity=".8"/><circle cx="83" cy="31" r="5" fill="#fff"/><ellipse cx="50" cy="50" rx="46" ry="16" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1" transform="rotate(-25 50 50)"/></svg>`;
}
// 7. Monogram: a glass hexagon tile with an O cut-out.
function mono(size) {
  const u = ++uid;
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" style="filter:drop-shadow(0 ${size / 12}px ${size / 6}px rgba(124,58,237,.5))"><defs><linearGradient id="m${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset="1" stop-color="#2dd4bf"/></linearGradient></defs><path d="${poly(pts(50, 50, 46))}" fill="url(#m${u})"/><path d="${poly(pts(50, 50, 46))}" fill="rgba(255,255,255,.12)" stroke="rgba(255,255,255,.6)" stroke-width="1.5"/><circle cx="50" cy="50" r="17" fill="none" stroke="#fff" stroke-width="8"/><path d="M20 32 L50 15 L80 32" stroke="rgba(255,255,255,.45)" stroke-width="2" fill="none"/></svg>`;
}
const LOGOS = [["Faceted gem", "The 3D gem from your start screen: lit facets, glowing core.", gem], ["Glass ring", "A thick frosted hexagon ring with violet, pink and teal light running through it.", ring], ["Orb in a hexagon", "The sunset orb you liked, held inside a fine hexagon outline.", orbHex], ["Aurora layers", "Three see-through hexagons in the aurora colors, overlapping like light.", layers], ["Prism", "A solid 3D hexagon block, like a crystal standing on the screen.", prism], ["Neon orbit", "A glowing outline with an inner ring and a dot in orbit.", neon], ["Glass monogram", "A violet-to-teal glass tile with an O cut into it; works well as the app icon.", mono]];

const bgFog = `radial-gradient(40% 40% at 25% 30%,rgba(167,139,250,.14),transparent 70%),radial-gradient(45% 40% at 80% 70%,rgba(45,212,191,.11),transparent 70%),radial-gradient(35% 35% at 60% 15%,rgba(244,114,182,.09),transparent 70%),#111019`;
const word = (s, op = 1, spacing = ".32em") => `<div style="font-family:'Segoe UI Variable Display','Segoe UI',sans-serif;font-weight:700;font-size:${s}px;letter-spacing:${spacing};opacity:${op};background:linear-gradient(90deg,#e9d5ff,#f9a8d4,#99f6e4);-webkit-background-clip:text;color:transparent">OMNEX</div>`;

// Intro storyboards: four frames each.
const frame = (inner, bg = bgFog, cap = "") => `<div style="flex:1;display:flex;flex-direction:column;gap:8px"><div style="height:300px;border-radius:14px;overflow:hidden;position:relative;display:grid;place-items:center;background:${bg};border:1px solid #2a2840">${inner}</div><div style="color:#aaa;font-size:14px">${cap}</div></div>`;
const shard = (x, y, r, c, op = 1) => `<div style="position:absolute;left:${x}%;top:${y}%;width:34px;height:34px;transform:rotate(${r}deg);clip-path:polygon(50% 0,100% 100%,0 100%);background:${c};opacity:${op};filter:drop-shadow(0 0 10px ${c})"></div>`;
const INTROS = [
  ["Gem forms", "Glass shards drift in, click together into the faceted gem, the gem pulses once and OMNEX fades in. About 2.5 s.", [
    frame(`${shard(20, 30, 20, "#f9a8d4")}${shard(70, 22, -40, "#a78bfa")}${shard(30, 68, 70, "#fde68a")}${shard(74, 64, 140, "#2dd4bf")}${shard(48, 14, 10, "#e879f9", 0.7)}`, bgFog, "0.0 s · shards drift in"),
    frame(`<div style="opacity:.85">${gem(120, { glow: 0.2 })}</div>${shard(36, 40, 30, "#f9a8d4", 0.6)}${shard(58, 56, 160, "#a78bfa", 0.6)}`, bgFog, "0.9 s · facets click together"),
    frame(`${gem(140, { glow: 0.9 })}`, `radial-gradient(30% 35% at 50% 50%,rgba(244,114,182,.35),transparent 70%),${bgFog}`, "1.5 s · one bright pulse"),
    frame(`<div style="display:flex;flex-direction:column;align-items:center;gap:18px">${gem(96)}${word(30)}</div>`, bgFog, "2.2 s · OMNEX fades in"),
  ]],
  ["Aurora sunrise", "The screen starts dark, an aurora band rises from the bottom, the orb-gem rises with it like the sun, then the name appears above.", [
    frame(``, `linear-gradient(180deg,#07060c,#0b0a14)`, "0.0 s · dark"),
    frame(`<div style="position:absolute;bottom:-20px;left:50%;transform:translateX(-50%)">${orbHex(120)}</div>`, `radial-gradient(80% 35% at 50% 110%,rgba(244,114,182,.45),transparent 70%),radial-gradient(70% 30% at 50% 105%,rgba(124,58,237,.5),transparent 75%),#08070f`, "0.8 s · aurora rises"),
    frame(`<div style="margin-top:40px">${orbHex(130)}</div>`, `radial-gradient(80% 60% at 50% 100%,rgba(244,114,182,.35),transparent 70%),radial-gradient(70% 55% at 50% 95%,rgba(124,58,237,.45),transparent 75%),#0a0814`, "1.5 s · the orb rises like a sun"),
    frame(`<div style="display:flex;flex-direction:column;align-items:center;gap:16px">${word(30)}${orbHex(100)}</div>`, `radial-gradient(80% 60% at 50% 100%,rgba(244,114,182,.28),transparent 70%),radial-gradient(70% 55% at 50% 95%,rgba(124,58,237,.38),transparent 75%),#0c0a16`, "2.3 s · name above, fade to app"),
  ]],
  ["Glass ripple", "A thin line draws the hexagon, frosted glass ripples in to fill it, colour flows through and it settles as the glass ring logo.", [
    frame(`<svg width="150" height="150" viewBox="0 0 100 100"><path d="M50 6 L88 28 L88 72" fill="none" stroke="#e9d5ff" stroke-width="2" stroke-linecap="round" style="filter:drop-shadow(0 0 6px #a78bfa)"/></svg>`, bgFog, "0.0 s · a line draws the shape"),
    frame(`<svg width="150" height="150" viewBox="0 0 100 100"><path d="${poly(pts(50, 50, 44))}" fill="rgba(255,255,255,.06)" stroke="#e9d5ff" stroke-width="2"/><circle cx="50" cy="50" r="18" fill="none" stroke="rgba(255,255,255,.35)"/><circle cx="50" cy="50" r="30" fill="none" stroke="rgba(255,255,255,.18)"/></svg>`, bgFog, "0.7 s · glass ripples in"),
    frame(`${ring(150)}`, `radial-gradient(30% 35% at 50% 50%,rgba(45,212,191,.25),transparent 70%),${bgFog}`, "1.4 s · colour flows through"),
    frame(`<div style="display:flex;align-items:center;gap:22px">${ring(90)}${word(34, 1, ".22em")}</div>`, bgFog, "2.1 s · logo and name side by side"),
  ]],
  ["Constellation + greeting", "Stars connect into a hexagon, it fills into the gem, and you're greeted by name before the app opens.", [
    frame(`<svg width="190" height="190" viewBox="0 0 100 100">${pts(50, 50, 40).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8" fill="#fff"/>`).join("")}${[[12, 20], [85, 14], [20, 86], [90, 80], [50, 4]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".9" fill="#c4b5fd"/>`).join("")}</svg>`, `radial-gradient(60% 50% at 50% 45%,rgba(124,58,237,.12),transparent 70%),#08080f`, "0.0 s · stars"),
    frame(`<svg width="190" height="190" viewBox="0 0 100 100" style="filter:drop-shadow(0 0 5px #a78bfa)"><path d="${poly(pts(50, 50, 40))}" fill="none" stroke="#e9d5ff" stroke-width="1"/>${pts(50, 50, 40).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2" fill="#fff"/><line x1="50" y1="50" x2="${x}" y2="${y}" stroke="rgba(233,213,255,.35)" stroke-width=".6"/>`).join("")}</svg>`, `radial-gradient(60% 50% at 50% 45%,rgba(124,58,237,.16),transparent 70%),#08080f`, "0.8 s · lines connect them"),
    frame(`${gem(140)}`, `radial-gradient(60% 50% at 50% 45%,rgba(124,58,237,.22),transparent 70%),#09080f`, "1.5 s · it fills into the gem"),
    frame(`<div style="display:flex;flex-direction:column;align-items:center;gap:14px">${gem(80)}<div style="font-family:'Segoe UI';font-size:28px;font-weight:700;color:#f4f2ff">Good evening, Aiden</div><div style="color:#b7b1d6;font-size:14px">Omnex is ready</div></div>`, `radial-gradient(60% 50% at 50% 45%,rgba(124,58,237,.2),transparent 70%),#0a0911`, "2.3 s · greeted by name"),
  ]],
];

fs.mkdirSync(work, { recursive: true });
const shot = (file, html, w, h) => {
  const f = path.join(work, path.basename(file, ".png") + ".html");
  fs.writeFileSync(f, `<!doctype html><meta charset="utf-8"><body style="margin:0">${html}</body>`);
  try { execFileSync(edge, ["--headless", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1", `--user-data-dir=${path.join(work, "p-" + path.basename(file, ".png"))}`, `--window-size=${w},${h}`, `--screenshot=${file}`, "file:///" + f.replace(/\\/g, "/")], { stdio: "ignore" }); } catch {}
};
// Logo sheet: each logo large, then at icon sizes, with its name.
shot(path.join(dir, "01-logos.png"), `<div style="width:1800px;height:1060px;background:${bgFog};font-family:Segoe UI;color:#eee;padding:30px 36px;box-sizing:border-box"><div style="font-size:30px;font-weight:700;margin-bottom:22px">Omnex logo concepts · Aurora</div><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:22px">${LOGOS.map(([n, t, fn], i) => `<div style="border-radius:18px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);padding:22px;display:flex;flex-direction:column;gap:12px"><div style="display:flex;align-items:center;justify-content:space-between"><div style="width:190px;height:190px;display:grid;place-items:center">${fn(170)}</div><div style="display:flex;flex-direction:column;align-items:center;gap:14px">${fn(56)}${fn(32)}${fn(18)}</div></div><div style="font-size:18px;font-weight:700">${i + 1} · ${n}</div><div style="color:#b7b1d6;font-size:13.5px;line-height:1.45">${t}</div></div>`).join("")}<div style="border-radius:18px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);padding:22px;display:flex;flex-direction:column;gap:18px;justify-content:center"><div style="font-size:16px;font-weight:700;color:#b7b1d6">With the name</div><div style="display:flex;align-items:center;gap:14px">${gem(54)}${word(26, 1, ".22em")}</div><div style="display:flex;align-items:center;gap:14px">${ring(54)}${word(26, 1, ".22em")}</div><div style="display:flex;align-items:center;gap:14px">${mono(54)}${word(26, 1, ".22em")}</div></div></div></div>`, 1800, 1060);
INTROS.forEach(([n, t, frames], i) => shot(path.join(dir, `0${i + 2}-intro-${n.toLowerCase().replace(/[^a-z]+/g, "-").replace(/-$/, "")}.png`), `<div style="width:1800px;height:470px;background:#0b0a12;font-family:Segoe UI;color:#eee;padding:24px 30px;box-sizing:border-box"><div style="font-size:26px;font-weight:700">Intro ${String.fromCharCode(65 + i)} · ${n}</div><div style="color:#aaa;font-size:15px;margin:4px 0 16px">${t}</div><div style="display:flex;gap:16px">${frames.join("")}</div></div>`, 1800, 470));
console.log("ok");
