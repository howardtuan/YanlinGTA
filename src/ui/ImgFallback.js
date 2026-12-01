// 圖片載不到時的退場方式（#494）：CSP 不允許行內事件（onerror="…"），改在 <img> 標上 data-gone，由這裡統一處理。
//   <img data-gone>           載不到就移除這張圖（後面的 emoji、漸層底色會露出來）
//   <img data-gone="figure">  載不到就移除最近的 <figure>（連同圖說）
// error 事件不會冒泡，所以在 document 的捕獲階段監聽；也涵蓋 index.html 裡、模組執行前就已經失敗的圖。

function gone(im) {
  const sel = im.dataset.gone;
  (sel ? im.closest(sel) : im)?.remove();
}

const broken = (im) => im.complete && !im.naturalWidth && !!im.getAttribute('src');

export function installImgFallback(doc = document) {
  if (doc.__imgFallback) return;
  doc.__imgFallback = true;
  doc.addEventListener(
    'error',
    (e) => {
      const im = e.target;
      if (im?.tagName === 'IMG' && im.hasAttribute('data-gone')) gone(im);
    },
    true
  );
  for (const im of doc.querySelectorAll('img[data-gone]')) if (broken(im)) gone(im);
}
