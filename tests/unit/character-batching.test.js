// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { tinyCaster } from '../../src/graphics/ShadowFix.js';

// #483: a figure's rigid parts (head, hands, shoes, bag, jacket, hat …) are drawn as part of its skinned body instead of
// a mesh each — fewer draws per person on screen (main pass and sun shadow). It must not change the figure at all:
// these tests build every figure twice from the same look — merged and as before (mergeParts: false) — put both into
// the same pose and compare every vertex the camera would draw: where it is, its colour, roughness and metalness,
// whether it casts a shadow and whether it hides at distance.

// happy-dom has no 2D canvas: prints and logos draw on one, so hand out a do-nothing stand-in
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
let C;
beforeAll(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx2d);
  C = await import('../../src/entities/Character.js');
});

const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const visibleInTree = (o) => {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};
// meshes the renderer would draw for this figure (frustum aside)
const drawn = (ch) => {
  const out = [];
  ch.root.traverse((o) => {
    if (o.isMesh && visibleInTree(o)) out.push(o);
  });
  return out;
};
// every drawn vertex in world space with what decides its look: [x, y, z, r, g, b, rough, metal, shadow, detail]
// shadow: 0 none, 1 only on high quality (src/graphics/ShadowFix.js skips tiny casters below it), 2 always
const _v = new THREE.Vector3();
function points(ch) {
  ch.root.updateMatrixWorld(true);
  const details = new Set(ch.details);
  const pts = [];
  for (const m of drawn(ch)) {
    const g = m.geometry,
      pos = g.attributes.position,
      col = m.material.vertexColors ? g.attributes.color : null,
      surf = g.attributes.surf;
    if (m.isSkinnedMesh) m.skeleton.update();
    const detail = details.has(m) ? 1 : 0;
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i);
      if (m.isSkinnedMesh) m.applyBoneTransform(i, _v);
      _v.applyMatrix4(m.matrixWorld);
      const c = col ? [col.getX(i), col.getY(i), col.getZ(i)] : m.material.color.toArray();
      pts.push([
        _v.x,
        _v.y,
        _v.z,
        c[0],
        c[1],
        c[2],
        surf ? surf.getX(i) : m.material.roughness,
        surf ? surf.getY(i) : m.material.metalness,
        !m.castShadow ? 0 : tinyCaster(m) ? 1 : 2,
        detail,
      ]);
    }
  }
  return pts;
}
// every point of a has a twin in b (same place within 1e-4 m, same look) and the other way round
function sameFigure(a, b) {
  // points on a 1 mm grid (integer hash, collisions only cost a distance check)
  const cell = (x, y, z) => ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) | 0;
  const grid = (pts) => {
    const m = new Map();
    for (const p of pts) {
      const k = cell(Math.round(p[0] * 1e3), Math.round(p[1] * 1e3), Math.round(p[2] * 1e3));
      const l = m.get(k);
      if (l) l.push(p);
      else m.set(k, [p]);
    }
    return m;
  };
  const twin = (p, g) => {
    const x = Math.round(p[0] * 1e3),
      y = Math.round(p[1] * 1e3),
      z = Math.round(p[2] * 1e3);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const l = g.get(cell(x + dx, y + dy, z + dz));
          if (l)
            for (const q of l)
              if (
                Math.abs(p[0] - q[0]) < 1e-4 &&
                Math.abs(p[1] - q[1]) < 1e-4 &&
                Math.abs(p[2] - q[2]) < 1e-4 &&
                Math.abs(p[3] - q[3]) < 1e-5 &&
                Math.abs(p[4] - q[4]) < 1e-5 &&
                Math.abs(p[5] - q[5]) < 1e-5 &&
                Math.abs(p[6] - q[6]) < 1e-5 &&
                Math.abs(p[7] - q[7]) < 1e-5 &&
                p[8] === q[8] &&
                p[9] === q[9]
              )
                return true;
        }
    return false;
  };
  const ga = grid(a),
    gb = grid(b);
  const missingInB = a.filter((p) => !twin(p, gb)),
    missingInA = b.filter((p) => !twin(p, ga));
  return { missingInB: missingInB.length, missingInA: missingInA.length, n: [a.length, b.length] };
}
// the same random rotation on every joint of both figures (any animation or ragdoll pose is some set of these)
function pose(a, b, seed) {
  const r = rng(seed);
  const joints = (ch) => {
    const out = [];
    ch.root.traverse((o) => {
      if (o !== ch.root && !o.isMesh && !o.isSprite) out.push(o);
    });
    return out;
  };
  const ja = joints(a),
    jb = joints(b);
  expect(jb.length).toBe(ja.length);
  ja.forEach((o, i) => {
    const e = [r() - 0.5, r() - 0.5, r() - 0.5];
    o.rotation.set(o.rotation.x + e[0], o.rotation.y + e[1], o.rotation.z + e[2]);
    jb[i].rotation.copy(o.rotation);
  });
}
const pair = (look) => {
  const a = C.createCharacter({ ...look, mergeParts: false });
  const b = C.createCharacter({ ...look });
  a.blinkT = b.blinkT = 99; // no blink in the middle of a comparison
  return [a, b];
};
const looks = () => {
  const r = rng(484);
  return Array.from({ length: 12 }, () => C.randomStudent(r));
};

describe('#483 角色剛體部件併入蒙皮身體：外觀完全不變、draw 數大減', () => {
  it('隨機學生：站姿、走路、騎車、坐、各種手勢，每個看得到的頂點位置與外觀都和原本相同', () => {
    for (const look of looks().slice(0, 6)) {
      const [a, b] = pair(look);
      expect(sameFigure(points(a), points(b))).toMatchObject({ missingInB: 0, missingInA: 0 });
      for (const st of [
        { speed: 1.4 },
        { mode: 'ride' },
        { mode: 'sit' },
        { pose: 'phone' },
        { pose: 'dance' },
        { pose: 'guitar' },
      ]) {
        for (let i = 0; i < 8; i++) {
          a.update(0.05, st);
          b.update(0.05, st);
        }
        expect(sameFigure(points(a), points(b)), JSON.stringify(st)).toMatchObject({
          missingInB: 0,
          missingInA: 0,
        });
      }
    }
  });

  it('任意關節角度（含布偶物理會擺出的姿勢）都一樣', () => {
    for (const [i, look] of looks().slice(0, 6).entries()) {
      const [a, b] = pair(look);
      pose(a, b, 100 + i);
      expect(sameFigure(points(a), points(b))).toMatchObject({ missingInB: 0, missingInA: 0 });
    }
  });

  it('遠距隱藏細節（setDetail(false)）後看得到的東西也一樣；再開回來也一樣', () => {
    for (const look of looks().slice(0, 6)) {
      const [a, b] = pair(look);
      a.setDetail(false);
      b.setDetail(false);
      expect(sameFigure(points(a), points(b))).toMatchObject({ missingInB: 0, missingInA: 0 });
      a.setDetail(true);
      b.setDetail(true);
      expect(sameFigure(points(a), points(b))).toMatchObject({ missingInB: 0, missingInA: 0 });
    }
  });

  it('主角：手指各種手勢、手腕護腕、臉部，任意關節角度都一樣', () => {
    const look = { hero: true, skin: '#e8c3a2', shirt: '#1f3b73', hair: '#111', hairStyle: 'bowl' };
    const [a, b] = pair(look);
    for (const hp of ['peace', 'grip', 'relaxed', 'peace']) {
      a.setHandPose(hp);
      b.setHandPose(hp);
      expect(sameFigure(points(a), points(b)), hp).toMatchObject({ missingInB: 0, missingInA: 0 });
    }
    pose(a, b, 7);
    expect(sameFigure(points(a), points(b))).toMatchObject({ missingInB: 0, missingInA: 0 });
  });

  it('戴帽子、背包、皮衣、眼鏡、印花、迷彩、長髮的人也一樣', () => {
    const base = C.randomStudent(rng(1));
    for (const extra of [
      { hat: { kind: 'cap', color: '#b3202a' } },
      { hat: { kind: 'beanie', color: '#2f3e5c' }, hairStyle: 'long' },
      { bag: '#3d405b', jacket: '#1b1b1d' },
      { glasses: true, glassesStyle: 'browline', hairStyle: 'pony' },
      { print: { kind: 'cycu', color: '#ffffff' } },
      { camo: true, helmet: 'camo', pants: true },
      { polo: true },
    ]) {
      const [a, b] = pair({ ...base, ...extra });
      expect(sameFigure(points(a), points(b)), JSON.stringify(extra)).toMatchObject({
        missingInB: 0,
        missingInA: 0,
      });
      pose(a, b, 3);
      expect(sameFigure(points(a), points(b)), JSON.stringify(extra)).toMatchObject({
        missingInB: 0,
        missingInA: 0,
      });
    }
  });

  it('換裝（restyle）後之前掛上的道具跟到新的頭上；換工作服顏色（recolor）只改衣服', () => {
    const look = C.randomStudent(rng(9));
    const [a, b] = pair(look);
    for (const ch of [a, b]) {
      const cam = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.06, 0.04),
        new THREE.MeshStandardMaterial()
      );
      cam.name = 'camera';
      ch.head.add(cam);
    }
    C.restyle(a, { ...look, camo: true, pants: true, mergeParts: false });
    C.restyle(b, { ...look, camo: true, pants: true });
    for (const ch of [a, b]) {
      expect(ch.head.children.some((o) => o.name === 'camera')).toBe(true);
      ch.blinkT = 99;
    }
    expect(sameFigure(points(a), points(b))).toMatchObject({ missingInB: 0, missingInA: 0 });
    a.bodyMesh.userData.recolor({ shirt: '#c8102e', bottom: '#1c2336' });
    b.bodyMesh.userData.recolor({ shirt: '#c8102e', bottom: '#1c2336' });
    pose(a, b, 11);
    expect(sameFigure(points(a), points(b))).toMatchObject({ missingInB: 0, missingInA: 0 });
  });

  it('眨眼的眼皮照舊是自己的網格（會開關）；draw 數：一般學生近看至少少 60%，投影陰影的只剩身體與無法合併的', () => {
    let before = 0,
      after = 0,
      castersAfter = 0,
      castersBefore = 0;
    for (const look of looks()) {
      const [a, b] = pair(look);
      expect(b.lids.length).toBe(a.lids.length);
      for (const l of b.lids) expect(l.parent?.isObject3D && l.isMesh).toBe(true);
      before += drawn(a).length;
      after += drawn(b).length;
      castersBefore += drawn(a).filter((m) => m.castShadow).length;
      castersAfter += drawn(b).filter((m) => m.castShadow).length;
    }
    expect(after).toBeLessThanOrEqual(before * 0.4);
    expect(castersAfter).toBeLessThanOrEqual(castersBefore * 0.4);
  });

  it('眼皮（skip）不併入：就算合併當下是顯示的也保持自己的網格，眨眼才能開關；不給 skip 就會被併掉（對照組）', async () => {
    const { mergeRigidParts } = await import('../../src/entities/BodyMesh.js');
    const look = C.randomStudent(rng(21));
    const open = () => {
      const ch = C.createCharacter({ ...look, mergeParts: false });
      for (const l of ch.lids) l.visible = true; // caught mid-blink
      return ch;
    };
    const a = open();
    expect(a.lids.length).toBeGreaterThan(0);
    mergeRigidParts({ root: a.root, bodyMesh: a.bodyMesh, details: a.details }, new Set(a.lids));
    for (const l of a.lids) expect(l.parent).toBe(a.head);
    const b = open();
    mergeRigidParts({ root: b.root, bodyMesh: b.bodyMesh, details: b.details });
    for (const l of b.lids) expect(l.parent).toBeNull();
  });

  it('合併後的材質：頂點上的粗糙度與金屬度真的進到著色器（獨立的 program）', () => {
    const [, b] = pair(C.randomStudent(rng(5)));
    const m = b.bodyMesh.material;
    const sh = {
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      uniforms: {},
    };
    m.onBeforeCompile(sh, null);
    expect(sh.vertexShader).toMatch(/attribute vec2 surf;[\s\S]*vSurf = surf;/);
    expect(sh.fragmentShader).toMatch(
      /#include <roughnessmap_fragment>\s*roughnessFactor = vSurf\.x;/
    );
    expect(sh.fragmentShader).toMatch(
      /#include <metalnessmap_fragment>\s*metalnessFactor = vSurf\.y;/
    );
    expect(m.customProgramCacheKey()).not.toBe(
      new THREE.MeshStandardMaterial().customProgramCacheKey()
    );
  });
});
