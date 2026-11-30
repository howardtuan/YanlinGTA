import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// #488：供應鏈與專案治理的底線，改壞了這裡會先紅。
// - 遊戲執行期不從第三方 CDN 載入程式（sql.js、pyodide 打包或自託管在 dist/）
// - GitHub Actions 一律鎖 40 字元 commit SHA，行尾註解版本號
// - LICENSE（MIT）、SECURITY.md、.github/CODEOWNERS 都在，CODEOWNERS 指到的檔案都還存在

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

  it('CODEOWNERS 涵蓋 #488 列出的高風險路徑，owner 是 @howardtuan 與 @hank1224，而且每條規則都指到存在的檔案', () => {
    const rules = read('.github/CODEOWNERS')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => {
        const [pattern, ...owners] = l.split(/\s+/);
        return { pattern, owners };
      });
    expect(rules.length).toBeGreaterThanOrEqual(10);
    for (const r of rules) expect(r.owners, r.pattern).toEqual(['@howardtuan', '@hank1224']);

    // CODEOWNERS 的路徑（只用到開頭 / 與結尾 /*）→ 對應的檔案是否存在
    const exists = (pattern) => {
      const p = pattern.replace(/^\//, '');
      if (p.endsWith('/*') || p.endsWith('/')) {
        const d = path.join(ROOT, p.replace(/\/\*?$/, ''));
        return fs.existsSync(d) && fs.readdirSync(d).length > 0;
      }
      if (p.includes('*')) {
        const [dir, glob] = [path.dirname(p), path.basename(p)];
        const re = new RegExp(
          `^${glob.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`
        );
        return fs.readdirSync(path.join(ROOT, dir)).some((f) => re.test(f));
      }
      return fs.existsSync(path.join(ROOT, p));
    };
    const dangling = rules.filter((r) => !exists(r.pattern)).map((r) => r.pattern);
    expect(dangling).toEqual([]);

    // a path is owned when the LAST matching rule covers it (GitHub's rule); here every rule has the same owners
    const covers = (pattern, file) => {
      const p = pattern.replace(/^\//, '');
      if (p.endsWith('/*')) return path.dirname(file) === p.slice(0, -2);
      if (p.endsWith('/')) return file.startsWith(p);
      if (p.includes('*')) {
        const re = new RegExp(
          `^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`
        );
        return re.test(file);
      }
      return file === p;
    };
    const mustOwn = [
      '.github/workflows/ci.yml',
      '.github/workflows/deploy.yml',
      '.github/workflows/e2e.yml',
      'Dockerfile',
      'docker/nginx.conf',
      'vite.config.js',
      'package.json',
      'package-lock.json',
      'AGENT.md',
      'tests/arch/import-graph.test.js',
      '.github/pull_request_template.md',
      'src/systems/SaveSystem.js',
      'src/systems/MissionSystem.js',
      'src/systems/mahjong/Net.js',
      'src/systems/minigames/Learn.js',
      'src/ui/PC.js',
      '.github/CODEOWNERS',
    ];
    const unowned = mustOwn.filter((f) => !rules.some((r) => covers(r.pattern, f)));
    expect(unowned).toEqual([]);
  });
});
