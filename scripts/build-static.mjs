#!/usr/bin/env bun
/**
 * Builds a standalone static frontend ready for production.
 *
 * Usage: bun scripts/build-static.mjs
 *
 * Produces `out/` with plain HTML/CSS/JS that can be hosted on any static
 * file server (nginx, Caddy, S3, GitHub Pages, `bunx serve out`, ...).
 */
import { $ } from "bun";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");

console.log("• Building static export...");
await $`STATIC_EXPORT=1 NODE_ENV=production bun next build --turbopack`.cwd(root);

const outDir = path.join(root, "out");
const files = await Array.fromAsync(
  new Bun.Glob("**/*").scan({ cwd: outDir, onlyFiles: true }),
);
console.log(`✓ Static build ready: ${outDir} (${files.length} files)`);
console.log("  Serve locally:   bunx serve out");
console.log(
  "  Client-side routes (e.g. /edit) need an SPA fallback / rewrite to the .html file on your web server.",
);
