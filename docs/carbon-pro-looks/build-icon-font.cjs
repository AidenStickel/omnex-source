// Rebuilds src/assets/carbon-icons.woff2 (+ .unicode-range.txt, pasted into src/carbon.css @font-face).
// Needs, in a scratch folder: npm i lucide-static opentype.js svg2ttf wawoff2
// Run from that folder: node <this file> N:/CodingStuff/Omnex/src/assets/carbon-icons.woff2
// Add a code point to MAP when Omnex starts using a new emoji/symbol as an icon.
// Builds src/assets/carbon-icons.woff2: Lucide line icons (ISC) placed on the emoji/symbol code points
// Omnex uses as icons, so the Carbon Pro theme shows line icons with no source changes.
const fs = require("fs");
const opentype = require("opentype.js");
const wawoff = require("wawoff2");
const svgFont = fs.readFileSync(require.resolve("lucide-static/font/lucide.svg"), "utf8");
const SVG = {};
for (const m of svgFont.matchAll(/<glyph\s+glyph-name="([^"]+)"[\s\S]*?\sd="([^"]*)"/g)) SVG[m[1]] = m[2];
const EM = 1000, SCALE = 0.9, SHIFT = -120, ADV = 1000;
const src = { unitsPerEm: EM, ascender: 880, descender: -220 };

const MAP = {
  "✦": "sparkle", "⚙": "settings", "⧉": "copy", "🖼": "image", "⇄": "arrow-right-left", "⇉": "arrow-right-left",
  "⟳": "refresh-cw", "↻": "rotate-cw", "↺": "rotate-ccw", "↶": "undo-2", "★": "star", "📄": "file-text", "🛡": "shield",
  "⚡": "zap", "▤": "rows-3", "🌐": "globe", "🎙": "mic", "⌂": "house", "✉": "mail", "▥": "chart-column", "■": "square",
  "⌨": "keyboard", "⛔": "ban", "⬢": "hexagon", "⬡": "hexagon", "✸": "sparkle", "✳": "asterisk", "✺": "audio-waveform",
  "▶": "play", "👍": "thumbs-up", "👎": "thumbs-down", "☁": "cloud", "⭳": "download", "⤓": "download", "⏳": "hourglass",
  "◉": "circle-dot", "◎": "target", "⑂": "git-fork", "🖱": "mouse-pointer-2", "✚": "plus", "☰": "menu", "≡": "list",
  "📁": "folder", "🗂": "folders", "♥": "heart", "💜": "heart", "🔒": "lock", "⛳": "flag", "⌕": "search", "◧": "panel-left",
  "◫": "columns-2", "▦": "layout-grid", "💡": "lightbulb", "🔔": "bell", "🔕": "bell-off", "◆": "diamond", "◈": "gem",
  "🔑": "key-round", "⏰": "alarm-clock", "⏱": "timer", "🎨": "palette", "🗑": "trash-2", "📌": "pin", "☑": "square-check",
  "☐": "square", "📱": "smartphone", "💻": "laptop", "❚": "pause", "🐞": "bug", "💬": "message-square", "🔥": "flame",
  "◐": "contrast", "◑": "contrast", "◔": "circle-gauge", "⏻": "power", "📎": "paperclip", "📥": "inbox", "⬆": "arrow-up",
  "⇅": "arrow-up-down", "✋": "hand", "🛠": "wrench", "💼": "briefcase", "📘": "book", "🔬": "microscope", "☘": "clover",
  "⛁": "database", "⛓": "link", "🤗": "smile", "❝": "quote", "☀": "sun", "👤": "user", "🧪": "flask-conical", "☕": "coffee",
  "🗣": "speech", "🔊": "volume-2", "✎": "pencil", "✏": "pencil", "📝": "square-pen", "🎤": "mic", "📊": "chart-column",
  "📈": "trending-up", "🔍": "search", "⌛": "hourglass", "✨": "sparkles", "🤖": "bot", "🧠": "brain", "📋": "clipboard",
  "🔗": "link", "🚀": "rocket", "⭐": "star", "📅": "calendar", "🕒": "clock", "💰": "dollar-sign", "🏠": "house",
  "📂": "folder-open", "📃": "file", "🖥": "monitor", "🔄": "refresh-cw", "🎵": "music", "🔈": "volume-1", "⬇": "arrow-down",
};

const svg2ttf = require("svg2ttf");
const missing = [];
let glyphXml = "";
for (const [ch, name] of Object.entries(MAP)) {
  const d = SVG[name];
  if (!d) { missing.push(name); continue; }
  const path = opentype.Path.fromSVG(d, { flipY: false, scale: SCALE, x: (ADV - EM * SCALE) / 2, y: SHIFT });
  glyphXml += `<glyph glyph-name="u${ch.codePointAt(0).toString(16)}" unicode="&#x${ch.codePointAt(0).toString(16)};" horiz-adv-x="${ADV}" d="${path.toPathData({ decimalPlaces: 1, flipY: false })}"/>\n`;
}
if (missing.length) { console.error("missing icons:", missing.join(", ")); process.exit(1); }
glyphXml += `<glyph glyph-name="vs16" unicode="&#xfe0f;" horiz-adv-x="0" d=""/>\n`;
const svgOut = `<?xml version="1.0" standalone="no"?><svg xmlns="http://www.w3.org/2000/svg"><defs><font id="omnex-carbon-icons" horiz-adv-x="${ADV}"><font-face font-family="Omnex Carbon Icons" units-per-em="${EM}" ascent="${src.ascender}" descent="${src.descender}"/><missing-glyph horiz-adv-x="0"/>\n${glyphXml}</font></defs></svg>`;
const ttf = Buffer.from(svg2ttf(svgOut, { copyright: "Icons from Lucide (lucide.dev), ISC License. Remapped for Omnex.", description: "Omnex Carbon Pro line icons" }).buffer);
wawoff.compress(ttf).then((w2) => {
  const out = process.argv[2];
  fs.writeFileSync(out, Buffer.from(w2));
  const ranges = Object.keys(MAP).map((c) => "U+" + c.codePointAt(0).toString(16).toUpperCase()).concat("U+FE0F");
  fs.writeFileSync(out.replace(/\.woff2$/, ".unicode-range.txt"), ranges.join(", "));
  console.log("glyphs", Object.keys(MAP).length, "ttf", ttf.length, "woff2", w2.length);
});
