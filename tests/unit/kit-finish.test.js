// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  Interiors,
  Kit,
  MATS,
  ROWT,
  T,
  TEX,
  YHT,
  finishRow,
  paintMeshes,
  setKitMaterialMode,
  sg,
} from '../../src/world/Kit.js';
import {
  configureGpuMem,
  flushShared,
  releaseAtlasSources,
  resetGpuMem,
} from '../../src/graphics/GpuMemLifecycle.js';
import { DEVICES } from '../../src/core/PerfProfile.js';

const fakeContext = () => {
  const ctx = {
    setTransform: vi.fn(),
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    setLineDash: vi.fn(),
    roundRect: vi.fn(),
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    createRadialGradient: () => ({ addColorStop: vi.fn() }),
  };
  const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx);
  return { ctx, spy };
};

const profile = (tier, extra = {}) => ({ ...DEVICES[tier], flags: { texScale: null }, ...extra });
const fakeRenderer = () => ({ initTexture: vi.fn() });

afterEach(() => {
  for (const k in TEX) delete TEX[k];
  for (const k in MATS) delete MATS[k];
  resetGpuMem();
  vi.restoreAllMocks();
});

describe('Kit.js 圖集寬度收斂、跨區共用貼圖快取與立即釋放', () => {
  it('小數量門牌圖集寬度對齊 128px 步進並保持正確 UV 與 ClampToEdge', () => {
    fakeContext();
    const renderer = fakeRenderer();
    configureGpuMem(profile('desktop'), renderer);
    const scene = new THREE.Scene();

    // 2 張 256x64 門牌 -> 單張含 padding 288px，合計 576px -> 對齊 128px 收斂為 640 x 128（非寫死 2048）
    const I1 = new Interiors(scene);
    const k1 = new Kit(I1, 0, 0, 0);
    k1.plane(T.sign('101', '#1f3b73', '#fff', 'r101', 256, 64), 0.9, 0.22, 1, 2, 0);
    k1.plane(T.sign('102', '#1f3b73', '#fff', 'r102', 256, 64), 0.9, 0.22, 3, 2, 0);
    k1.finish(scene);
    const p1 = k1.group.children.find((o) => o.name === 'kit:planes');
    expect(p1).toBeTruthy();
    const tex1 = p1.material.map;
    expect(tex1.userData.gpuW).toBe(640);
    expect(tex1.userData.gpuH).toBe(128);
    expect(tex1.wrapS).toBe(THREE.ClampToEdgeWrapping);
    expect(tex1.wrapT).toBe(THREE.ClampToEdgeWrapping);
    expect([tex1.image.width, tex1.image.height]).toEqual([1, 1]);
    // 兩張 256px 寬貼圖對齊 16px + 16px 邊距，U 座標應落在 [16/640, 272/640] 與 [304/640, 560/640]
    const uv1 = p1.geometry.attributes.uv;
    const uVals = new Set(
      Array.from({ length: uv1.count }, (_, i) => Number(uv1.getX(i).toFixed(6)))
    );
    expect(uVals).toEqual(
      new Set([16 / 640, 272 / 640, 304 / 640, 560 / 640].map((v) => Number(v.toFixed(6))))
    );

    // 2 張更小 64x32 門牌 -> 單張含 padding 96px，合計 192px -> 收斂為 256 x 64
    const I2 = new Interiors(scene);
    const k2 = new Kit(I2, 0, 0, 0);
    k2.plane(T.sign('A', '#000', '#fff', 'tinyA', 64, 32), 0.4, 0.2, 1, 2, 0);
    k2.plane(T.sign('B', '#000', '#fff', 'tinyB', 64, 32), 0.4, 0.2, 2, 2, 0);
    k2.finish(scene);
    const p2 = k2.group.children.find((o) => o.name === 'kit:planes');
    expect(p2.material.map.userData.gpuW).toBe(256);
    expect(p2.material.map.userData.gpuH).toBe(64);
  });

  it('FFDH 跨列與子空間回填、128px NPOT 高度對齊、四邊四角延伸且零重疊', () => {
    const { ctx } = fakeContext();
    configureGpuMem(profile('desktop'), fakeRenderer());
    const scene = new THREE.Scene();
    const I = new Interiors(scene);
    const k = new Kit(I, 0, 0, 0);

    // 4 張 1024x256 招牌（各佔 1056x288，每列右側剩 992x288）＋ 8 張 512x96 招牌（各 544x128，兩兩上下堆疊回填進右側空檔而不另開新列）
    for (let i = 0; i < 4; i++) {
      k.plane(
        sg(`wide_${i}`, 1024, 256, (g) => g.fillRect(0, 0, 1024, 256)),
        4,
        1,
        i * 5,
        3,
        0
      );
    }
    for (let i = 0; i < 8; i++) {
      k.plane(
        sg(`small_${i}`, 512, 96, (g) => g.fillRect(0, 0, 512, 96)),
        2,
        0.5,
        i * 3,
        1,
        0
      );
    }
    finishRow(scene, [k]);
    const mesh = scene.children
      .find((o) => o.name === 'shopRow')
      ?.children.find((o) => o.name === 'row:planes');
    expect(mesh).toBeTruthy();
    const tex = mesh.material.map;
    // 佔寬 1056+544=1600 -> 對齊 128px 为 1664；4 列 288 = 1152px 邏輯高 -> 對齊 128px 應為 1152（遠低於舊版 Next-Fit 的 2048x2048）
    expect(tex.userData.gpuW).toBe(1664);
    expect(tex.userData.gpuH).toBe(1152);
    expect(tex.wrapS).toBe(THREE.ClampToEdgeWrapping);

    // 檢查 12 個貼圖（每個應有 1 本體 + 4 邊 + 4 角 = 9 次 drawImage）且彼此含 16px 邊距矩形零重疊
    expect(ctx.drawImage).toHaveBeenCalledTimes(12 * 9);
    const uv = mesh.geometry.attributes.uv;
    const boxes = [];
    for (let i = 0; i < uv.count; i += 4) {
      let u0 = Infinity,
        u1 = -Infinity,
        v0 = Infinity,
        v1 = -Infinity;
      for (let j = 0; j < 4; j++) {
        u0 = Math.min(u0, uv.getX(i + j));
        u1 = Math.max(u1, uv.getX(i + j));
        v0 = Math.min(v0, uv.getY(i + j));
        v1 = Math.max(v1, uv.getY(i + j));
      }
      boxes.push({
        x0: Math.round(u0 * 1664) - 16,
        x1: Math.round(u1 * 1664) + 16,
        y0: Math.round((1 - v1) * 1152) - 16,
        y1: Math.round((1 - v0) * 1152) + 16,
      });
    }
    for (let a = 0; a < boxes.length; a++) {
      for (let b = a + 1; b < boxes.length; b++) {
        const A = boxes[a],
          B = boxes[b];
        const overlap = A.x0 < B.x1 && A.x1 > B.x0 && A.y0 < B.y1 && A.y1 > B.y0;
        expect(overlap).toBe(false);
      }
    }
  });

  it('超過 2048px 高度時對齊 128px 倍數而非跳至 4096，且非 8 倍數尺寸於 0.375 / 0.75 對齊整數像素', () => {
    const { ctx } = fakeContext();
    configureGpuMem(profile('mobile'), fakeRenderer());
    const scene = new THREE.Scene();
    const I = new Interiors(scene);
    const k = new Kit(I, 0, 0, 0);
    // 5 張 1024x495 (含邊距 1056x528 -> 5 列 2640px -> 對齊 128px 为 2688 -> x0.375 = 1008px 整數)
    for (let i = 0; i < 5; i++) {
      k.plane(
        sg(`odd_${i}`, 1024, 495, (g) => g.fillRect(0, 0, 1024, 495)),
        4,
        2,
        i * 5,
        2,
        0
      );
    }
    finishRow(scene, [k]);
    const tex = scene.children
      .find((o) => o.name === 'shopRow')
      ?.children.find((o) => o.name === 'row:planes')?.material.map;
    // mobile atlasScale = 0.375 -> 1152*0.375 = 432, 2688*0.375 = 1008 (非 1536 翻倍)
    expect(tex.userData.gpuW).toBe(432);
    expect(tex.userData.gpuH).toBe(1008);
    // 檢查最後一次 drawImage 的邏輯尺寸 * 0.375 是否為整數像素
    const mainDraws = ctx.drawImage.mock.calls.filter((c) => c.length === 5);
    for (const [, , , dw, dh] of mainDraws) {
      expect(Number.isInteger(dw * 0.375)).toBe(true);
      expect(Number.isInteger(dh * 0.375)).toBe(true);
    }
  });

  it('跨區共用貼圖（YHT / ROWT）在 buildZones 期間保留不重繪，單店一次性 sg() 中途釋放', () => {
    const { spy } = fakeContext();
    configureGpuMem(profile('mobile'), fakeRenderer());
    const scene = new THREE.Scene();
    const I = new Interiors(scene);

    // 第 1 條街：使用跨街共用貼圖 + 單店招牌
    const k1 = new Kit(I, 0, 0, 0);
    const win1 = YHT.win();
    const alWin1 = ROWT.alWin();
    const shutter1 = ROWT.shutter();
    const shop1 = ROWT.shop('street1_0', '#f4e7cf', '#8a6a44', 300);
    const oneOff1 = sg('oneOffShop1', 128, 64, (g) => g.fillRect(0, 0, 128, 64));
    k1.plane(win1, 1.5, 1.1, 1, 2, 0);
    k1.plane(alWin1, 1.5, 1.1, 3, 2, 0);
    k1.plane(shutter1, 2, 2, 5, 1, 0);
    k1.plane(shop1, 3, 2, 8, 1, 0);
    k1.plane(oneOff1, 2, 0.5, 8, 3, 0);
    finishRow(scene, [k1]);

    // 分區結束（keepReusable: true）：一次性招牌釋放並移出快取，跨街共用貼圖仍完整保留
    const releasedMid = releaseAtlasSources(scene, TEX, { minBatch: 1, keepReusable: true });
    expect(releasedMid).toBe(1);
    expect(oneOff1.image.width).toBe(1);
    expect(TEX.oneOffShop1).toBeUndefined();
    expect(win1.image.width).toBeGreaterThan(1);
    expect(alWin1.image.width).toBeGreaterThan(1);
    expect(shutter1.image.width).toBeGreaterThan(1);
    expect(shop1.image.width).toBeGreaterThan(1);

    // 第 2 條街：複用相同跨街貼圖與同配色的 ROWT.shop（不同 key 前綴），應 0 次重繪
    const ctxCallsBefore = spy.mock.calls.length;
    const k2 = new Kit(I, 20, 0, 0);
    const win2 = YHT.win();
    const alWin2 = ROWT.alWin();
    const shutter2 = ROWT.shutter();
    const shop2 = ROWT.shop('street2_0', '#f4e7cf', '#8a6a44', 300);
    const oneOff2 = sg('oneOffShop2', 128, 64, (g) => g.fillRect(0, 0, 128, 64));
    expect(win2).toBe(win1);
    expect(alWin2).toBe(alWin1);
    expect(shutter2).toBe(shutter1);
    expect(shop2).toBe(shop1);
    k2.plane(win2, 1.5, 1.1, 1, 2, 0);
    k2.plane(alWin2, 1.5, 1.1, 3, 2, 0);
    k2.plane(shutter2, 2, 2, 5, 1, 0);
    k2.plane(shop2, 3, 2, 8, 1, 0);
    k2.plane(oneOff2, 2, 0.5, 8, 3, 0);
    finishRow(scene, [k2]);
    // 第 2 條街只建立 1 張 oneOff2 + 1 張新街屋圖集畫布，共用貼圖 0 重繪
    expect(spy.mock.calls.length - ctxCallsBefore).toBe(2);

    // buildInteriors 結束（keepReusable: false）：未獨立留存於場景的跨街貼圖一併釋放
    const releasedFinal = releaseAtlasSources(scene, TEX);
    expect(releasedFinal).toBe(5);
    expect([win1.image.width, alWin1.image.width, shutter1.image.width, shop1.image.width]).toEqual(
      [1, 1, 1, 1]
    );
    expect(oneOff2.image.width).toBe(1);
  });

  it('packAtlas 在迴圈內建妥單張圖集即當場 uploadAndRelease，避免多張大畫布同時駐留', () => {
    fakeContext();
    const liveSheetCanvases = [];
    const createdSheets = [];
    const renderer = {
      initTexture: vi.fn((tex) => {
        createdSheets.push(tex);
        // 當下之前已經上傳的圖集畫布必須已被縮為 1x1
        for (const prev of createdSheets.slice(0, -1)) {
          expect([prev.image.width, prev.image.height]).toEqual([1, 1]);
        }
        liveSheetCanvases.push(tex.image.width * tex.image.height);
      }),
    };
    // 0.75 texScale desktop: atlasMaxH = 2048 -> 超過 2 張 1024x1024 會拆成多張 sheet
    configureGpuMem(profile('desktop', { texScale: 0.75 }), renderer);
    const scene = new THREE.Scene();
    const I = new Interiors(scene);
    const k = new Kit(I, 0, 0, 0);
    for (let i = 0; i < 4; i++) {
      k.plane(
        sg(`big_${i}`, 1024, 1024, (g) => g.fillRect(0, 0, 1024, 1024)),
        4,
        4,
        i * 5,
        2,
        0
      );
    }
    finishRow(scene, [k]);
    expect(createdSheets.length).toBeGreaterThan(1);
    expect(liveSheetCanvases.every((px) => px > 1)).toBe(true);
    for (const shTex of createdSheets)
      expect([shTex.image.width, shTex.image.height]).toEqual([1, 1]);
  });

  it('保留 T.screenOwn 動態標記，不進圖集且不被 releaseAtlasSources / flushShared 釋放', () => {
    fakeContext();
    configureGpuMem(profile('mobile'), fakeRenderer());
    const scene = new THREE.Scene();
    const I = new Interiors(scene);
    const k = new Kit(I, 0, 0, 0);
    const scr = T.screenOwn();
    expect(scr.userData.dynamic).toBe(true);
    const scrMesh = k.plane(scr, 0.64, 0.34, 1, 1, 0);
    k.plane(T.sign('A', '#111', '#fff', 'sA', 128, 64), 1, 0.5, 2, 1, 0);
    k.plane(T.sign('B', '#222', '#fff', 'sB', 128, 64), 1, 0.5, 4, 1, 0);
    k.finish(scene);

    expect(k.group.children).toContain(scrMesh);
    expect(releaseAtlasSources(scene, TEX)).toBe(2);
    flushShared(scene);
    expect(scr.image.width).toBe(128); // mobile 0.5x of 256 -> kept alive
    expect(scr.userData.canvasReleased).toBeUndefined();
  });

  it('finishRow 依 128 m 地面格分開合併大量的同種表面，少量的仍合成一個網格（#470）', () => {
    fakeContext();
    configureGpuMem(profile('desktop'), fakeRenderer());
    const build = (n) => {
      const scene = new THREE.Scene();
      const I = new Interiors(scene);
      const kits = [0, 500].map((x) => {
        const k = new Kit(I, x, 0, 0);
        for (let i = 0; i < n; i++) k.box(i * 0.03, i * 0.03 + 0.02, 2, 3, 0.5, 1, 'gray');
        return k;
      });
      finishRow(scene, kits);
      return scene.children
        .find((o) => o.name === 'shopRow')
        .children.filter((o) => o.name === 'row:painted');
    };
    // 2 x 1,700 boxes x 12 triangles = 40,800 (over ROW_SPLIT_MIN): one mesh per square, each bounded around its own house
    const split = build(1700);
    expect(split).toHaveLength(2);
    const xs = split.map((m) => m.geometry.boundingSphere.center.x).sort((a, b) => a - b);
    expect(xs[0]).toBeLessThan(100);
    expect(xs[1]).toBeGreaterThan(400);
    expect(split.every((m) => m.geometry.boundingSphere.radius < 60)).toBe(true);
    // 2 x 20 boxes: not worth a second draw
    const small = build(20);
    expect(small).toHaveLength(1);
    expect(small[0].geometry.index.count / 3).toBe(2 * 20 * 12);
  });

  it('paintMeshes 把同種純色表面合成一個頂點色網格，貼圖、會發光的與單獨一種的照舊（#470）', () => {
    const box = () => new THREE.BoxGeometry(1, 1, 1);
    const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });
    const red = new THREE.Mesh(box(), std({ color: '#c0202b' }));
    const gray = new THREE.Mesh(box(), std({ color: '#a9a9a4' }));
    const shiny = new THREE.Mesh(box(), std({ color: '#ffffff', roughness: 0.2 }));
    const tex = new THREE.Mesh(box(), std({ map: new THREE.Texture() }));
    const glow = std({ color: '#888888', emissive: '#ffd49a', emissiveIntensity: 0 });
    glow.userData.glow = 1;
    const lit = new THREE.Mesh(box(), glow);
    for (const m of [red, gray, shiny, tex, lit]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    const out = paintMeshes([red, gray, shiny, tex, lit]);
    expect(out).toHaveLength(4);
    for (const m of [shiny, tex, lit]) expect(out).toContain(m);
    const painted = out.find((m) => m.name === 'zone:painted');
    expect(painted.material.type).toBe('MeshStandardMaterial');
    expect(painted.material.vertexColors).toBe(true);
    expect(painted.material.roughness).toBe(0.85);
    expect(painted.castShadow && painted.receiveShadow).toBe(true);
    const c = painted.geometry.attributes.color,
      n = c.count / 2;
    const want = new THREE.Color('#c0202b');
    expect([c.getX(0), c.getY(0), c.getZ(0)]).toEqual([want.r, want.g, want.b].map(Math.fround));
    const want2 = new THREE.Color('#a9a9a4');
    expect([c.getX(n), c.getY(n), c.getZ(n)]).toEqual([want2.r, want2.g, want2.b].map(Math.fround));
  });

  // #484: a shop row's signs on one atlas sheet glow by different amounts (a lit sign 0.3, a neon 0.55, a plain
  // board 0). The intensity used to be part of the merge key, so one sheet became a mesh — and a draw — per
  // intensity (356 row:planes over the city for 42 sheets). It now rides on the vertices.
  describe('finishRow 招牌平面依圖集合併，發光強度改由頂點帶（#484）', () => {
    // one row of two houses: every sign in the same small atlas sheet
    const row = (signs) => {
      fakeContext();
      configureGpuMem(profile('desktop'), fakeRenderer());
      const scene = new THREE.Scene();
      const I = new Interiors(scene);
      const kits = [0, 12].map((x) => new Kit(I, x, 0, 0));
      signs.forEach((o, i) => {
        const k = kits[i % 2];
        k.plane(T.sign(`店${i}`, '#1f3b73', '#fff', `s484-${i}`, 256, 64), 1, 0.25, i, 3, 0, 0, o);
      });
      finishRow(scene, kits);
      const out = scene.children.find((o) => o.name === 'shopRow');
      return { planes: out.children.filter((o) => o.name === 'row:planes') };
    };
    // the per-vertex intensities of a merged mesh, one entry per plane (4 vertices each, all the same)
    const perPlane = (mesh) => {
      const a = mesh.geometry.attributes.emi;
      const out = [];
      for (let i = 0; i < a.count; i += 4) {
        expect([a.getX(i + 1), a.getX(i + 2), a.getX(i + 3)]).toEqual([
          a.getX(i),
          a.getX(i),
          a.getX(i),
        ]);
        out.push(a.getX(i));
      }
      return out.sort((x, y) => x - y);
    };
    // what three.js compiles: the standard / lambert shader through the material's own onBeforeCompile
    const compile = (mat, lib) => {
      const sh = {
        vertexShader: THREE.ShaderLib[lib].vertexShader,
        fragmentShader: THREE.ShaderLib[lib].fragmentShader,
        uniforms: {},
      };
      mat.onBeforeCompile(sh, null);
      return sh;
    };

    it('同一張圖集的不發光、0.3、0.55 招牌合成一個網格，各自的強度在頂點上，材質改為白光 × 1', () => {
      const { planes } = row([{}, { emissive: 0.3 }, { emissive: 0.55 }, { emissive: 0.3 }]);
      expect(planes).toHaveLength(1);
      const [m] = planes;
      expect(perPlane(m)).toEqual([0, 0.3, 0.3, 0.55].map(Math.fround));
      expect(m.material.emissive.getHex()).toBe(0xffffff);
      expect(m.material.emissiveIntensity).toBe(1);
      // the sign's own pixels glow, as before — read once: the map's sample (same texture, same UV) is the glow,
      // so the merged signs fetch no second texture (with an emissiveMap even the plain boards would)
      expect(m.material.emissiveMap).toBeNull();
      const sh = compile(m.material, 'standard');
      expect(sh.vertexShader).toMatch(/attribute float emi;[\s\S]*vEmi = emi;/);
      expect(sh.fragmentShader).toMatch(
        /#include <map_fragment>[\s\S]*#include <emissivemap_fragment>\s*totalEmissiveRadiance \*= sampledDiffuseColor\.rgb \* vEmi;/
      );
      // a program of its own: never shared with a plain MeshStandardMaterial that has no `emi`
      const plain = new THREE.MeshStandardMaterial({ map: m.material.map });
      expect(m.material.customProgramCacheKey()).not.toBe(plain.customProgramCacheKey());
    });

    it('全部不發光的圖集照舊：沒有頂點強度、沒有發光圖', () => {
      const { planes } = row([{}, {}]);
      expect(planes).toHaveLength(1);
      expect(planes[0].geometry.attributes.emi).toBeUndefined();
      expect(planes[0].material.emissive.getHex()).toBe(0);
      expect(planes[0].material.emissiveMap).toBeNull();
    });

    it('雙面的招牌另成一組，組內一樣不依強度拆開；透明的照舊依強度分開（合併會改變重疊透明招牌的前後順序）', () => {
      const { planes } = row([
        {},
        { emissive: 0.3 },
        { transparent: true },
        { transparent: true, emissive: 0.55 },
        { double: true, emissive: 0.15 },
        { double: true },
      ]);
      // three.js draws separate transparent meshes back to front; inside one merged mesh the order is the vertex
      // order, so a nearer see-through sign drawn first hid the one behind it (a round window behind the PAPA FUN
      // astronaut, mobile) — transparent signs keep a mesh per intensity, with the intensity on the material
      expect(planes).toHaveLength(4);
      const opaque = planes.find(
        (m) => !m.material.transparent && m.material.side === THREE.FrontSide
      );
      const twoSided = planes.find((m) => m.material.side === THREE.DoubleSide);
      expect(perPlane(opaque)).toEqual([0, 0.3].map(Math.fround));
      expect(perPlane(twoSided)).toEqual([0, 0.15].map(Math.fround));
      const glass = planes.filter((m) => m.material.transparent);
      expect(glass.map((m) => m.material.emissiveIntensity).sort()).toEqual([0, 0.55]);
      for (const m of glass) expect(m.geometry.attributes.emi).toBeUndefined();
    });

    it('低畫質（Lambert）同樣合併並用頂點強度，天空光的修補照舊串在前面', () => {
      const sky = vi.fn((m) => {
        const prev = m.onBeforeCompile;
        m.onBeforeCompile = (sh, r) => {
          prev.call(m, sh, r);
          sh.fragmentShader = `// sky\n${sh.fragmentShader}`;
        };
        return m;
      });
      setKitMaterialMode('lambert', sky);
      try {
        const { planes } = row([{}, { emissive: 0.3 }, { emissive: 0.55 }]);
        expect(planes).toHaveLength(1);
        expect(planes[0].material.type).toBe('MeshLambertMaterial');
        expect(perPlane(planes[0])).toEqual([0, 0.3, 0.55].map(Math.fround));
        const sh = compile(planes[0].material, 'lambert');
        expect(sh.fragmentShader.startsWith('// sky')).toBe(true);
        expect(sh.fragmentShader).toMatch(
          /#include <emissivemap_fragment>\s*totalEmissiveRadiance \*= sampledDiffuseColor\.rgb \* vEmi;/
        );
      } finally {
        setKitMaterialMode('standard');
      }
    });

    it('發光顏色或發光方式不是「招牌本身發白光」的，維持原本依強度分開（不被併進白光那組）', () => {
      expect(row([{ emissive: 0.3 }, { emissive: 0.3 }, { emissive: 0.3 }]).planes).toHaveLength(1); // control
      // a builder recolouring a sign's glow after k.plane(): it must keep its own colour and intensity
      fakeContext();
      configureGpuMem(profile('desktop'), fakeRenderer());
      const scene = new THREE.Scene();
      const I = new Interiors(scene);
      const k = new Kit(I, 0, 0, 0);
      k.plane(T.sign('白', '#1f3b73', '#fff', 's484-w', 256, 64), 1, 0.25, 0, 3, 0, 0, {
        emissive: 0.3,
      });
      const r = k.plane(T.sign('紅', '#1f3b73', '#fff', 's484-r', 256, 64), 1, 0.25, 2, 3, 0, 0, {
        emissive: 0.3,
      });
      r.material.emissive.set('#ff2020');
      finishRow(scene, [k]);
      const out = scene.children
        .find((o) => o.name === 'shopRow')
        .children.filter((o) => o.name === 'row:planes');
      expect(out).toHaveLength(2);
      const redMesh = out.find((m) => m.material.emissive.getHex() === 0xff2020);
      expect(redMesh).toBeTruthy();
      expect(redMesh.material.emissiveIntensity).toBe(0.3);
      expect(redMesh.geometry.attributes.emi).toBeUndefined();
    });
  });
});
