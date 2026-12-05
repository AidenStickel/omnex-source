// Static server for the gen-b page layouts (pages 07-12). Port 4202 only.
// Root is the repo, but only docs/ and src/assets/ are served (fonts, base.css and the logo live there).
// Browse: node docs/page-layouts/gen-b/serve.mjs  then  http://localhost:4202/docs/page-layouts/gen-b/page.html?p=07&l=1
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "../../..");
export const PORT = 4202;
const ALLOW = [path.join(ROOT, "docs"), path.join(ROOT, "src", "assets")];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml" };

export function startServer(port = PORT) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const url = decodeURIComponent((req.url || "/").split("?")[0]);
      const file = path.normalize(path.join(ROOT, url));
      if (!ALLOW.some((a) => file.startsWith(a + path.sep))) { res.writeHead(403); return res.end(); }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); return res.end("Not found"); }
        res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
        res.end(data);
      });
    });
    srv.listen(port, "127.0.0.1", () => resolve(srv));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await startServer();
  console.log(`gen-b layouts: http://localhost:${PORT}/docs/page-layouts/gen-b/page.html?p=07&l=1`);
}
