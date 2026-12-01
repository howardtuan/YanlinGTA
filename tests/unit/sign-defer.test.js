// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  Interiors,
  Kit,
  MATS,
  TEX,
  finishRow,
  sg,
  ctex,
  stepDeferredAtlas,
  deferredSheets,
  resetDeferredAtlas,
} from '../../src/world/Kit.js';
import {
  configureGpuMem,
  deferDrawing,
  drawPendingCanvases,
  isPending,
  resetGpuMem,
} from '../../src/graphics/GpuMemLifecycle.js';
import { DEVICES } from '../../src/core/PerfProfile.js';

// #486: the street zones build with the shop signs left undrawn; each shop row's atlas sheets are laid out from the
// sizes alone and drawn after the title screen is up, nearest first (stepDeferredAtlas). Once drawn, every sheet must
// hold exactly what the build used to put in it, the planes must use it with the same UVs, and nothing that is shown
// on its own may stay blank.

// a 2D context per canvas that records everything drawn on it; a canvas drawn onto another is written down as the
// record of its own drawing (so "the same picture" means the same drawing, whichever canvas object carried it)
const LOG = new WeakMap();
const sig = (cv) => JSON.stringify(LOG.get(cv) || []);
function recorder() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function () {
    if (!LOG.has(this)) LOG.set(this, []);
    const log = LOG.get(this),
      cv = this;
    if (cv.__ctx) return cv.__ctx;
    const arg = (a) =>
      a instanceof HTMLCanvasElement ? `cv:${sig(a)}` : typeof a === 'number' ? +a.toFixed(4) : a;
    cv.__ctx = new Proxy(
      {},
      {
        get: (t, k) => {
          if (k in t) return t[k];
          if (k === 'measureText') return (s) => ({ width: String(s).length * 10 });
          if (/^create.*(Gradient|Pattern)$/.test(k)) return () => ({ addColorStop() {} });
          if (k === 'canvas') return cv;
          return (...a) => {
            log.push([k, ...a.map(arg)]);
          };
        },
        set: (t, k, v) => {
          log.push(['set', k, v]);
          t[k] = v;
          return true;
        },
      }
    );
    return cv.__ctx;
  });
}
// every sheet that went to the GPU, with its drawing (renderer.initTexture is where three would upload it)
function gpu() {
  const sheets = [];
  return {
    sheets,
    renderer: {
      initTexture: vi.fn((t) => {
        if (t.image instanceof HTMLCanvasElement)
          sheets.push({ t, w: t.image.width, h: t.image.height, log: sig(t.image) });
      }),
    },
  };
}
const profile = (extra = {}) => ({ ...DEVICES.desktop, flags: { texScale: null }, ...extra });
// signs of different sizes and texts, the way the street files draw them
const signDraw = (text, bg, w, h) => (g) => {
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.font = `900 ${Math.round(h * 0.6)}px sans-serif`;
  g.fillStyle = '#fff';
  g.fillText(text, w / 2, h / 2);
};
// a shop row at x0 (several buildings, each with a few signs); returns the kits
function row(I, x0, tag) {
  const kits = [];
  for (let b = 0; b < 4; b++) {
    const k = new Kit(I, x0 + b * 8, 0, 0);
    for (let i = 0; i < 3; i++) {
      const w = 128 + 64 * ((b + i) % 3),
        h = 64 + 32 * (i % 2);
      k.plane(
        sg(`${tag}_${b}_${i}`, w, h, signDraw(`${tag}${b}${i}`, `#${b}${i}3`, w, h)),
        2,
        1,
        i * 2,
        3,
        0
      );
    }
    kits.push(k);
  }
  return kits;
}
// the planes meshes of the scene, in order, with their sheet texture's size and UVs
const planes = (scene) => {
  const out = [];
  scene.traverse((o) => {
    if (o.isMesh && /planes/.test(o.name)) out.push(o);
  });
  return out;
};
const reset = () => {
  for (const k in TEX) delete TEX[k];
  for (const k in MATS) delete MATS[k];
  resetDeferredAtlas();
  resetGpuMem();
};
afterEach(() => {
  reset();
  vi.restoreAllMocks();
});

// builds two rows (one far away) the old way or deferred, then finishes the deferred work; returns what went to the GPU
function build(defer) {
  reset();
  recorder();
  const G = gpu();
  configureGpuMem(profile(), G.renderer);
  const scene = new THREE.Scene();
  const I = new Interiors(scene);
  deferDrawing(defer);
  finishRow(scene, row(I, 0, 'a'));
  drawPendingCanvases(scene); // after a zone (src/core/Game.js afterZone)
  finishRow(scene, row(I, 600, 'b'));
  drawPendingCanvases(scene);
  deferDrawing(false);
  const left = deferredSheets();
  stepDeferredAtlas(scene, { x: 0, y: 0, z: 0 }, { all: true });
  return { scene, G, left };
}

describe('#486 招牌延後繪製：開機只排版、標題畫面後補畫，補畫完的圖集與原本完全相同', () => {
  it('補畫完成後，每張圖集上傳到 GPU 的內容（每張招牌的畫法與位置）、尺寸，以及招牌平面的 UV 都和開機時直接畫一樣', () => {
    const a = build(false),
      b = build(true);
    expect(a.left, 'the old way leaves nothing for later').toBe(0);
    expect(b.left, 'deferred: both rows wait').toBeGreaterThanOrEqual(2);
    expect(b.G.sheets.length).toBe(a.G.sheets.length);
    const key = (s) => `${s.w}x${s.h}|${s.log}`;
    expect(b.G.sheets.map(key).sort()).toEqual(a.G.sheets.map(key).sort());
    // every sheet really has the signs in it (not an empty canvas on both sides)
    for (const s of b.G.sheets) expect(s.log).toContain('drawImage');
    const pa = planes(a.scene),
      pb = planes(b.scene);
    expect(pb.length).toBe(pa.length);
    pa.forEach((m, i) => {
      const n = pb[i];
      expect(n.material.map.userData.standIn, 'stand-in swapped out').toBeFalsy();
      expect([n.material.map.userData.gpuW, n.material.map.userData.gpuH]).toEqual([
        m.material.map.userData.gpuW,
        m.material.map.userData.gpuH,
      ]);
      expect(Array.from(n.geometry.attributes.uv.array)).toEqual(
        Array.from(m.geometry.attributes.uv.array)
      );
      expect(n.material.map.wrapS).toBe(m.material.map.wrapS);
      expect(n.material.map.colorSpace).toBe(m.material.map.colorSpace);
      expect(n.material.map.anisotropy).toBe(m.material.map.anisotropy);
    });
  });

  it('還沒補畫的圖集先用 1 px 的替身貼圖，不上傳大畫布；補畫完換成真的圖集並釋放畫布', () => {
    reset();
    recorder();
    const G = gpu();
    configureGpuMem(profile(), G.renderer);
    const scene = new THREE.Scene();
    const I = new Interiors(scene);
    deferDrawing(true);
    finishRow(scene, row(I, 0, 'c'));
    drawPendingCanvases(scene);
    deferDrawing(false);
    const m = planes(scene)[0];
    expect(m.material.map.userData.standIn).toBe(true);
    expect([m.material.map.image.width, m.material.map.image.height]).toEqual([1, 1]);
    expect(G.sheets.length, 'no sheet uploaded during the build').toBe(0);
    stepDeferredAtlas(scene, { x: 0, y: 0, z: 0 }, { all: true });
    expect(deferredSheets()).toBe(0);
    expect(m.material.map.userData.standIn).toBeFalsy();
    expect(G.sheets.length).toBeGreaterThan(0);
    expect([m.material.map.image.width, m.material.map.image.height], 'canvas released').toEqual([
      1, 1,
    ]);
  });

  // the planes mesh whose sheet sits nearest x (its bounding sphere, in its own frame)
  const planesAt = (scene, x) =>
    planes(scene).find((o) => {
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      return Math.abs(o.geometry.boundingSphere.center.x - x) < 100;
    });
  const deferredRows = (xs) => {
    reset();
    recorder();
    configureGpuMem(profile(), gpu().renderer);
    const scene = new THREE.Scene();
    const I = new Interiors(scene);
    deferDrawing(true);
    xs.forEach((x, i) => finishRow(scene, row(I, x, `r${i}`)));
    drawPendingCanvases(scene);
    deferDrawing(false);
    return scene;
  };

  it('近的先畫：80 m 內有招牌平面的圖集不管預算都當場畫完，遠的等預算；最後全部畫完', () => {
    const scene = deferredRows([900, 0]); // the far row first: nearest-first must reorder
    const near = planesAt(scene, 10),
      far = planesAt(scene, 910);
    expect(near && far && near !== far).toBe(true);
    // no time at all: only what is within 80 m of the focus
    stepDeferredAtlas(scene, { x: 10, y: 0, z: 0 }, { budgetMs: 0 });
    expect(near.material.map.userData.standIn).toBeFalsy();
    expect(far.material.map.userData.standIn).toBe(true);
    // nothing within 80 m of a place between them: still nothing more without time
    stepDeferredAtlas(scene, { x: 450, y: 0, z: 0 }, { budgetMs: 0 });
    expect(far.material.map.userData.standIn).toBe(true);
    // walking up to it
    stepDeferredAtlas(scene, { x: 960, y: 0, z: 0 }, { budgetMs: 0 });
    expect(far.material.map.userData.standIn).toBeFalsy();
    expect(deferredSheets()).toBe(0);
  });

  it('標題畫面：依出生點排順序，但只有相機附近的才當場畫完（相機在遠處的鐘塔時不會一次畫掉出生點旁的整排）', () => {
    const scene = deferredRows([0, 900]);
    const spawnRow = planesAt(scene, 10);
    // camera far from every row, player waiting at the gate next to row 0: nothing is forced without time
    stepDeferredAtlas(
      scene,
      { x: 10, y: 0, z: 0 },
      { view: { x: 450, y: 0, z: 400 }, budgetMs: 0 }
    );
    expect(spawnRow.material.map.userData.standIn).toBe(true);
    // a sign at a time: the row by the gate is finished before anything of the far row is started
    for (let i = 0; i < 200 && spawnRow.material.map.userData.standIn; i++)
      stepDeferredAtlas(
        scene,
        { x: 10, y: 0, z: 0 },
        { view: { x: 450, y: 0, z: 400 }, budgetMs: 1e-9 }
      );
    expect(spawnRow.material.map.userData.standIn).toBeFalsy();
    expect(planesAt(scene, 910).material.map.userData.standIn).toBe(true);
    expect(deferredSheets()).toBeGreaterThan(0);
  });

  it('一排很長的街屋：只有真的在 80 m 內才算近（不能用包圍球：沿街 300 m 的一排，球會包到街外 150 m）', () => {
    reset();
    recorder();
    configureGpuMem(profile(), gpu().renderer);
    const scene = new THREE.Scene();
    const I = new Interiors(scene);
    deferDrawing(true);
    const kits = [];
    for (let b = 0; b < 36; b++) {
      const k = new Kit(I, b * 8, 0, 0);
      k.plane(sg(`long_${b}`, 128, 64, signDraw(`L${b}`, '#246', 128, 64)), 2, 1, 0, 3, 0);
      kits.push(k);
    }
    finishRow(scene, kits);
    drawPendingCanvases(scene);
    deferDrawing(false);
    const m = planesAt(scene, 144);
    // 120 m off the middle of the street, across from it
    stepDeferredAtlas(scene, { x: 144, y: 0, z: 120 }, { budgetMs: 0 });
    expect(m.material.map.userData.standIn, '120 m away: not forced').toBe(true);
    stepDeferredAtlas(scene, { x: 280, y: 0, z: 40 }, { budgetMs: 0 });
    expect(m.material.map.userData.standIn, '40 m from its end: drawn').toBeFalsy();
  });

  it('附近的圖集也有每幀上限（nearCapMs）：不會在一幀裡全部畫完，但每次都有進度，最後畫完', () => {
    const scene = deferredRows([0]);
    const m = planesAt(scene, 10);
    stepDeferredAtlas(scene, { x: 10, y: 0, z: 0 }, { budgetMs: 0, nearCapMs: 1e-9 });
    expect(m.material.map.userData.standIn, 'one call with a tiny cap: not all of it').toBe(true);
    let calls = 1;
    while (m.material.map.userData.standIn && calls < 200) {
      stepDeferredAtlas(scene, { x: 10, y: 0, z: 0 }, { budgetMs: 0, nearCapMs: 1e-9 });
      calls++;
    }
    expect(m.material.map.userData.standIn).toBeFalsy();
    expect(calls).toBeGreaterThan(1);
  });

  it('隱藏群組裡的招牌平面（世界矩陣沒被更新）照樣用真正的位置判斷遠近', () => {
    const scene = deferredRows([0]);
    const m = planesAt(scene, 10);
    // moved 900 m away under a hidden parent: three.js (VisibleMatrices) would not refresh its world matrix, which
    // still says it is near the origin
    const holder = new THREE.Group();
    holder.visible = false;
    holder.position.set(900, 0, 0);
    scene.add(holder);
    holder.add(m);
    stepDeferredAtlas(scene, { x: 910, y: 0, z: 0 }, { budgetMs: 0 });
    expect(m.material.map.userData.standIn, 'near its real place: drawn').toBeFalsy();
  });

  it('單獨顯示的招牌（不只透過圖集）在每區建完就畫好；只在延後圖集裡的才等；建完之後再用 ctex 拿到的會當場畫好', () => {
    reset();
    recorder();
    configureGpuMem(profile(), gpu().renderer);
    const scene = new THREE.Scene();
    const I = new Interiors(scene);
    deferDrawing(true);
    const kits = row(I, 0, 's');
    // one sign also shown on its own: a plain mesh using the texture directly
    const shown = sg('s_0_0', 128, 64, signDraw('s00', '#003', 128, 64));
    scene.add(
      new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shown }))
    );
    // and one made but never used by a sheet (drawn at the zone's end)
    const loose = ctex('loose', 64, 64, signDraw('L', '#111', 64, 64));
    finishRow(scene, kits);
    const onlyInSheet = sg('s_1_1', 1, 1, () => {});
    expect(isPending(shown.image) && isPending(loose.image) && isPending(onlyInSheet.image)).toBe(
      true
    );
    drawPendingCanvases(scene);
    expect(isPending(shown.image), 'shown on its own: drawn now').toBe(false);
    expect(sig(shown.image)).toContain('fillText');
    expect(isPending(loose.image), 'in no deferred sheet: drawn now').toBe(false);
    expect(isPending(onlyInSheet.image), 'only in a deferred sheet: waits').toBe(true);
    deferDrawing(false);
    // asked for again after the build (the same key): drawn on the spot
    const again = sg('s_1_1', 1, 1, () => {});
    expect(again).toBe(onlyInSheet);
    expect(isPending(again.image)).toBe(false);
    expect(sig(again.image)).toContain('fillText');
  });
});
