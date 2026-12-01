// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installImgFallback } from '../../src/ui/ImgFallback.js';

// #494：CSP 不允許行內 onerror，圖片載不到的退場改由 data-gone + document 捕獲階段的 error 監聽處理。

const fail = (im) => im.dispatchEvent(new Event('error'));
const brokenAlready = (im) => {
  Object.defineProperty(im, 'complete', { value: true });
  Object.defineProperty(im, 'naturalWidth', { value: 0 });
};

describe('installImgFallback', () => {
  let doc;
  beforeEach(() => {
    doc = document.implementation.createHTMLDocument('t');
  });

  it('data-gone：載不到就移除這張圖，其他內容留著', () => {
    doc.body.innerHTML = '<span class="ph-ico">📷<img src="x.webp" data-gone></span>';
    installImgFallback(doc);
    fail(doc.querySelector('img'));
    expect(doc.querySelector('img')).toBeNull();
    expect(doc.querySelector('.ph-ico').textContent).toBe('📷');
  });

  it('data-gone="figure"：移除最近的 <figure>（連同圖說）', () => {
    doc.body.innerHTML =
      '<div class="sc-media"><figure><button><img src="x.jpg" data-gone="figure"></button><figcaption>cap</figcaption></figure></div>';
    installImgFallback(doc);
    fail(doc.querySelector('img'));
    expect(doc.querySelector('figure')).toBeNull();
    expect(doc.querySelector('.sc-media')).not.toBeNull();
  });

  it('沒標 data-gone 的圖、載入成功的圖都不動', () => {
    doc.body.innerHTML = '<img id="a" src="a.jpg"><img id="b" src="b.jpg" data-gone>';
    installImgFallback(doc);
    fail(doc.getElementById('a'));
    doc.getElementById('b').dispatchEvent(new Event('load'));
    expect(doc.getElementById('a')).not.toBeNull();
    expect(doc.getElementById('b')).not.toBeNull();
  });

  it('之後才用 innerHTML 插入的圖也接得到（手機 App 圖示、隱藏成就）', () => {
    installImgFallback(doc);
    doc.body.innerHTML = '<div id="v"></div>';
    doc.getElementById('v').innerHTML = '<img src="late.jpg" data-gone>';
    fail(doc.querySelector('#v img'));
    expect(doc.querySelector('#v img')).toBeNull();
  });

  it('安裝前就已經失敗的圖（index.html 的載入畫面封面）在安裝時補移除', () => {
    doc.body.innerHTML =
      '<div class="load-art"><img id="loadImg" src="assets/loading.jpg" data-gone></div><img id="ok" src="ok.jpg" data-gone>';
    brokenAlready(doc.getElementById('loadImg'));
    Object.defineProperty(doc.getElementById('ok'), 'complete', { value: false });
    installImgFallback(doc);
    expect(doc.getElementById('loadImg')).toBeNull();
    expect(doc.getElementById('ok')).not.toBeNull();
    expect(doc.querySelector('.load-art')).not.toBeNull();
  });

  it('重複安裝只註冊一次監聽（Game.js 以外的地方再呼叫也安全）', () => {
    const spy = vi.spyOn(doc, 'addEventListener');
    doc.body.innerHTML = '<figure><img src="x.jpg" data-gone="figure"></figure><p>after</p>';
    installImgFallback(doc);
    installImgFallback(doc);
    expect(spy.mock.calls.filter(([type]) => type === 'error')).toHaveLength(1);
    fail(doc.querySelector('img'));
    expect(doc.body.innerHTML).toBe('<p>after</p>');
  });
});
