#!/usr/bin/env node
// #472 experiment: quick A/B micro-benchmark of low / xlow shading shortcuts, switched LIVE in one page so every
// variant sees the same machine, the same warm caches and the same fixed benchmark segment (src/systems/Benchmark.js
// opts.segments / opts.time). Rounds are interleaved (base, A, B, ..., base, A, B, ...) to cancel thermal drift.
//
//   node tools/perf/lowq_ab.mjs --cdp=<port> --serve-host=<tailscale ip> [--quality=low] [--rounds=3]
//     [--time=12] [--segs=day,air] [--variants=base,lam,lamAll,basicUB] [--query=] [--out=<file.json>]
//
// Variants (page side, all revertible):
//   base     the build as it is
//   lam      every remaining MeshStandardMaterial with metalness <= 0.5 and no custom shader -> MeshLambertMaterial
//            (colour / map / alpha / emissive kept, normal / roughness / metalness maps dropped, sky diffuse added back
//            with world.lambertSky as #443 does for walls)
//   lamAll   the same for metallic surfaces too
//   basicUB  scene.overrideMaterial = one MeshBasicMaterial: the floor of what any shading change can save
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
const rounds = +arg('rounds', 3);
const time = +arg('time', 12);
const segs = arg('segs', 'day,air').split(',');
const variants = arg('variants', 'base,lam,lamAll,basicUB').split(',');
const extraQuery = arg('query', '');
const outFile = arg('out', '');
const desktop = argv.includes('--desktop');
if (!CDP) {
  console.error(
    'lowq_ab: --cdp=<port> is required (Chrome from ~/Workspace/scripts/remote-chrome.mjs)'
  );
  process.exit(1);
}
const sleep = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });
const t0 = Date.now();
const say = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s]`, ...a);

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
const hookSrc = fs
  .readFileSync(path.join(HERE, 'page-hook.js'), 'utf8')
  .replaceAll(
    '__BENCH_CFG__',
    JSON.stringify({ seed: 1337, settings: { quality, music: 'off', sfx: 'off' } })
  );

const srv = await startServer({
  root: path.join(ROOT, 'dist'),
  port: 0,
  basePath: '/YanlinGTA/',
  host: serveHost ? '0.0.0.0' : '127.0.0.1',
});
if (serveHost) srv.url = srv.url.replace('//0.0.0.0:', `//${serveHost}:`);
const page = await connectPage(CDP);
const rows = [];
try {
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  if (!desktop) {
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 430,
      height: 932,
      deviceScaleFactor: 3,
      mobile: true,
    });
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await page.send('Emulation.setUserAgentOverride', { userAgent: IPHONE_UA });
  }
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `${hookSrc};(() => { const AC = window.AudioContext || window.webkitAudioContext; if (AC) AC.prototype.resume = function () { return Promise.resolve(); }; })();`,
  });
  const q = `?device=${desktop ? 'desktop' : 'mobile'}${extraQuery ? `&${extraQuery}` : ''}`;
  await page.send('Page.navigate', { url: `${srv.url}${q}` });
  const tN = Date.now();
  for (;;) {
    const st = await page.eval('window.game?.state ?? null').catch(() => null);
    if (st === 'title') break;
    if (Date.now() - tN > 240000) throw new Error('title not reached');
    await sleep(500);
  }
  const gpu = await page.eval('window.__bench.gpuRenderer()');
  const census = await page.eval(LOWQ_HELPER);
  say(`title | GPU ${gpu} | gfx ${await page.eval('JSON.stringify(window.game.gfx)')}`);
  say('census', JSON.stringify(census));
  const runSeg = async (seg) => {
    const ok = await page.eval(`(() => {
      window.__benchDoneResult = null;
      addEventListener('benchdone', (e) => { window.__benchDoneResult = e.detail; }, { once: true });
      return window.game.bench.start(${JSON.stringify(quality)}, { headless: true, segments: [${JSON.stringify(seg)}], time: ${time} });
    })()`);
    if (!ok) throw new Error('bench.start failed');
    for (;;) {
      await sleep(500);
      const s = await page.eval(
        '({ d: Boolean(window.__benchDoneResult), r: Boolean(window.game.bench?.running) })'
      );
      if (s.d) break;
      if (!s.r) throw new Error('bench stopped');
    }
    return page.eval(`(() => { const r = window.game.bench.result, o = r.overall || {};
      return { fps: o.avgFps, low1: o.low1, p50: o.p50, p95: o.p95, renderMs: o.renderAvg, logicMs: o.logicAvg,
        calls: r.calls, tris: r.tris, programs: window.game.renderer.info.programs?.length ?? null }; })()`);
  };
  // warm-up: one pass of every segment with every variant so all shader programs are compiled before measuring
  for (const v of variants) {
    await page.eval(`window.__lowq.set(${JSON.stringify(v)})`);
    for (const s of segs) await runSeg(s);
  }
  say('warm-up done');
  for (let r = 0; r < rounds; r++) {
    for (const v of variants) {
      const swapped = await page.eval(`window.__lowq.set(${JSON.stringify(v)})`);
      for (const s of segs) {
        const row = { round: r, variant: v, seg: s, swapped, ...(await runSeg(s)) };
        rows.push(row);
        say(
          `r${r} ${v.padEnd(8)} ${s.padEnd(5)} ${row.fps?.toFixed(1)} fps  low1 ${row.low1?.toFixed(1)}  p50 ${row.p50?.toFixed(2)}  render ${row.renderMs?.toFixed(2)} ms  progs ${row.programs}  calls ${row.calls}`
        );
      }
    }
  }
  await page.eval('window.__lowq.set("base")');
  const med = (a) => {
    const s = a.filter(Number.isFinite).sort((x, y) => x - y);
    return s.length ? s[Math.floor(s.length / 2)] : null;
  };
  const summary = [];
  for (const s of segs)
    for (const v of variants) {
      const rr = rows.filter((x) => x.seg === s && x.variant === v);
      summary.push({
        seg: s,
        variant: v,
        fps: med(rr.map((x) => x.fps)),
        low1: med(rr.map((x) => x.low1)),
        p50: med(rr.map((x) => x.p50)),
        renderMs: med(rr.map((x) => x.renderMs)),
        programs: med(rr.map((x) => x.programs)),
        calls: med(rr.map((x) => x.calls)),
        swapped: rr[0]?.swapped,
      });
    }
  console.log('\nmedian of', rounds, 'rounds');
  console.log(
    '| seg | variant | FPS | 1% low | p50 ms | renderMs | programs | calls | swapped meshes |'
  );
  console.log('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const x of summary)
    console.log(
      `| ${x.seg} | ${x.variant} | ${x.fps?.toFixed(1)} | ${x.low1?.toFixed(1)} | ${x.p50?.toFixed(2)} | ${x.renderMs?.toFixed(2)} | ${x.programs} | ${x.calls} | ${x.swapped} |`
    );
  if (outFile)
    fs.writeFileSync(
      outFile,
      `${JSON.stringify({ gpu, quality, census, rows, summary }, null, 2)}\n`
    );
} finally {
  page.close();
  srv.close?.();
}
process.exit(0);
