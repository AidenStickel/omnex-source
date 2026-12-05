// Serves the gen-a page layouts on http://127.0.0.1:4201 (repo root, read-only).
// View one: http://127.0.0.1:4201/docs/page-layouts/gen-a/index.html?p=02-chat&l=8
// Run: node docs/page-layouts/gen-a/serve.mjs   (render.mjs starts its own copy)
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "../../..");
export const PORT = 4201;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml" };

export function startServer(port = PORT) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    const file = path.normalize(path.join(ROOT, url === "/" ? "docs/page-layouts/gen-a/index.html" : url));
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
  console.log(`gen-a layouts: http://127.0.0.1:${PORT}/docs/page-layouts/gen-a/index.html?p=01-overview&l=1`);
}
