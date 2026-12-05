// Serves the server page looks on http://127.0.0.1:4204 (repo root, read-only).
// View one screen: http://127.0.0.1:4204/docs/server-page-looks/page.html?d=1&s=overview  (d = 1..5, s = overview|docker|tailscale)
// The PDF layout: http://127.0.0.1:4204/docs/server-page-looks/pdf.html
// Run: node docs/server-page-looks/serve.mjs   (render.mjs starts its own copy)
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "../..");
export const PORT = 4204;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml" };

export function startServer(port = PORT) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    const file = path.normalize(path.join(ROOT, url === "/" ? "docs/server-page-looks/page.html" : url));
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await startServer();
  console.log(`Server page looks: http://127.0.0.1:${PORT}/docs/server-page-looks/page.html?d=1&s=overview`);
}
