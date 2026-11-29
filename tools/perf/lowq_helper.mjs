// #472 experiment (tools/perf/lowq_ab.mjs, lowq_shots.mjs): page-side helper, evaluated once the title is reached.
// window.__lowq.set(variant) switches the scene's materials live (revertible), window.__lowq.census() counts them.
//   base     as built
//   lam      MeshStandardMaterial (metalness <= 0.5, no custom shader) -> MeshLambertMaterial (+ world.lambertSky)
//   lamAll   the same for metallic surfaces too
//   lamVeh   lamAll plus the car / scooter paint MeshPhysicalMaterial (clearcoat)
//   dedup    no conversion: MeshStandardMaterials with identical parameters share one material (fewer uniform uploads /
//            state changes; same pixels)
//   lamAllDedup  lamAll, with identical sources sharing one Lambert material
//   basicUB  scene.overrideMaterial = one MeshBasicMaterial: the floor of what any shading change can save
export const LOWQ_HELPER = `(() => {
  const g = window.game, scene = g.scene;
  const mute = () => { try { g.audio?.ctx?.suspend(); if (g.audio?.master) g.audio.master.gain.value = 0; } catch (e) {} };
  mute();
  let Lam = null, Basic = null;
  scene.traverse((o) => { const m = o.material; for (const x of Array.isArray(m) ? m : m ? [m] : []) {
    if (x.isMeshLambertMaterial && !Lam) Lam = x.constructor; if (x.isMeshBasicMaterial && !Basic) Basic = x.constructor; } });
  const sky = g.world?.lambertSky || null;
  const BASE_OBC = Object.getPrototypeOf(Lam.prototype).onBeforeCompile;
  const cache = new Map();
  const custom = (m) => m.onBeforeCompile && m.onBeforeCompile.toString() !== BASE_OBC.toString();
  const id = (t) => (t ? t.uuid : '-');
  const c = (x) => (x ? x.getHexString() : '-');
  const mkey = (x) => [x.type, c(x.color), x.roughness, x.metalness, id(x.map), c(x.emissive), x.emissiveIntensity, id(x.emissiveMap),
    id(x.normalMap), id(x.roughnessMap), id(x.metalnessMap), id(x.alphaMap), id(x.aoMap), id(x.lightMap), id(x.envMap), x.envMapIntensity,
    x.transparent, x.opacity, x.side, x.vertexColors, x.alphaTest, x.depthWrite, x.depthTest, x.fog, x.flatShading, x.wireframe,
    x.blending, x.polygonOffset, x.polygonOffsetFactor, x.polygonOffsetUnits, x.colorWrite, x.toneMapped, x.visible,
    x.clearcoat, x.clearcoatRoughness, x.sheen, x.transmission, JSON.stringify(x.userData), x.name].join('|');
  let DEDUP = false;
  const canon = new Map();
  const toLam = (src0) => {
    let src = src0;
    if (DEDUP) { const k = mkey(src0); if (!canon.has(k)) canon.set(k, src0); src = canon.get(k); }
    let m = cache.get(src);
    if (m) return m;
    m = new Lam();
    Object.getPrototypeOf(Lam.prototype).copy.call(m, src);
    m.color.copy(src.color); m.map = src.map; m.alphaMap = src.alphaMap; m.aoMap = src.aoMap; m.aoMapIntensity = src.aoMapIntensity;
    m.lightMap = src.lightMap; m.lightMapIntensity = src.lightMapIntensity;
    m.emissive.copy(src.emissive); m.emissiveMap = src.emissiveMap; m.emissiveIntensity = src.emissiveIntensity;
    m.vertexColors = src.vertexColors; m.fog = src.fog; m.flatShading = src.flatShading; m.wireframe = src.wireframe;
    if (sky) m = sky(m, src.envMapIntensity ?? 1);
    cache.set(src, m);
    return m;
  };
  const swapped = [];
  const revert = () => { for (const [o, m] of swapped) o.material = m; swapped.length = 0; scene.overrideMaterial = null; };
  const dedup = () => {
    const can = new Map();
    scene.traverse((o) => {
      const m = o.material;
      if (!m) return;
      const arr = Array.isArray(m) ? m : [m];
      let hit = false;
      const next = arr.map((x) => {
        if (!x.isMeshStandardMaterial || custom(x)) return x;
        const k = mkey(x);
        if (!can.has(k)) can.set(k, x);
        const y = can.get(k);
        if (y !== x) hit = true;
        return y;
      });
      if (hit) { swapped.push([o, m]); o.material = Array.isArray(m) ? next : next[0]; }
    });
    return can.size;
  };
  const lam = (all, phys = false) => {
    scene.traverse((o) => {
      const m = o.material;
      if (!m) return;
      const arr = Array.isArray(m) ? m : [m];
      let hit = false;
      const next = arr.map((x) => {
        if (!x.isMeshStandardMaterial || (x.isMeshPhysicalMaterial && !phys) || custom(x)) return x;
        if (!all && x.metalness > 0.5) return x;
        hit = true; return toLam(x);
      });
      if (hit) { swapped.push([o, m]); o.material = Array.isArray(m) ? next : next[0]; }
    });
  };
  let ub = null;
  const api = {
    set(v) {
      revert(); mute(); DEDUP = false;
      if (v === 'lam') lam(false);
      else if (v === 'lamAll') lam(true);
      else if (v === 'lamVeh') lam(true, true);
      else if (v === 'dedup') api.dedupKept = dedup();
      else if (v === 'lamAllDedup') { DEDUP = true; lam(true); }
      else if (v === 'basicUB') { ub = ub || new Basic({ color: 0x888888 }); scene.overrideMaterial = ub; }
      return swapped.length;
    },
    census() {
      const mats = new Map(); let meshes = 0;
      scene.traverse((o) => { if (!o.material) return; meshes++;
        for (const x of Array.isArray(o.material) ? o.material : [o.material]) {
          const k = x.type + (x.isMeshStandardMaterial ? (x.metalness > 0.5 ? ':metal' : '') + (custom(x) ? ':custom' : '') : '');
          if (!mats.has(x)) mats.set(x, k);
        } });
      const byType = {}; for (const k of mats.values()) byType[k] = (byType[k] || 0) + 1;
      const keys = new Set(); for (const x of mats.keys()) if (x.isMeshStandardMaterial) keys.add(mkey(x));
      return { meshes, uniqueStandardByParams: keys.size, uniqueMaterials: mats.size, byType, programs: g.renderer.info.programs?.length ?? null };
    },
  };
  window.__lowq = api;
  return api.census();
})()`;
