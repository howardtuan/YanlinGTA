#!/usr/bin/env node
// #472 experiment: before / after screenshots of the low / xlow shading variants of tools/perf/lowq_ab.mjs, taken from
// the same frozen benchmark camera (src/systems/Benchmark.js route) with pedestrians and traffic paused, so the only
// difference between two shots of one spot is the variant.
//
//   node tools/perf/lowq_shots.mjs --cdp=<port> --serve-host=<tailscale ip> [--quality=low] [--variants=base,lam]
//     [--query=] [--out=tools/e2e/out/lowq-shots]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../e2e/serve.mjs';
import { connectPage } from '../e2e/cdp.mjs';
import { LOWQ_HELPER } from './lowq_helper.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const argv = process.argv.slice(2);
const arg = (k, d = '') => {
  const hit = argv.find((s) => s.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : d;
};
const CDP = +arg('cdp', 0);
const serveHost = arg('serve-host', '');
const quality = arg('quality', 'low');
// the base shot is taken again last: it must match the first one (the camera has settled)
const variants = [...arg('variants', 'base,lam').split(','), 'base'];
const extraQuery = arg('query', '');
// --queries=litemat=0;;litemat=nometal : one page load per entry ('' = as built)
const queries = arg('queries', '').split(';');
const outDir = path.resolve(ROOT, arg('out', 'tools/e2e/out/lowq-shots'));
// spots: benchmark segment + fraction of its route
const SPOTS = (arg('spots', '') || 'day:0.03,day:0.2,day:0.36,day:0.62,day:0.85,air:0.5,night:0.2')
  .split(',')
  .map((s) => {
    const [seg, f] = s.split(':');
    return { seg, f: +f };
  });
const sleep = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
const hookSrc = fs
  .readFileSync(path.join(HERE, 'page-hook.js'), 'utf8')
  .replaceAll(
    '__BENCH_CFG__',
    JSON.stringify({ seed: 1337, settings: { quality, music: 'off', sfx: 'off' } })
  );
fs.mkdirSync(outDir, { recursive: true });
const srv = await startServer({
  root: path.join(ROOT, 'dist'),
  port: 0,
  basePath: '/YanlinGTA/',
  host: serveHost ? '0.0.0.0' : '127.0.0.1',
});
if (serveHost) srv.url = srv.url.replace('//0.0.0.0:', `//${serveHost}:`);
const page = await connectPage(CDP);
try {
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 430,
    height: 932,
    deviceScaleFactor: 3,
    mobile: true,
  });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.send('Emulation.setUserAgentOverride', { userAgent: IPHONE_UA });
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `${hookSrc};(() => { const AC = window.AudioContext || window.webkitAudioContext; if (AC) AC.prototype.resume = function () { return Promise.resolve(); }; })();`,
  });
  const shots = [];
  // each query is a fresh page load (reload-time switches such as ?litemat=0), shot from the same frozen spots
  for (const qv of queries) {
    await page.send('Page.navigate', {
      url: `${srv.url}?device=mobile&dynres=0${extraQuery ? `&${extraQuery}` : ''}${qv ? `&${qv}` : ''}`,
    });
    const tN = Date.now();
    for (;;) {
      const st = await page.eval('window.game?.state ?? null').catch(() => null);
      if (st === 'title') break;
      if (Date.now() - tN > 300000) throw new Error('title not reached');
      await sleep(500);
    }
    await page.eval(LOWQ_HELPER);
    for (const [i, sp] of SPOTS.entries()) {
      // a benchmark segment so long the camera stands still, jumped to the spot's fraction of the route
      await page.eval(`(() => {
        const g = window.game;
        if (g.bench.__upd) g.bench.update = g.bench.__upd;
        if (g.bench.running) g.bench.cancel();
        g.bench.start(${JSON.stringify(quality)}, { headless: true, segments: [${JSON.stringify(sp.seg)}], time: 100000 });
        g.bench.t = 3 + ${sp.f} * 100000;
        g.peds && (g.peds.__u = g.peds.__u || g.peds.update, g.peds.update = () => {});
        g.traffic && (g.traffic.__u = g.traffic.__u || g.traffic.update, g.traffic.update = () => {});
      })()`);
      await sleep(+arg('settle', 12000));
      // then the camera is frozen where it stands
      await page.eval(
        '(() => { const b = window.game.bench; b.__upd = b.__upd || b.update; b.update = () => {}; })()'
      );
      for (const v of variants) {
        await page.eval(`window.__lowq.set(${JSON.stringify(v)})`);
        await sleep(2500);
        const { data } = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
        const n = shots.filter((x) => x.spot === sp && x.variant === v && x.query === qv).length;
        const file = `${String(i).padStart(2, '0')}-${sp.seg}-${sp.f}-${qv ? `${qv.replace(/[^a-z0-9]+/gi, '_')}-` : ''}${v}${n ? `-${n + 1}` : ''}.jpg`;
        fs.writeFileSync(path.join(outDir, file), Buffer.from(data, 'base64'));
        shots.push({ spot: sp, query: qv, variant: v, file });
        console.log('shot', file);
      }
      await page.eval('window.__lowq.set("base")');
    }
  }
  fs.writeFileSync(path.join(outDir, 'shots.json'), `${JSON.stringify(shots, null, 2)}\n`);
} finally {
  page.close();
  srv.close?.();
}
process.exit(0);
