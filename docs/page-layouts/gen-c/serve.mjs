// Serves the gen-c page layouts on http://localhost:4203 (node docs/page-layouts/gen-c/serve.mjs).
// Root is the repository, so pages can reuse docs/code-page-looks/base.css, its fonts and src/assets.
// Only docs/ and src/assets/ are served.
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const port = +(process.env.PORT || 4203);
const ALLOWED = [path.join(root, "docs"), path.join(root, "src", "assets")];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".json": "application/json" };
http
  .createServer((req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    // "/" opens the first image's page; change p (13-18) and l (1-10) in the address to see the others.
    if (url === "/") { res.writeHead(302, { Location: "/docs/page-layouts/gen-c/page.html?p=13&l=1" }); return res.end(); }
    const file = path.normalize(path.join(root, url));
    if (!ALLOWED.some((a) => file.startsWith(a))) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(data);
    });
  })
  .listen(port, "127.0.0.1", () => console.log(`gen-c page layouts: http://localhost:${port}`));
