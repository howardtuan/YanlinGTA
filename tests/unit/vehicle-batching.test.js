// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { tinyCaster } from '../../src/graphics/ShadowFix.js';

// #485: a vehicle's plain parts (body panels, trim, lamps … everything opaque without a texture that never moves inside
// the vehicle) are drawn as a few merged meshes per vehicle instead of one mesh each, and a wheel's parts as one mesh
// per wheel — fewer draws for every vehicle near the camera, most of all the one you ride (JAT SL: 140 parts).
// It must not change the vehicle at all: every model is built twice — merged and as before (mergeParts: false) — put
// into the same pose, and every vertex and triangle the camera would draw is compared: where it is, which way it
// faces, its colour, roughness, metalness and glow, the rest of its material, and how it casts a shadow.

// happy-dom has no 2D canvas: number plates and decals draw on one, so hand out a do-nothing stand-in
const ctx2d = new Proxy(
  {},
  {
    get: (t, k) => {
      if (k in t) return t[k];
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createImageData' || k === 'getImageData')
        return (w, h) => ({ data: new Uint8ClampedArray((w | 0 || 1) * (h | 0 || 1) * 4) });
      if (/^create.*(Gradient|Pattern)$/.test(k)) return () => ({ addColorStop() {} });
      return () => {};
    },
    set: (t, k, v) => ((t[k] = v), true),
  }
);
let V, SV, FirstPerson;
beforeAll(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx2d);
  V = await import('../../src/entities/Vehicles.js');
  SV = await import('../../src/entities/ScooterVariants.js');
  ({ FirstPerson } = await import('../../src/entities/FirstPerson.js'));
});

const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// every model in the game: cars, taxi, supercars, big bikes, the commuter scooter and its six body types with and
// without accessories / liveries (as parked and in traffic), the hero's JAT SL, the NPCs' own bikes, the city bus
function models() {
  const out = [
    ['car', {}],
    ['taxi', {}],
    ...Object.keys(V.SUPERCARS).map((m) => ['car', { model: m }]),
    ...Object.keys(V.BIKES).map((m) => ['scooter', { model: m }]),
    ['scooter', {}],
    ['scooter', { jet: true }],
    ['scooter', { model: 'zmax' }],
    ['scooter', { model: 'daa_gd' }],
    ['scooter', { model: 'daa_zz' }],
    [
      'bus',
      {
        livery: { upper: '#f4f1e8', lower: '#c8102e', stripe: '#1f3b73' },
        route: '5',
        dest: '中原大學',
      },
    ],
  ];
  // body types 0..6, one with accessories (top box, delivery box, helmet) and one without, each with its livery
  const seen = new Set();
  for (let i = 0; i < 4000 && seen.size < 14; i++) {
    const p = SV.pickScooterVariant(i * 7.3, i * 3.1, null),
      k = `${p.type}:${p.acc ? 1 : 0}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(['scooter', { variant: { type: p.type, acc: p.acc, colors: p.colors } }]);
  }
  return out;
}
const name = ([kind, opt]) =>
  `${kind}${opt.model ? `:${opt.model}` : ''}${opt.jet ? ':jet' : ''}${opt.variant ? `:type${opt.variant.type}+${opt.variant.acc}` : ''}`;
// builders also draw plate numbers from Math.random: the same stream for both copies
const seeded = (seed, f) => {
  const r = Math.random;
  Math.random = rng(seed * 31 + 1);
  try {
    return f();
  } finally {
    Math.random = r;
  }
};
const pair = ([kind, opt], seed = 7) => {
  const a = seeded(seed, () => new V.Vehicle(kind, rng(seed), { ...opt, mergeParts: false }));
  const b = seeded(seed, () => new V.Vehicle(kind, rng(seed), { ...opt }));
  return [a, b];
};

// what the main camera draws: meshes visible all the way up, on a layer the camera looks at
const CAM = new THREE.Camera();
const drawn = (v) => {
  const out = [];
  v.mesh.traverse((o) => {
    if (!o.isMesh || !o.layers.test(CAM.layers)) return;
    for (let p = o; p; p = p.parent) if (!p.visible) return;
    out.push(o);
  });
  return out;
};
// the material apart from what a vertex can carry (colour, roughness, metalness, glow): side, clearcoat, flat shading,
// transparency, textures … two parts may only share a draw when all of this is equal
const PER_VERTEX = new Set([
  'uuid',
  'name',
  'version',
  'userData',
  'color',
  'roughness',
  'metalness',
  'emissive',
  'emissiveIntensity',
  'vertexColors',
]);
const val = (x) =>
  x && x.isColor
    ? x.getHexString()
    : x && x.isTexture
      ? 'texture' // decals are drawn afresh for every vehicle (same picture, new texture): only whether there is one
      : x && (x.isVector2 || x.isVector3)
        ? x.toArray().join(',')
        : x;
const matClass = (m) =>
  `${Object.keys(m)
    .filter((k) => !PER_VERTEX.has(k) && !k.startsWith('_listeners') && typeof m[k] !== 'function')
    .sort()
    .map((k) => `${k}=${val(m[k])}`)
    .join('|')}|${m.type}`;
// a vertex's look, read the way the shader does: material value x the per-vertex attribute when there is one
// (color: vertexColors; surf: roughness / metalness factors; emi: glow factor)
function look(m, g, i) {
  const mt = m.material,
    col = mt.vertexColors ? g.attributes.color : null,
    surf = g.attributes.surf,
    emi = g.attributes.emi;
  const c = mt.color.toArray();
  if (col) ((c[0] *= col.getX(i)), (c[1] *= col.getY(i)), (c[2] *= col.getZ(i)));
  const e = mt.emissive ? mt.emissive.toArray().map((x) => x * mt.emissiveIntensity) : [0, 0, 0];
  if (emi) ((e[0] *= emi.getX(i)), (e[1] *= emi.getY(i)), (e[2] *= emi.getZ(i)));
  return [
    ...c,
    mt.roughness * (surf ? surf.getX(i) : 1),
    mt.metalness * (surf ? surf.getY(i) : 1),
    ...e,
  ];
}
const shadowOf = (m) => (!m.castShadow ? 0 : tinyCaster(m) ? 1 : 2);
// every drawn vertex [x, y, z, nx, ny, nz, ...look] and every drawn triangle [centre, front-face normal, ...look of
// its first corner], all in world space; plus the material class and shadow of each, as a string
const _a = new THREE.Vector3(),
  _b = new THREE.Vector3(),
  _c = new THREE.Vector3(),
  _n = new THREE.Vector3(),
  _nm = new THREE.Matrix3();
function points(v) {
  v.mesh.updateMatrixWorld(true);
  const verts = [],
    tris = [];
  for (const m of drawn(v)) {
    const g = m.geometry,
      pos = g.attributes.position,
      nor = g.attributes.normal,
      cls = `${matClass(m.material)}#${shadowOf(m)}#${m.receiveShadow}#${m.renderOrder}`;
    _nm.getNormalMatrix(m.matrixWorld);
    const flip = m.matrixWorld.determinant() < 0;
    for (let i = 0; i < pos.count; i++) {
      _a.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      _n.fromBufferAttribute(nor, i).applyMatrix3(_nm).normalize();
      verts.push({ p: [_a.x, _a.y, _a.z, _n.x, _n.y, _n.z, ...look(m, g, i)], cls });
    }
    const idx = g.index,
      n = idx ? idx.count : pos.count;
    const at = (k) => (idx ? idx.getX(k) : k);
    for (let k = 0; k < n; k += 3) {
      const i0 = at(k),
        i1 = at(k + 1),
        i2 = at(k + 2);
      _a.fromBufferAttribute(pos, i0).applyMatrix4(m.matrixWorld);
      _b.fromBufferAttribute(pos, i1).applyMatrix4(m.matrixWorld);
      _c.fromBufferAttribute(pos, i2).applyMatrix4(m.matrixWorld);
      _n.subVectors(_c, _b).cross(_b.clone().sub(_a));
      if (_n.lengthSq() < 1e-14) continue; // degenerate: draws nothing
      _n.normalize();
      if (flip) _n.negate(); // three.js draws a mirrored mesh with the front face turned (frontFaceCW)
      tris.push({
        p: [
          (_a.x + _b.x + _c.x) / 3,
          (_a.y + _b.y + _c.y) / 3,
          (_a.z + _b.z + _c.z) / 3,
          _n.x,
          _n.y,
          _n.z,
          ...look(m, g, i0),
        ],
        cls,
      });
    }
  }
  return { verts, tris };
}
// every record of a has a twin in b (same place within 0.1 mm, same direction and look within 1e-4, same material class
// and shadow) and the other way round; returns how many have none, with a few examples
function same(a, b) {
  const cell = (x, y, z) => ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) | 0;
  const grid = (recs) => {
    const m = new Map();
    for (const r of recs) {
      const k = cell(Math.round(r.p[0] * 1e3), Math.round(r.p[1] * 1e3), Math.round(r.p[2] * 1e3));
      const l = m.get(k);
      if (l) l.push(r);
      else m.set(k, [r]);
    }
    return m;
  };
  const twin = (r, g) => {
    const x = Math.round(r.p[0] * 1e3),
      y = Math.round(r.p[1] * 1e3),
      z = Math.round(r.p[2] * 1e3);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const l = g.get(cell(x + dx, y + dy, z + dz));
          if (!l) continue;
          next: for (const q of l) {
            if (q.cls !== r.cls) continue;
            for (let i = 0; i < r.p.length; i++)
              if (Math.abs(r.p[i] - q.p[i]) > (i < 3 ? 1e-4 : 1e-4)) continue next;
            return true;
          }
        }
    return false;
  };
  const ga = grid(a),
    gb = grid(b);
  const inA = a.filter((r) => !twin(r, gb)),
    inB = b.filter((r) => !twin(r, ga));
  return { missingInB: inA.length, missingInA: inB.length, eg: [...inA, ...inB].slice(0, 2) };
}
const expectSame = (a, b, what) => {
  const pa = points(a),
    pb = points(b);
  expect(pa.verts.length, what).toBeGreaterThan(0);
  expect(same(pa.verts, pb.verts), `${what} vertices`).toMatchObject({
    missingInB: 0,
    missingInA: 0,
  });
  expect(same(pa.tris, pb.tris), `${what} triangles`).toMatchObject({
    missingInB: 0,
    missingInA: 0,
  });
};
// both driven the same way: speed turns the wheels, steering leans a scooter, a slope pitches the body
const drive = (a, b, speed, steer, dt = 0.1) => {
  for (const v of [a, b]) {
    v.place(12, -30, 0.7);
    v.speed = speed;
    v.steer = steer;
    for (let i = 0; i < 5; i++) v._pose(dt, 0.3, 0, 0.15);
  }
};

describe('#485 載具近景靜態零件合併：外觀完全不變、draw 數大減', () => {
  it('每一款車（汽車、計程車、超跑、重機、各款機車與配件、JAT SL、大B、ZMAX、公車）停著和行駛中（輪子轉、機車傾斜、上坡）畫出來的每個頂點與三角形都和原本相同', () => {
    for (const md of models()) {
      const [a, b] = pair(md);
      for (const v of [a, b]) v.place(3, 4, 0.3);
      expectSame(a, b, `${name(md)} parked`);
      drive(a, b, 8, 0.6);
      expectSame(a, b, `${name(md)} driving`);
      drive(a, b, -3, -1, 0.37);
      expectSame(a, b, `${name(md)} reversing`);
    }
  });

  // parts lying flush on a panel with another look (seams, livery stripes) stay as they were (see the next tests), so
  // the bus keeps most of its draws; textured decals, plates and glass are drawn as before too
  it('近景 draw 數：每款車都不會變多，全部車型合計至少少一半，JAT SL（主角騎的車）降到原本的四分之一以下', () => {
    const counts = {};
    let before = 0,
      after = 0;
    for (const md of models()) {
      const [a, b] = pair(md);
      const na = drawn(a).length,
        nb = drawn(b).length;
      counts[name(md)] = `${na}→${nb}`;
      before += na;
      after += nb;
      expect(nb, name(md)).toBeLessThanOrEqual(na);
    }
    expect(after, JSON.stringify(counts)).toBeLessThanOrEqual(before / 2);
    const [a, b] = pair(['scooter', { jet: true }]);
    expect(drawn(a).length).toBeGreaterThan(100);
    expect(drawn(b).length, JSON.stringify(counts)).toBeLessThanOrEqual(drawn(a).length / 4);
  });

  it('遠近切換（lod）照舊：遠處只畫單一遠景模型，回到近處又和原本相同', () => {
    for (const md of models().slice(0, 12)) {
      const [a, b] = pair(md);
      for (const v of [a, b]) v.place(0, 0, 0);
      a.lod(100);
      b.lod(100);
      expect(
        drawn(b).map((o) => o.userData.lodFar === true),
        name(md)
      ).toEqual(drawn(a).map((o) => o.userData.lodFar === true));
      expectSame(a, b, `${name(md)} far`);
      a.lod(5);
      b.lod(5);
      expectSame(a, b, `${name(md)} near again`);
    }
  });

  it('lodCheck 防呆照舊：沒標記的零件在建好後被移動或藏起來，會改回逐個零件畫（看得到那個變動），並關掉遠景模型', () => {
    for (const md of models().slice(0, 12)) {
      for (const change of ['move', 'hide']) {
        const [a, b] = pair(md);
        for (const v of [a, b]) v.place(0, 0, 0);
        // the same plain part on both, found in the reference by its place in the tree (child indices from the root:
        // merged meshes only ever come after the original children): an opaque untextured part outside the wheels
        const wheelsOf = (v) =>
          new Set(
            (v.mesh.userData.wheels || []).flatMap((w) => {
              const l = [];
              w.traverse((o) => l.push(o));
              return l;
            })
          );
        const wa = wheelsOf(a);
        let pa = null;
        a.mesh.traverse((o) => {
          if (
            !pa &&
            o.isMesh &&
            !o.userData.lodFar &&
            !wa.has(o) &&
            !o.material.transparent &&
            !o.material.map &&
            o.visible
          )
            pa = o;
        });
        const path = [];
        for (let o = pa; o !== a.mesh; o = o.parent) path.unshift(o.parent.children.indexOf(o));
        const pb = path.reduce((o, i) => o.children[i], b.mesh);
        expect(pb, name(md)).toBeTruthy();
        for (const p of [pa, pb])
          if (change === 'move') p.position.y += 0.2;
          else p.visible = false;
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        a.lodCheck();
        b.lodCheck();
        warn.mockRestore();
        a.lod(100);
        b.lod(100); // no far copy any more: stays near
        expect(a.lodFar, `${name(md)}: the reference noticed the change`).toBe(false);
        expect(b.lodFar, name(md)).toBe(false);
        if (change === 'move') for (const p of [pa, pb]) p.updateMatrix();
        expectSame(a, b, `${name(md)} after lodCheck (${change})`);
        expect(
          drawn(b).some((o) => o.userData.lodFar),
          name(md)
        ).toBe(false);
      }
    }
  });

  it('第一人稱：騎機車時把手、儀表、後照鏡照樣藏起來；開車時車身照樣被裁切；離開後恢復合併', () => {
    const fp = () =>
      Object.assign(Object.create(FirstPerson.prototype), {
        g: { player: { ch: { root: new THREE.Group() } }, renderer: {} },
        hidden: null,
      });
    for (const md of [
      ['scooter', { jet: true }],
      ['scooter', {}],
      ['scooter', { model: 'ninja' }],
      ['car', {}],
      ['car', { model: 'lambo' }],
    ]) {
      const [a, b] = pair(md);
      for (const v of [a, b]) v.place(0, 0, 0);
      const before = drawn(b).length;
      const fa = fp(a),
        fb = fp(b);
      fa._hide(a);
      fb._hide(b);
      expectSame(a, b, `${name(md)} first person`);
      if (md[0] === 'scooter') expect(fb.parts.length, name(md)).toBe(fa.parts.length);
      else
        for (const o of drawn(b))
          if (!o.userData.lodFar) expect(o.material.clippingPlanes?.length, name(md)).toBe(5);
      fa._unhide();
      fb._unhide();
      expectSame(a, b, `${name(md)} back to third person`);
      expect(drawn(b).length, name(md)).toBe(before);
    }
  });

  it('一樣的車共用合併後的幾何（同車型同顏色不重複佔記憶體）', () => {
    // the merged meshes (they carry the per-vertex surface attribute): the very same buffers on both
    const geos = (v) =>
      drawn(v)
        .filter((o) => o.geometry.attributes.surf)
        .map((o) => o.geometry.attributes.position);
    for (const [x, y] of [
      [
        new V.Vehicle('car', rng(3), { color: '#2a6' }),
        new V.Vehicle('car', rng(9), { color: '#2a6' }),
      ],
      [
        new V.Vehicle('scooter', rng(3), { jet: true }),
        new V.Vehicle('scooter', rng(4), { jet: true }),
      ],
    ]) {
      expect(geos(x).length).toBeGreaterThan(0);
      expect(geos(y).length).toBe(geos(x).length);
      geos(y).forEach((p, i) => expect(p).toBe(geos(x)[i]));
    }
  });

  it('合併網格的材質：顏色、粗糙度、金屬度、自發光改由頂點屬性帶入 shader', () => {
    const [, b] = pair(['scooter', { jet: true }]);
    const merged = drawn(b).filter((o) => o.geometry.attributes.surf);
    expect(merged.length).toBeGreaterThan(0);
    const glow = merged.find((o) => o.geometry.attributes.emi);
    expect(glow).toBeTruthy();
    for (const m of [merged.find((o) => !o.geometry.attributes.emi), glow]) {
      const mt = m.material,
        sh = {
          uniforms: {},
          vertexShader: '#include <common>\n#include <begin_vertex>',
          fragmentShader:
            '#include <common>\n#include <emissivemap_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>',
        };
      mt.onBeforeCompile(sh, {});
      expect(mt.vertexColors).toBe(true);
      expect(sh.fragmentShader).toContain('roughnessFactor *= vSurf.x');
      expect(sh.fragmentShader).toContain('metalnessFactor *= vSurf.y');
      if (m === glow) expect(sh.fragmentShader).toContain('totalEmissiveRadiance *= vEmi');
      else expect(sh.fragmentShader).not.toContain('vEmi');
      expect(mt.customProgramCacheKey()).not.toBe(
        new THREE.MeshStandardMaterial().customProgramCacheKey()
      );
    }
  });
  it('貼在面板同一平面上、外觀不同的零件（縫線、通風口、標誌）不合併：深度互搶的結果維持原樣；外觀相同的照樣合併', async () => {
    const { mergeNearParts, NO_DRAW_LAYER } = await import('../../src/entities/VehicleMerge.js');
    const mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 });
    const box = (w, h, d, m, x, y, z) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      o.position.set(x, y, z);
      return o;
    };
    const root = new THREE.Group(),
      panel = box(1, 0.6, 0.05, mat('#334'), 0, 0.5, 0),
      slit = box(0.3, 0.04, 0.05, mat('#111'), 0.1, 0.5, 0), // same front face as the panel (z = 0.025)
      twin = box(0.3, 0.04, 0.05, mat('#334'), -0.2, 0.4, 0), // flush too, but looks the same as the panel
      seat = box(0.5, 0.1, 0.4, mat('#222'), 0, 1, -0.3),
      bar = box(0.6, 0.03, 0.03, mat('#222'), 0, 1.2, 0.3);
    root.add(panel, slit, twin, seat, bar);
    root.updateMatrixWorld(true);
    const M = mergeNearParts(root, [panel, slit, twin, seat, bar], []);
    const off = (o) => o.layers.isEnabled(NO_DRAW_LAYER) && !o.layers.isEnabled(0);
    expect(
      off(slit) || off(panel),
      'a flush slit that looks different must stay as it was, and the panel too'
    ).toBe(false);
    expect([seat, bar, twin].every(off), 'the rest is merged').toBe(true);
    expect(M.meshes.length).toBe(1);
  });
});
