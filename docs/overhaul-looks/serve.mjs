// Serves the 10-looks clickable preview on http://localhost:4175 (node docs/overhaul-looks/serve.mjs). Local only.
// The preview links to files elsewhere in the repo (the logo in src/assets, CRT Bot sprites in docs/), so this serves
// the repo root but only docs/ and src/assets/.
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const port = +(process.env.PORT || 4175);
const ALLOW = [path.join(repo, "docs"), path.join(repo, "src", "assets")];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png", ".gif": "image/gif", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".pdf": "application/pdf" };
http
  .createServer((req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    if (url === "/") { res.writeHead(302, { Location: "/docs/overhaul-looks/preview/index.html" }); return res.end(); }
    const file = path.normalize(path.join(repo, url));
    if (!ALLOW.some((a) => file.startsWith(a + path.sep))) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(data);
    });
  })
  .listen(port, "127.0.0.1", () => console.log(`Overhaul looks: http://localhost:${port}`));
