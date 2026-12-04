// 5.9: builds the sealed code runner (src/sandbox/runner.ts) into one file, public/runner.js.
// Omnex serves it inside the artifact:// frame (see src-tauri/src/artifacts.rs). Run by `npm run build`.
import { build } from "vite";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
await build({
  root,
  configFile: false,
  logLevel: "warn",
  publicDir: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: resolve(root, "public"),
    emptyOutDir: false,
    minify: true,
    sourcemap: false,
    lib: {
      entry: resolve(root, "src/sandbox/runner.ts"),
      formats: ["iife"],
      name: "OmnexRunner",
      fileName: () => "runner.js",
    },
  },
});
console.log("built public/runner.js");
