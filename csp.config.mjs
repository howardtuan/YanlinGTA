// 全站內容安全政策（Content-Security-Policy，#494）的唯一來源。有三處要跟這裡一致，tests/arch/csp.test.js 會比對：
//  - index.html 的 <meta http-equiv="Content-Security-Policy">：線上站在 GitHub Pages，不能自訂回應標頭，只能靠這個
//  - wiki/build.mjs 產出的每一頁 dist/wiki/**.html（cspMeta()）
//  - docker/nginx.conf 的 Content-Security-Policy 回應標頭（CSP_HEADER）：多一條 frame-ancestors，
//    因為 <meta> 不支援 frame-ancestors（瀏覽器會忽略並在 console 報錯），只能放在標頭
// 改白名單：先改這裡，再照 csp.test.js 的錯誤訊息同步 index.html 與 docker/nginx.conf。
import { createHash } from 'node:crypto';

// Wiki 每頁 <head> 先讀深淺色設定的行內 <script>（避免載入時閃一下），CSP 用這段的雜湊單獨放行
export const WIKI_THEME_SCRIPT =
  "try{const t=localStorage.getItem('yanlinWiki.theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}";

export const scriptHash = (code) =>
  `'sha256-${createHash('sha256').update(code, 'utf8').digest('base64')}'`;

export const CSP_DIRECTIVES = [
  ['default-src', "'self'"],
  // wasm-unsafe-eval：Rapier 物理、自研 WASM 核心、sql.js、pyodide 都要編譯 WebAssembly（JS 的 eval 仍然禁止）
  // www.youtube.com：大禮堂演唱會的 YouTube IFrame API（src/systems/minigames/Concert.js）
  [
    'script-src',
    "'self'",
    "'wasm-unsafe-eval'",
    'https://www.youtube.com',
    scriptHash(WIKI_THEME_SCRIPT),
  ],
  // 介面大量用 style="…" 與程式插入的 <style>；樣式不能執行程式，不另外收緊
  ['style-src', "'self'", "'unsafe-inline'"],
  // data:／blob:：相機 App 的照片、canvas 截圖、CSS 內嵌的 SVG 圖示
  ['img-src', "'self'", 'data:', 'blob:'],
  ['media-src', "'self'", 'blob:'],
  // wss:：線上麻將／網球的 trystero 透過公開 nostr 中繼站交換 WebRTC 連線資訊；
  // 中繼站清單隨 trystero 版本變動（目前約 30 個網域），所以只限定 wss 協定
  ['connect-src', "'self'", 'wss:'],
  // blob:：資管學堂 Python 的背景 Worker（src/systems/minigames/Learn.js）
  ['worker-src', "'self'", 'blob:'],
  // https:：電腦裡的瀏覽器（src/ui/PC.js，iframe 有 sandbox，#487）、YouTube 播放器、標題畫面預告片
  ['frame-src', 'https:'],
  ['object-src', "'none'"],
  ['base-uri', "'self'"],
  ['form-action', "'self'"],
];

export const CSP_POLICY = CSP_DIRECTIVES.map((d) => d.join(' ')).join('; ');
// 只能放在回應標頭的指令：禁止別的網站用 iframe 把遊戲嵌進去（點擊劫持）
export const CSP_HEADER = `${CSP_POLICY}; frame-ancestors 'self'`;
export const cspMeta = () => `<meta http-equiv="Content-Security-Policy" content="${CSP_POLICY}">`;
