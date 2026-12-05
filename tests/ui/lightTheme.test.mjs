// 5.12 (UI-04): every Chat/Code panel rule with a hard-coded dark background has a Light theme override.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (f) => fs.readFileSync(new URL(`../../src/${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = (css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
const dark = (hex) => {
  const h = hex.length === 4 ? hex.slice(1).split("").map((c) => c + c).join("") : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.2;
};

test("dark hex backgrounds in code.css and code2.css are overridden for Light", () => {
  const all = rules(read("code.css")).concat(rules(read("code2.css")));
  const light = all.filter((r) => r.sel.includes('data-theme="light"')).map((r) => r.sel).join("\n");
  const missing = [];
  for (const r of all) {
    if (r.sel.includes("data-theme") || r.sel.startsWith(":root")) continue;
    const bg = r.body.match(/background(?:-color)?:\s*(#[0-9a-fA-F]{3,6})\b/);
    if (!bg || !dark(bg[1])) continue;
    if (/(^|;)\s*color:\s*#fff/.test(r.body)) continue; // a colored button with white text reads in both themes
    for (const s of r.sel.split(",").map((x) => x.trim())) {
      if (!s.startsWith(".cx") && !s.startsWith(".code-")) continue;
      const last = s.split(/\s+/).pop().replace(/:hover$/, "");
      if (!light.includes(last.split(":")[0])) missing.push(s);
    }
  }
  assert.deepEqual(missing, []);
});

test("Light resets the per-look dark side colors", () => {
  const css = read("code.css");
  assert.match(css, /:root\[data-theme="light"\] \.cx \{[^}]*--x-side: var\(--bg-elev\)/);
});
