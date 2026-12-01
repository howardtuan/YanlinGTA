#!/usr/bin/env node
// Smoke check for the production build: dist/index.html must only reference files that are in dist/,
// with relative URLs (the site is served from a sub-path such as /YanlinGTA/ on GitHub Pages, where
// a leading "/" points outside the game), and nothing may still point at the unbundled sources.
//   node tools/check_dist.mjs [dist dir]      (run after npm run build; exit code 1 on problems)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { CSP_DIRECTIVES, cspMeta } from '../csp.config.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(process.argv[2] || path.join(here, '..', 'dist'));
const problems = [];

const indexFile = path.join(dist, 'index.html');
if (!fs.existsSync(indexFile)) {
  console.error(`check_dist: ${indexFile} not found (run npm run build first)`);
  process.exit(1);
}
const html = fs.readFileSync(indexFile, 'utf8');

const refs = new Set();
for (const m of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/g)) refs.add(m[1]);

let entry = 0;
for (const ref of refs) {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref)) continue; // https:, data:, mailto:, //host, #anchor
  const clean = ref.split(/[?#]/)[0];
  if (clean.startsWith('/')) {
    problems.push(`absolute URL "${ref}" (breaks under a sub-path such as /YanlinGTA/)`);
    continue;
  }
  if (/(^|\/)src\//.test(clean)) problems.push(`"${ref}" still points at the unbundled sources`);
  if (!fs.existsSync(path.join(dist, clean))) problems.push(`"${ref}" is not in dist/`);
  if (/\.js$/.test(clean)) entry++;
}
if (!entry) problems.push('index.html loads no script');
// the PWA manifest must stay at the site root: inside assets/ its start_url "./" would open /assets/
// when the game is added to a phone's home screen (vite.config.js manifestLinkPlugin)
const manifestLink = html.match(/<link[^>]*rel=["']manifest["'][^>]*>/i)?.[0] || '';
if (!/href=["'](?:\.\/)?manifest\.webmanifest["']/.test(manifestLink)) {
  problems.push(
    `manifest link should point at manifest.webmanifest in the site root, got: ${manifestLink || 'none'}`
  );
}

// folders the game fetches at runtime by plain path (vite.config.js staticAssetsPlugin copies them)
for (const need of [
  'data/cycu.json',
  'data/npcs.json',
  'data/terrain.json',
  'vendor/rapier/rapier.wasm',
  'manifest.webmanifest',
  'assets/icon',
  'wiki/index.html',
  // SEO / AEO：Google Search Console 提交的 sitemap 與爬蟲規則（wiki/seo.mjs）
  'favicon.ico',
  'sitemap.xml',
  'robots.txt',
  'llms.txt',
  // 資管學堂的 Python（pyodide）自託管，不從 CDN 載入（#488；vite.config.js staticAssetsPlugin 從 node_modules 複製）
  'vendor/pyodide/pyodide.js',
  'vendor/pyodide/pyodide.asm.js',
  'vendor/pyodide/pyodide.asm.wasm',
  'vendor/pyodide/python_stdlib.zip',
  'vendor/pyodide/pyodide-lock.json',
]) {
  if (!fs.existsSync(path.join(dist, need))) problems.push(`${need} is missing from dist/`);
}
// sql.js（資管學堂 SQL、偵探模式）打包進 dist/assets/，檔名帶內容雜湊（#488）
const assetsDir = path.join(dist, 'assets');
const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];
if (!assetFiles.some((f) => /^sql-wasm-[\w-]+\.wasm$/.test(f)))
  problems.push('sql.js WebAssembly (assets/sql-wasm-<hash>.wasm) is missing from dist/');

// 內容安全政策（#494）：每一頁都要帶 csp.config.mjs 的 <meta>，也不能有會被它擋下的行內程式
// （行內事件 on*=、javascript: 網址、雜湊不在 script-src 白名單裡的行內 <script>）
const scriptSrc = CSP_DIRECTIVES.find(([n]) => n === 'script-src').slice(1);
const htmlFiles = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? htmlFiles(path.join(dir, e.name))
        : e.name.endsWith('.html')
          ? [path.join(dir, e.name)]
          : []
    );
const pages = htmlFiles(dist);
for (const file of pages) {
  const rel = path.relative(dist, file);
  const page = fs.readFileSync(file, 'utf8');
  if (!page.includes(cspMeta()))
    problems.push(`${rel} has no Content-Security-Policy <meta> (csp.config.mjs)`);
  if (/<[a-z][^<>]*\son[a-z]+\s*=/i.test(page))
    problems.push(`${rel} has an inline event handler (on*=), which CSP blocks`);
  if (/\b(?:href|src)\s*=\s*["']\s*javascript:/i.test(page))
    problems.push(`${rel} has a javascript: URL, which CSP blocks`);
  for (const [, attrs, body] of page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc\s*=/.test(attrs) || /application\/(?:ld\+)?json/.test(attrs) || !body.trim())
      continue;
    const hash = `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`;
    if (!scriptSrc.includes(hash))
      problems.push(`${rel} has an inline <script> whose hash ${hash} is not in script-src`);
  }
}
if (pages.length < 2) problems.push(`only ${pages.length} HTML page(s) found in dist/`);

if (problems.length) {
  console.error(`check_dist: ${problems.length} problem(s) in ${dist}`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(
  `check_dist: OK (${refs.size} references in index.html, all present in ${dist}; CSP <meta> on all ${pages.length} pages)`
);
