import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// #487：npm run dev 的 /__dev/ API（vite.config.js npcDashboardPlugin）會改寫本機的 data/npcs.json 與照片，
// 只能給這台電腦上的 NPC 儀表板用。這裡啟動真的開發伺服器（同一份 vite.config.js），從不同來源打過去。
// 所有 POST 都送 `{}`：通過權限檢查的話會因為格式不對回 400，不會真的寫檔（測完再比對 npcs.json 沒變）。

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NPCS = path.join(ROOT, 'data', 'npcs.json');
const sha = () => crypto.createHash('sha256').update(fs.readFileSync(NPCS)).digest('hex');

// 從「別台電腦」連進來：用本機的區網 IP 當連線來源（Linux 上整段 127/8 都是本機，127.0.0.2 也行）
const lanIp =
  Object.values(os.networkInterfaces())
    .flat()
    .find((a) => a && a.family === 'IPv4' && !a.internal)?.address ||
  (process.platform === 'linux' ? '127.0.0.2' : null);

let server, port, before;
beforeAll(async () => {
  before = sha();
  server = await createServer({
    configFile: path.join(ROOT, 'vite.config.js'),
    root: ROOT,
    logLevel: 'silent',
    server: { port: 0, strictPort: false, host: '0.0.0.0', hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  await server.listen();
  port = server.httpServer.address().port;
}, 30000);
afterAll(async () => {
  await server?.close();
});

// one raw request: { host: connect to, localAddress: source IP, headers }
function send(method, urlPath, { host = '127.0.0.1', localAddress, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host, port, method, path: urlPath, localAddress, headers, agent: false },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(text || 'null') }));
      }
    );
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}
const post = (opts = {}) =>
  send('POST', '/__dev/npcs', {
    ...opts,
    headers: { 'Content-Type': 'text/plain', 'Content-Length': 2, ...opts.headers },
    body: '{}',
  });

describe('#487 /__dev/ API 只接受本機（dev server 存取邊界）', () => {
  it.skipIf(!lanIp)(
    '區網來源偽造 Host: localhost 也會被拒絕（403，ping 回報 local=false）',
    async () => {
      const from = { host: lanIp, localAddress: lanIp, headers: { Host: `localhost:${port}` } };
      expect((await send('GET', '/__dev/ping', from)).json).toEqual({ ok: true, local: false });
      expect((await post(from)).status).toBe(403);
      const from127 = { ...from, headers: { Host: `127.0.0.1:${port}` } };
      expect((await post(from127)).status).toBe(403);
    }
  );

  it('本機瀏覽器裡別的網站跨站送 POST（Origin 不是本機網址）會被拒絕', async () => {
    const evil = { headers: { Origin: 'https://evil.example' } };
    expect((await send('GET', '/__dev/ping', evil)).json).toEqual({ ok: true, local: false });
    expect((await post(evil)).status).toBe(403);
    expect((await post({ headers: { Origin: 'null' } })).status).toBe(403); // 沙盒 iframe、file:// 頁面
  });

  it('DNS rebinding（自己的網域指到 127.0.0.1，Host 與 Origin 都是那個網域）會被拒絕', async () => {
    const rebind = {
      headers: { Host: `evil.example:${port}`, Origin: `http://evil.example:${port}` },
    };
    expect((await post(rebind)).status).toBe(403);
  });

  it('對照組：本機的 NPC 儀表板（同源頁面）和本機 curl 仍可通過權限檢查', async () => {
    expect((await send('GET', '/__dev/ping')).json).toEqual({ ok: true, local: true });
    // 通過檢查後才會檢查格式：{} 回 400「格式不對」，代表沒有被 403 擋下
    expect((await post()).status).toBe(400);
    for (const origin of [
      `http://localhost:${port}`,
      `http://127.0.0.1:${port}`,
      `http://[::1]:${port}`,
    ]) {
      const r = await post({ headers: { Origin: origin } });
      expect(r.status, origin).toBe(400);
    }
  });

  it('整個測試沒有改到 data/npcs.json', () => {
    expect(sha()).toBe(before);
  });
});
