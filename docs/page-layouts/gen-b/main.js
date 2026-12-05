// page.html?p=07&l=1 renders page 07 in layout 1. render.mjs screenshots it.
(() => {
  const q = new URLSearchParams(location.search);
  const p = (q.get("p") || "07").padStart(2, "0");
  const l = Math.min(10, Math.max(1, +q.get("l") || 1));
  const page = window.PAGES[p];
  const app = document.getElementById("app");
  if (!page || !page.L[l]) { app.innerHTML = `<p style="padding:40px">Page ${p} layout ${l} is not built yet.</p>`; return; }
  document.title = `${page.title} · layout ${l}`;
  app.innerHTML = window.K.shell(window.LAYOUT[l](page.L[l](window.K)));
  window.MANIFEST = (pp) => window.PAGES[pp].manifest.map((m, i) => ({ n: i + 1, name: window.LAYOUT_NAMES[i], where: m[0], best: m[1] }));
})();
