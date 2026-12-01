import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CSP_DIRECTIVES,
  CSP_HEADER,
  CSP_POLICY,
  WIKI_THEME_SCRIPT,
  cspMeta,
  scriptHash,
} from '../../csp.config.mjs';

// #494：內容安全政策（CSP）與安全標頭。白名單的唯一來源是 csp.config.mjs；
// index.html 的 <meta>、Wiki 每一頁、docker/nginx.conf 的標頭都要跟它一致，任何一邊漏改這裡會先紅。

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const walk = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? walk(path.join(dir, e.name))
        : /\.m?js$/.test(e.name)
          ? [path.join(dir, e.name)]
          : []
    );
const directive = (name) => CSP_DIRECTIVES.find(([n]) => n === name)?.slice(1) || [];

describe('#494 CSP 白名單本身', () => {
  it('不放行行內程式與 eval：script-src 只有本站、WebAssembly 編譯、YouTube API 與 Wiki 主題腳本的雜湊', () => {
    expect(directive('script-src')).toEqual([
      "'self'",
      "'wasm-unsafe-eval'",
      'https://www.youtube.com',
      scriptHash(WIKI_THEME_SCRIPT),
    ]);
    expect(CSP_POLICY).not.toMatch(/'unsafe-eval'|'strict-dynamic'|'unsafe-hashes'/);
    expect(directive('object-src')).toEqual(["'none'"]);
    expect(directive('base-uri')).toEqual(["'self'"]);
  });

  it('涵蓋 #494 列出的功能：Blob Worker、外部網頁 iframe、trystero 的 wss 中繼站', () => {
    expect(directive('worker-src')).toEqual(["'self'", 'blob:']);
    expect(directive('frame-src')).toEqual(['https:']);
    expect(directive('connect-src')).toEqual(["'self'", 'wss:']);
  });

  it('frame-ancestors 只在回應標頭（<meta> 不支援，瀏覽器會忽略並報錯）', () => {
    expect(CSP_POLICY).not.toMatch(/frame-ancestors/);
    expect(cspMeta()).not.toMatch(/frame-ancestors/);
    expect(CSP_HEADER).toBe(`${CSP_POLICY}; frame-ancestors 'self'`);
  });
});

describe('#494 index.html', () => {
  const html = read('index.html');

  it('<meta> CSP 與 csp.config.mjs 相同，而且在任何會載入資源的標籤之前', () => {
    expect(html.split(cspMeta()).length - 1).toBe(1);
    const at = html.indexOf(cspMeta());
    const firstLoad = html.search(
      /<(?:script(?![^>]*application\/ld\+json)|link|img|iframe|style)\b/i
    );
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(firstLoad);
  });

  it('沒有會被 CSP 擋下的行內程式（行內事件、javascript: 網址、行內 <script>）', () => {
    expect(html).not.toMatch(/<[a-z][^<>]*\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/javascript:/i);
    const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(
      ([, attrs, body]) =>
        !/\bsrc=/.test(attrs) && !/application\/ld\+json/.test(attrs) && body.trim()
    );
    expect(inline).toEqual([]);
  });
});

describe('#494 src/ 產生的 HTML 沒有行內事件', () => {
  it('innerHTML 樣板裡不用 onerror="…" 之類的行內事件（改用 data-gone，src/ui/ImgFallback.js）', () => {
    const offenders = walk(path.join(ROOT, 'src'))
      .filter((f) => !f.endsWith('.test.js'))
      .flatMap((f) =>
        fs
          .readFileSync(f, 'utf8')
          .split('\n')
          .map((line, i) => ({ line, at: `${path.relative(ROOT, f)}:${i + 1}` }))
          .filter(
            ({ line }) =>
              /<[a-z][^<>]*\son[a-z]+\s*=\s*\\?["']/i.test(line) || /["'`]javascript:/i.test(line)
          )
          .map(({ at, line }) => `${at}  ${line.trim()}`)
      );
    expect(offenders).toEqual([]);
  });
});

describe('#494 Wiki', () => {
  const src = read('wiki/build.mjs');
  it('每一頁都放 cspMeta()，深淺色腳本用 csp.config.mjs 的同一段字串（雜湊才對得上）', () => {
    expect(src).toMatch(/<meta charset="utf-8">\n\$\{cspMeta\(\)\}/);
    expect(src).toContain('<script>${WIKI_THEME_SCRIPT}</script>');
    expect(src).not.toMatch(/<[a-z][^<>]*\son[a-z]+\s*=\s*\\?["']/i);
  });
});

describe('#494 docker/nginx.conf 安全標頭', () => {
  const conf = read('docker/nginx.conf');
  const headers = [...conf.matchAll(/^\s*add_header\s+([\w-]+)\s+"([^"]*)"(\s+always)?;/gm)].map(
    ([, name, value, always]) => ({ name, value, always: !!always })
  );
  const get = (n) => headers.find((h) => h.name === n);

  it('四個安全標頭都在，而且帶 always（404 等錯誤頁也要有）', () => {
    expect(get('X-Content-Type-Options')).toEqual({
      name: 'X-Content-Type-Options',
      value: 'nosniff',
      always: true,
    });
    expect(get('Referrer-Policy')?.value).toBe('strict-origin-when-cross-origin');
    expect(get('Permissions-Policy')?.value).toMatch(
      /\bcamera=\(\), microphone=\(\), geolocation=\(\)/
    );
    expect(headers.every((h) => h.always)).toBe(true);
  });

  it('CSP 標頭與 csp.config.mjs 相同（含 frame-ancestors）', () => {
    expect(get('Content-Security-Policy')?.value).toBe(CSP_HEADER);
  });

  it('location 區塊裡沒有 add_header（否則外層的安全標頭整組不會繼承下去）', () => {
    const blocks = [...conf.matchAll(/^\s*location\b[^{]*\{([^}]*)\}/gm)].map(([, body]) => body);
    expect(blocks.length).toBeGreaterThan(1);
    for (const b of blocks) expect(b).not.toMatch(/\badd_header\b/);
  });
});
