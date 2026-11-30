// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

// #487：遊戲裡的 iframe 都要有 sandbox——
// - 電腦的 🌐 瀏覽器（src/ui/PC.js）：可以輸入任意 https?:// 網址，所以不能讓網頁導走整個遊戲分頁（不給
//   allow-top-navigation）；它需要 allow-scripts + allow-same-origin 一般網站才會動，這組合只對「別的網站」安全，
//   本站網頁放進去可以碰到遊戲、拿掉自己的 sandbox，所以本站網址一律不載入。
// - 電腦教室的 YouTube 影片（index.html #videoFrame）。

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tokens = (v) =>
  new Set(
    String(v ?? '')
      .split(/\s+/)
      .filter(Boolean)
  );
const NO_ESCAPE = ['allow-top-navigation', 'allow-top-navigation-by-user-activation'];

let PC;
beforeAll(async () => {
  ({ PC } = await import('../../src/ui/PC.js'));
});

// the PC's real browser window, on its own (not attached to the page, so the iframe never loads anything)
function browser(siteUrl) {
  globalThis.happyDOM.setURL(siteUrl);
  const pc = Object.create(PC.prototype);
  pc.wins = { browser: {} };
  const body = document.createElement('div');
  pc._browser(body);
  const frame = body.querySelector('.br-frame');
  const url = body.querySelector('.br-url');
  return {
    body,
    frame,
    go(text) {
      url.value = text;
      url.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    },
    loaded: () =>
      !frame.classList.contains('hidden') && frame.src !== '' && frame.src !== 'about:blank',
    // the「不能開啟本站」notice is on screen (hidden elements still count in textContent, so check the element)
    notice: () => {
      const el = body.querySelector('.br-block');
      return !!el && !el.classList.contains('hidden') && el.textContent.includes('不能開啟本站');
    },
  };
}

describe('#487 電腦瀏覽器的 iframe 沙盒', () => {
  it('iframe 有 sandbox：一般網站需要的權限都在，但不能導走遊戲分頁', () => {
    const b = browser('https://yanlin-gta.com/');
    expect(b.frame.hasAttribute('sandbox')).toBe(true);
    const t = tokens(b.frame.getAttribute('sandbox'));
    for (const need of [
      'allow-scripts',
      'allow-same-origin',
      'allow-forms',
      'allow-popups',
      'allow-presentation',
    ])
      expect(t.has(need), need).toBe(true);
    for (const bad of NO_ESCAPE) expect(t.has(bad), bad).toBe(false);
  });

  it('輸入本站網址（完整網址、只打網域、書籤以外的任何寫法）都不會載入，並提示原因', () => {
    const b = browser('https://yanlin-gta.com/');
    for (const u of [
      'https://yanlin-gta.com/',
      'https://yanlin-gta.com/wiki/',
      'yanlin-gta.com/wiki/index.html',
      'https://www.yanlin-gta.com/',
      'HTTPS://YANLIN-GTA.COM/',
    ]) {
      b.go(u);
      expect(b.loaded(), u).toBe(false);
      expect(b.notice(), u).toBe(true);
    }
    b.go('https://zh.wikipedia.org/'); // 換到別的網站，提示就收起來
    expect(b.notice()).toBe(false);
  });

  it('在別的網址上執行（本機開發、GitHub Pages）時，同源網址一樣不載入；其他來源照常', () => {
    const dev = browser('http://localhost:5173/');
    dev.go('http://localhost:5173/tools/npc-dashboard/');
    expect(dev.loaded()).toBe(false);
    expect(dev.notice()).toBe(true);
    dev.go('http://localhost:4000/'); // 另一個 port 是不同來源，碰不到遊戲
    expect(dev.loaded()).toBe(true);

    const gh = browser('https://howardtuan.github.io/YanlinGTA/');
    gh.go('https://howardtuan.github.io/YanlinGTA/index.html');
    expect(gh.loaded()).toBe(false);
  });

  it('對照組：一般外部網站、書籤與維基搜尋照常載入', () => {
    const b = browser('https://yanlin-gta.com/');
    b.go('https://zh.wikipedia.org/wiki/%E4%B8%AD%E5%8E%9F%E5%A4%A7%E5%AD%B8');
    expect(b.loaded()).toBe(true);
    expect(b.frame.src).toBe('https://zh.wikipedia.org/wiki/%E4%B8%AD%E5%8E%9F%E5%A4%A7%E5%AD%B8');
    b.go('牛肉麵');
    expect(b.frame.src).toBe(
      `https://zh.wikipedia.org/w/index.php?search=${encodeURIComponent('牛肉麵')}`
    );
    b.body.querySelector('.br-marks [data-m="1"]').click(); // 中原大學地圖（OpenStreetMap）
    expect(b.frame.src).toMatch(/^https:\/\/www\.openstreetmap\.org\//);
    expect(b.notice()).toBe(false);
  });
});

describe('#487 電腦教室 YouTube 影片 iframe（index.html #videoFrame）', () => {
  it('有 sandbox：能播 YouTube，但不能導走遊戲分頁', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const tag = html.match(/<iframe[^>]*\bid="videoFrame"[^>]*>/)?.[0];
    expect(tag).toBeTruthy();
    const attr = tag.match(/\bsandbox="([^"]*)"/);
    expect(attr, tag).not.toBeNull();
    const t = tokens(attr[1]);
    for (const need of ['allow-scripts', 'allow-same-origin', 'allow-presentation'])
      expect(t.has(need), need).toBe(true);
    for (const bad of NO_ESCAPE) expect(t.has(bad), bad).toBe(false);
  });
});
