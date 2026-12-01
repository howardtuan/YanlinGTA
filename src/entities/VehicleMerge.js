// #485 a vehicle's plain parts drawn as a few merged meshes when it is near the camera (src/entities/Vehicles.js).
//
// A vehicle is built from dozens of small meshes (body panels, trim, bolts, lamps: the JAT SL has 140), each its own draw
// call — in the main pass and again in the sun's shadow pass. The vehicle you ride is always near the camera, so this
// was up to a third of a phone's draw calls. Parts that never move inside the vehicle are merged here, at
// construction, into one mesh per rigid frame (the vehicle itself, or one wheel: wheels turn) and per material class
// (standard / clearcoat, front / double sided, shadow: none / tiny / normal). What made the parts of a class look
// different travels with each vertex: colour (vertex colour), roughness and metalness (`surf`) and glow (`emi`), read
// by a small shader patch (vehicleSurface). Nothing changes on screen.
//
// The original parts stay in the tree exactly as built, only moved to a layer no camera draws (NO_DRAW_LAYER), so
// everything that walks, measures or watches them still works: the far copy is baked from them, lodCheck() still notices
// an unmarked part being moved or hidden (and then calls split(), which puts the parts back on screen for good),
// and first-person view (src/entities/FirstPerson.js) shows them again for as long as it hides some of them.
//
// Taken only when every part of a group can be: a single MeshStandardMaterial / MeshPhysicalMaterial without textures,
// opaque, no custom shader, no own depth material / render order / layers / render callbacks, an ordinary geometry
// (position + normal, no morphs, whole draw range), and not lying flush on a part that looks different (see flushPairs).
// Transparent glass, plates and decals stay as they are.
import * as THREE from 'three';
import { tinyCaster } from '../graphics/ShadowFix.js';

// a layer no camera looks at (the main camera sees 0 and the label layer; src/entities/FirstPerson.js uses it too)
export const NO_DRAW_LAYER = 1;
// glow is stored as a fraction of EMI_MAX (Uint16): a lamp's emissive colour x intensity is at most ~2
const EMI_MAX = 4;

// ---- the shader patch: colour / roughness / metalness / glow per vertex ----
// roughness and metalness: the material's value (1 here) times the vertex's; glow: the material's emissive (white x
// EMI_MAX) times the vertex's fraction. A class without glowing parts has no `emi` attribute and draws no glow.
function vehicleSurface(m, glow) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute vec2 surf;\nvarying vec2 vSurf;${glow ? '\nattribute vec3 emi;\nvarying vec3 vEmi;' : ''}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\n\tvSurf = surf;${glow ? '\n\tvEmi = emi;' : ''}`
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec2 vSurf;${glow ? '\nvarying vec3 vEmi;' : ''}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\n\troughnessFactor *= vSurf.x;'
      )
      .replace(
        '#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\n\tmetalnessFactor *= vSurf.y;'
      );
    if (glow)
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vEmi;'
      );
  };
  // the closures above have the same source text with and without glow: tell the two programs apart
  m.customProgramCacheKey = () => (glow ? 'vehicleSurface|glow' : 'vehicleSurface');
  return m;
}

// ---- which parts can merge, and with which ----
// what a vertex carries; everything else of the material must be equal for two parts to share a draw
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
  x && x.isTexture
    ? `texture:${x.uuid}`
    : x && x.isColor
      ? x.getHexString()
      : x && (x.isVector2 || x.isVector3)
        ? x.toArray().join(',')
        : x && typeof x === 'object'
          ? JSON.stringify(x)
          : String(x);
const CLASS = new WeakMap();
function classOf(m) {
  let k = CLASS.get(m);
  if (k === undefined) {
    k = `${m.type}|${Object.keys(m)
      .filter((p) => !PER_VERTEX.has(p) && !p.startsWith('_listeners'))
      .sort()
      .map((p) => `${p}=${val(m[p])}`)
      .join('|')}`;
    CLASS.set(m, k);
  }
  return k;
}
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const hasTexture = (m) => Object.keys(m).some((k) => m[k] && m[k].isTexture);
// the part's look per vertex: [r, g, b] (linear), roughness, metalness, glow [r, g, b]; null when it cannot be stored
function lookOf(o) {
  const m = o.material,
    e = m.emissive.clone().multiplyScalar(m.emissiveIntensity);
  if (Math.max(m.color.r, m.color.g, m.color.b) > 1 || Math.max(e.r, e.g, e.b) > EMI_MAX)
    return null;
  if (m.roughness < 0 || m.roughness > 1 || m.metalness < 0 || m.metalness > 1) return null;
  return {
    c: m.color,
    vc: m.vertexColors ? o.geometry.attributes.color || null : null,
    r: m.roughness,
    mt: m.metalness,
    e,
  };
}
function mergeable(o) {
  if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.isBatchedMesh) return false;
  const m = o.material,
    g = o.geometry;
  if (!m || Array.isArray(m) || !m.isMeshStandardMaterial || m.transparent || hasTexture(m))
    return false;
  if (own(m, 'onBeforeCompile') || own(m, 'customProgramCacheKey') || m.clippingPlanes)
    return false;
  if (o.layers.mask !== 1 || o.renderOrder !== 0 || !o.frustumCulled) return false;
  if (
    o.customDepthMaterial ||
    o.customDistanceMaterial ||
    own(o, 'onBeforeRender') ||
    own(o, 'onAfterRender')
  )
    return false;
  if (!g.attributes.position || !g.attributes.normal || Object.keys(g.morphAttributes).length)
    return false;
  // (geometry groups only matter with an array of materials: one material draws the whole draw range)
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  if (m.vertexColors && g.attributes.color && g.attributes.color.itemSize < 3) return false;
  if (Math.abs(o.matrixWorld.determinant()) < 1e-12) return false;
  return !!lookOf(o);
}

// ---- building the merged geometry ----
// content key of an attribute / a geometry, from the exact bits (builders often make a fresh BoxGeometry per vehicle,
// so the uuid never repeats)
const AKEY = new WeakMap(),
  _f = new Float32Array(1),
  _u = new Uint32Array(_f.buffer);
function attrKey(a) {
  let k = AKEY.get(a);
  if (k) return k;
  let h = 2166136261 >>> 0;
  const arr = a.array;
  if (
    !a.isInterleavedBufferAttribute &&
    (arr instanceof Float32Array || arr instanceof Uint32Array)
  ) {
    const u =
      arr instanceof Uint32Array ? arr : new Uint32Array(arr.buffer, arr.byteOffset, arr.length);
    for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619) >>> 0;
  } else
    for (let i = 0; i < a.count; i++)
      for (let c = 0; c < a.itemSize; c++) {
        _f[0] = a.getComponent(i, c);
        h = Math.imul(h ^ _u[0], 16777619) >>> 0;
      }
  k = `${h.toString(36)}.${a.count}.${a.itemSize}${a.normalized ? 'n' : ''}`;
  AKEY.set(a, k);
  return k;
}
const geoKey = (g) =>
  `${attrKey(g.attributes.position)}/${attrKey(g.attributes.normal)}/${g.index ? attrKey(g.index) : '-'}`;
const unorm16 = (a, n) => {
  const u = new Uint16Array(a.length);
  for (let i = 0; i < a.length; i++) u[i] = Math.round(Math.min(1, Math.max(0, a[i])) * 65535);
  return new THREE.BufferAttribute(u, n, true);
};
// shapes (position / normal / index) and colourings are cached apart: every car of a model shares one shape, each
// colour adds its small colour attributes; a model + colour seen before reuses the whole geometry
const SHAPE = new Map(),
  GEO = new Map();
const _v = new THREE.Vector3(),
  _nm = new THREE.Matrix3();
function shapeOf(parts, rel) {
  let key = '';
  for (let i = 0; i < parts.length; i++)
    key += `${geoKey(parts[i].geometry)}@${rel[i].elements.join(',')};`;
  let s = SHAPE.get(key);
  if (s) return s;
  let nv = 0,
    ni = 0;
  for (const o of parts) {
    const g = o.geometry;
    nv += g.attributes.position.count;
    ni += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(nv * 3),
    nor = new Float32Array(nv * 3),
    idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni),
    counts = [];
  let v0 = 0,
    i0 = 0;
  for (let p = 0; p < parts.length; p++) {
    const g = parts[p].geometry,
      P = g.attributes.position,
      N = g.attributes.normal,
      m = rel[p],
      flip = m.determinant() < 0;
    _nm.getNormalMatrix(m);
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i).applyMatrix4(m);
      pos[(v0 + i) * 3] = _v.x;
      pos[(v0 + i) * 3 + 1] = _v.y;
      pos[(v0 + i) * 3 + 2] = _v.z;
      _v.fromBufferAttribute(N, i).applyMatrix3(_nm).normalize();
      nor[(v0 + i) * 3] = _v.x;
      nor[(v0 + i) * 3 + 1] = _v.y;
      nor[(v0 + i) * 3 + 2] = _v.z;
    }
    // a mirrored part (negative scale) is drawn by three.js with the front face turned: keep the same faces in front
    const n = g.index ? g.index.count : P.count,
      at = g.index ? (k) => g.index.getX(k) : (k) => k;
    for (let k = 0; k < n; k += 3) {
      idx[i0 + k] = v0 + at(k);
      idx[i0 + k + 1] = v0 + at(flip ? k + 2 : k + 1);
      idx[i0 + k + 2] = v0 + at(flip ? k + 1 : k + 2);
    }
    counts.push(P.count);
    v0 += P.count;
    i0 += n;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.computeBoundingSphere();
  s = {
    position: geo.attributes.position,
    normal: new THREE.BufferAttribute(nor, 3),
    index: new THREE.BufferAttribute(idx, 1),
    sphere: geo.boundingSphere,
    counts,
    key,
  };
  SHAPE.set(key, s);
  return s;
}
function geometryOf(parts, rel, looks, glow) {
  const s = shapeOf(parts, rel);
  let key = `${s.key}|${glow}`;
  for (const L of looks)
    key += `|${L.c.r},${L.c.g},${L.c.b},${L.vc ? attrKey(L.vc) : ''},${L.r},${L.mt},${L.e.r},${L.e.g},${L.e.b}`;
  let geo = GEO.get(key);
  if (geo) return geo;
  const nv = s.position.count,
    col = new Float32Array(nv * 3),
    surf = new Float32Array(nv * 2),
    emi = glow ? new Float32Array(nv * 3) : null;
  let v = 0;
  for (let p = 0; p < parts.length; p++) {
    const L = looks[p];
    for (let i = 0; i < s.counts[p]; i++, v++) {
      col[v * 3] = L.c.r * (L.vc ? L.vc.getX(i) : 1);
      col[v * 3 + 1] = L.c.g * (L.vc ? L.vc.getY(i) : 1);
      col[v * 3 + 2] = L.c.b * (L.vc ? L.vc.getZ(i) : 1);
      surf[v * 2] = L.r;
      surf[v * 2 + 1] = L.mt;
      if (emi) {
        emi[v * 3] = L.e.r / EMI_MAX;
        emi[v * 3 + 1] = L.e.g / EMI_MAX;
        emi[v * 3 + 2] = L.e.b / EMI_MAX;
      }
    }
  }
  geo = new THREE.BufferGeometry();
  geo.setIndex(s.index);
  geo.setAttribute('position', s.position);
  geo.setAttribute('normal', s.normal);
  geo.setAttribute('color', unorm16(col, 3));
  geo.setAttribute('surf', unorm16(surf, 2));
  if (emi) geo.setAttribute('emi', unorm16(emi, 3));
  geo.boundingSphere = s.sphere.clone();
  GEO.set(key, geo);
  return geo;
}
// one shared material per class (and glow): a copy of the first part's material with the per-vertex values neutral
const MAT = new Map();
function materialOf(rep, glow) {
  const key = `${classOf(rep)}|${glow}`;
  let m = MAT.get(key);
  if (m) return m;
  m = rep.clone();
  m.name = 'vehicleSurface';
  m.color.setRGB(1, 1, 1);
  m.roughness = 1;
  m.metalness = 1;
  m.emissive.setRGB(glow ? 1 : 0, glow ? 1 : 0, glow ? 1 : 0);
  m.emissiveIntensity = glow ? EMI_MAX : 1;
  m.vertexColors = true;
  vehicleSurface(m, glow);
  MAT.set(key, m);
  return m;
}

// ---- parts set flush on each other ----
// Builders put seams, vents and badges on a panel as a second part in the same plane. Where the two overlap, which one
// shows is decided pixel by pixel by the depth each part's own matrix gives (z-fighting); baked into one mesh the depths
// round differently and the pattern changes (a dark slit on a panel came out thinner). Such a pair, when the two look
// different, stays out of the merge: drawn as before, they fight exactly as before.
const FLUSH = new Map(); // the vehicle's shapes and places -> pairs of mesh indices lying flush on each other
const _a = new THREE.Vector3(),
  _b = new THREE.Vector3(),
  _c = new THREE.Vector3(),
  _n = new THREE.Vector3();
const FLUSH_D = 5e-4, // m apart along the normal at most
  FLUSH_IN = 1e-4; // overlap in the plane by more than this (edges that only touch do not fight)
function flushPairs(meshes, root) {
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(),
    rel = meshes.map((o) => new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
  let sig = '';
  for (let i = 0; i < meshes.length; i++)
    sig += `${geoKey(meshes[i].geometry)}@${rel[i].elements.join(',')};`;
  let pairs = FLUSH.get(sig);
  if (pairs) return pairs;
  pairs = [];
  // every triangle by its plane: normal (one orientation for both faces) to 1/20, distance from the origin to 1 mm
  const buckets = new Map();
  for (let i = 0; i < meshes.length; i++) {
    const g = meshes[i].geometry,
      P = g.attributes.position,
      idx = g.index,
      n = idx ? idx.count : P.count;
    for (let k = 0; k + 2 < n; k += 3) {
      _a.fromBufferAttribute(P, idx ? idx.getX(k) : k).applyMatrix4(rel[i]);
      _b.fromBufferAttribute(P, idx ? idx.getX(k + 1) : k + 1).applyMatrix4(rel[i]);
      _c.fromBufferAttribute(P, idx ? idx.getX(k + 2) : k + 2).applyMatrix4(rel[i]);
      _n.subVectors(_b, _a).cross(_c.clone().sub(_a));
      if (_n.lengthSq() < 1e-16) continue;
      _n.normalize();
      if (
        _n.x < -1e-9 ||
        (Math.abs(_n.x) <= 1e-9 && (_n.y < -1e-9 || (Math.abs(_n.y) <= 1e-9 && _n.z < 0)))
      )
        _n.negate();
      // the triangle in the plane: drop the normal's largest axis
      const ax =
          Math.abs(_n.x) >= Math.abs(_n.y) && Math.abs(_n.x) >= Math.abs(_n.z)
            ? 0
            : Math.abs(_n.y) >= Math.abs(_n.z)
              ? 1
              : 2,
        u = (ax + 1) % 3,
        w = (ax + 2) % 3,
        t = {
          i,
          n: _n.clone(),
          d: _n.dot(_a),
          u0: Math.min(_a.getComponent(u), _b.getComponent(u), _c.getComponent(u)),
          u1: Math.max(_a.getComponent(u), _b.getComponent(u), _c.getComponent(u)),
          w0: Math.min(_a.getComponent(w), _b.getComponent(w), _c.getComponent(w)),
          w1: Math.max(_a.getComponent(w), _b.getComponent(w), _c.getComponent(w)),
        };
      const nk = `${Math.round(t.n.x * 20)},${Math.round(t.n.y * 20)},${Math.round(t.n.z * 20)}`,
        dk = Math.floor(t.d * 1000);
      let l = buckets.get(`${nk}|${dk}`);
      if (!l) buckets.set(`${nk}|${dk}`, (l = { nk, dk, tris: [] }));
      l.tris.push(t);
    }
  }
  const seen = new Set();
  const test = (s, t) => {
    if (s.i === t.i || Math.abs(s.d - t.d) > FLUSH_D || s.n.dot(t.n) < 0.999) return;
    if (
      s.u0 > t.u1 - FLUSH_IN ||
      t.u0 > s.u1 - FLUSH_IN ||
      s.w0 > t.w1 - FLUSH_IN ||
      t.w0 > s.w1 - FLUSH_IN
    )
      return;
    const k = s.i < t.i ? `${s.i},${t.i}` : `${t.i},${s.i}`;
    if (seen.has(k)) return;
    seen.add(k);
    pairs.push(s.i < t.i ? [s.i, t.i] : [t.i, s.i]);
  };
  for (const B of buckets.values()) {
    const L = B.tris,
      next = buckets.get(`${B.nk}|${B.dk + 1}`)?.tris;
    for (let x = 0; x < L.length; x++) {
      for (let y = x + 1; y < L.length; y++) test(L[x], L[y]);
      if (next) for (const t of next) test(L[x], t);
    }
  }
  FLUSH.set(sig, pairs);
  return pairs;
}
// what a mesh looks like on screen, apart from its shape
const lookKey = (o) =>
  [o.material]
    .flat()
    .map(
      (m) =>
        `${classOf(m)}|${m.color?.getHexString()}|${m.roughness}|${m.metalness}|${m.emissive?.getHexString()}|${m.emissiveIntensity}`
    )
    .join('/') +
  (o.geometry.attributes.color && [o.material].flat().some((m) => m.vertexColors)
    ? attrKey(o.geometry.attributes.color)
    : '');

// Merges the near parts of a vehicle (root: its mesh, matrices up to date). parts: the drawn parts that never move
// inside the vehicle (the far copy's `near` list); wheels: the root's wheel nodes, which turn. Returns
// { meshes, parts, split() } — meshes: the merged meshes (already added under their frames), parts: the originals now
// off screen — or null when nothing merged.
export function mergeNearParts(root, parts, wheels) {
  const frameOf = new Map();
  for (const w of wheels) w.traverse((o) => frameOf.set(o, w));
  // everything opaque the camera draws of this vehicle (moving parts too): flush pairs that look different stay out
  const drawn = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.lodFar || [o.material].flat().every((m) => m.transparent)) return;
    for (let p = o; p && p !== root; p = p.parent) if (!p.visible) return;
    drawn.push(o);
  });
  const out = new Set();
  for (const [i, j] of flushPairs(drawn, root))
    if (lookKey(drawn[i]) !== lookKey(drawn[j])) out.add(drawn[i]).add(drawn[j]);
  const groups = new Map();
  for (const o of parts) {
    if (out.has(o) || !mergeable(o)) continue;
    const frame = frameOf.get(o) || root,
      shadow = !o.castShadow ? 0 : tinyCaster(o) ? 1 : 2,
      key = `${frame.id}|${classOf(o.material)}|${shadow}|${o.receiveShadow}`;
    let gr = groups.get(key);
    if (!gr) groups.set(key, (gr = { frame, shadow, receive: o.receiveShadow, parts: [] }));
    gr.parts.push(o);
  }
  const meshes = [],
    taken = [];
  for (const gr of groups.values()) {
    if (gr.parts.length < 2) continue; // one part: nothing to gain
    const inv = new THREE.Matrix4().copy(gr.frame.matrixWorld).invert(),
      rel = gr.parts.map((o) => new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)),
      looks = gr.parts.map(lookOf),
      glow = looks.some((L) => L.e.r > 0 || L.e.g > 0 || L.e.b > 0);
    const mesh = new THREE.Mesh(
      geometryOf(gr.parts, rel, looks, glow),
      materialOf(gr.parts[0].material, glow)
    );
    mesh.name = 'vehicleParts';
    mesh.castShadow = gr.shadow > 0;
    mesh.receiveShadow = gr.receive;
    if (gr.shadow === 1) mesh.userData.tinyCaster = true; // each part was tiny: still skip the shadow below high
    mesh.userData.nearMerged = true;
    gr.frame.add(mesh);
    mesh.updateMatrixWorld();
    meshes.push(mesh);
    for (const o of gr.parts) {
      o.layers.set(NO_DRAW_LAYER);
      taken.push(o);
    }
  }
  if (!meshes.length) return null;
  const M = {
    meshes,
    parts: taken,
    merged: true,
    // on: draw the merged meshes (the parts off screen), off: the parts themselves (first-person view)
    show(on) {
      if (M.merged === on) return;
      M.merged = on;
      for (const m of meshes) m.layers.set(on ? 0 : NO_DRAW_LAYER);
      for (const o of taken) o.layers.set(on ? NO_DRAW_LAYER : 0);
    },
    // for good: the parts back on screen (unless first-person view has them out already), the merged meshes gone
    split() {
      for (const m of meshes) m.removeFromParent();
      if (M.merged) for (const o of taken) o.layers.set(0);
      M.merged = false;
    },
  };
  return M;
}
