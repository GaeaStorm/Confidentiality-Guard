import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });

await build({
  entryPoints: {
    background: "src/background.ts",
    content: "src/content.ts",
    options: "src/options.ts",
    playground: "src/playground.ts",
    popup: "src/popup.ts",
  },
  bundle: true,
  outdir: "dist",
  format: "iife",
  platform: "browser",
  loader: { ".css": "text", ".svg": "text" },
  target: ["chrome120", "edge120"],
  sourcemap: true,
});

await cp("static", "dist", { recursive: true });
await cp("node_modules/pdfjs-dist/build/pdf.worker.min.mjs", "dist/pdf.worker.min.mjs");
await cp("node_modules/pdfjs-dist/cmaps", "dist/pdf-cmaps", { recursive: true });
await cp("node_modules/pdfjs-dist/standard_fonts", "dist/pdf-fonts", { recursive: true });
