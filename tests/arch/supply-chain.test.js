import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// #488：供應鏈與專案治理的底線，改壞了這裡會先紅。
// - 遊戲執行期不從第三方 CDN 載入程式（sql.js、pyodide 打包或自託管在 dist/）
// - GitHub Actions 一律鎖 40 字元 commit SHA，行尾註解版本號
// - LICENSE（MIT）、SECURITY.md 都在

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const walk = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? walk(path.join(dir, e.name))
        : /\.(m?js|html)$/.test(e.name)
          ? [path.join(dir, e.name)]
          : []
    );

describe('#488 執行期不從第三方 CDN 載入程式', () => {
  // 程式碼託管 CDN：從這些網域載 <script>、importScripts、Worker、import() 都等於執行別人的程式
  const CDN =
    /\b(?:cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|fastly\.jsdelivr\.net|unpkg\.com|esm\.sh|cdn\.skypack\.dev|esm\.run)\b/;

  it('src/ 與 index.html 都沒有 CDN 網址', () => {
    const files = [...walk(path.join(ROOT, 'src')), path.join(ROOT, 'index.html')];
    expect(files.length).toBeGreaterThan(100); // 確定真的掃到了遊戲程式
    const offenders = files
      .map((f) => ({ f: path.relative(ROOT, f), text: fs.readFileSync(f, 'utf8') }))
      .flatMap(({ f, text }) =>
        text
          .split('\n')
          .map((line, i) => ({ line, at: `${f}:${i + 1}` }))
          .filter(({ line }) => CDN.test(line))
          .map(({ at, line }) => `${at}  ${line.trim()}`)
      );
    expect(offenders).toEqual([]);
  });

  it('資管學堂用到的 sql.js 與 pyodide 是執行期相依（npm ci 只裝 dependencies 也能建置）', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(Object.keys(pkg.dependencies)).toEqual(expect.arrayContaining(['sql.js', 'pyodide']));
    expect(pkg.devDependencies?.['sql.js']).toBeUndefined();
    expect(pkg.devDependencies?.pyodide).toBeUndefined();
  });
});

describe('#488 GitHub Actions 鎖定 commit SHA', () => {
  const dir = path.join(ROOT, '.github', 'workflows');
  const uses = fs
    .readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .flatMap((f) =>
      fs
        .readFileSync(path.join(dir, f), 'utf8')
        .split('\n')
        .map((line, i) => ({ at: `${f}:${i + 1}`, line }))
        .filter(({ line }) => /^\s*(?:-\s*)?uses:/.test(line))
    );

  it('每個 uses: 都是 owner/repo@<40 字元 SHA> # vX.Y.Z', () => {
    expect(uses.length).toBeGreaterThanOrEqual(10); // ci / deploy / e2e 三個工作流
    const bad = uses.filter(
      ({ line }) =>
        !/uses:\s*[\w.-]+\/[\w.\-/]+@[0-9a-f]{40}\s+#\s*v\d+(?:\.\d+){0,2}\s*$/.test(line)
    );
    expect(bad.map(({ at, line }) => `${at}  ${line.trim()}`)).toEqual([]);
  });
});

describe('#488 治理與合規檔', () => {
  it('LICENSE 是 MIT', () => {
    const t = read('LICENSE');
    expect(t).toMatch(/^MIT License/);
    expect(t).toContain('Permission is hereby granted, free of charge');
    expect(t).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
  });

  it('SECURITY.md 說明私下回報管道（GitHub Private vulnerability reporting），不要開公開 issue', () => {
    const t = read('SECURITY.md');
    expect(t).toContain('https://github.com/howardtuan/YanlinGTA/security/advisories/new');
    expect(t).toMatch(/公開.*issue/);
  });
});
