// N202: speed budgets for the built window. `npm run build` runs this last: when the JavaScript or styles
// the window must load before its first screen grow past the budget, the build fails. Pages that load only
// when opened (App.tsx) don't count. The time and memory budgets (1.5 s window, 100 ms page change, 400 MB
// idle) are checked in the app (Settings → About) and in the Rust tests (metrics.rs).
//
// Raise a budget only on purpose, in the same change that needs it, and say why in the commit.
import { readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Kilobytes the window loads before its first screen. Measured 2026-12-24: before N202 the start-up script was
 * 2,060 KB; with the pages split out it is 1,359 KB, styles 275 KB. The budgets leave about 10% to grow.
 */
export const BUDGETS = { startJsKb: 1_500, startCssKb: 300 };

/** The files dist/index.html loads at start (entry script, preloaded chunks, styles) and their sizes in KB. */
export function measure(dist) {
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const refs = [
    ...html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g),
    ...html.matchAll(/<link[^>]*\brel="(?:modulepreload|stylesheet)"[^>]*\bhref="([^"]+)"/g),
  ].map((m) => m[1]);
  const files = [...new Set(refs)].filter((r) => !/^https?:/.test(r));
  let js = 0;
  let css = 0;
  for (const f of files) {
    const size = statSync(join(dist, f.replace(/^\//, ""))).size;
    if (f.endsWith(".css")) css += size;
    else js += size;
  }
  return { startJsKb: Math.round(js / 1024), startCssKb: Math.round(css / 1024), startFiles: files.map((f) => basename(f)) };
}

/** What is over budget, in plain words (empty when the build is within every budget). */
export function check(m, budgets = BUDGETS) {
  const out = [];
  if (m.startJsKb > budgets.startJsKb) out.push(`start-up JavaScript is ${m.startJsKb} KB, over the ${budgets.startJsKb} KB budget`);
  if (m.startCssKb > budgets.startCssKb) out.push(`start-up styles are ${m.startCssKb} KB, over the ${budgets.startCssKb} KB budget`);
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = resolve(dirname(fileURLToPath(import.meta.url)), "..", "dist");
  const m = measure(dist);
  const over = check(m);
  console.log(`speed budgets: start-up JavaScript ${m.startJsKb} / ${BUDGETS.startJsKb} KB, styles ${m.startCssKb} / ${BUDGETS.startCssKb} KB`);
  if (over.length) {
    console.error(`Speed budget failed (N202): ${over.join("; ")}.`);
    console.error("Load the new code only when its page opens (React.lazy in App.tsx), or raise the budget in scripts/speed-budgets.mjs on purpose.");
    process.exit(1);
  }
}
