/**
 * LiteMaterials (#472 experiment, low / xlow only): the MeshStandardMaterial / MeshPhysicalMaterial surfaces that are
 * left after #443 (props, furniture, parked and moving vehicles, signs: ~1,500 unique materials on ~7,600 meshes in
 * mobile/low) are drawn with the Lambert shader instead of the full PBR one, as src/world/Kit.js does for the merged
 * building surfaces.
 *
 * The material is converted IN PLACE (its prototype becomes MeshLambertMaterial's, the PBR-only maps are dropped): the
 * game keeps references to many of these materials and changes them at run time (night glow, fades, swapped maps), and
 * the very same object keeps all of that working with no per-frame cost. (A first version made separate Lambert copies
 * that read their source through getters / setters: three.js reads colour / opacity / maps on every draw, and the
 * getters cost ~1 ms of renderMs on a CPU-bound GTX 1060 run, more than the cheaper shader saved.)
 *
 * Only runs when GraphicsConfig materialMode is 'lambert' (the low / xlow presets); medium / high / ultra never call
 * it. Visual cost: no specular highlights or normal maps, metal and car paint lose their sheen / clearcoat (they keep
 * their colour); the sky's diffuse light is added back with world.lambertSky as on the Lambert walls.
 *
 * URL: ?litemat=0 turns it off (A/B against the build as it is), ?litemat=nometal keeps metallic surfaces
 * (metalness > 0.5) and car paint PBR.
 */
import * as THREE from 'three';

const BASE_COMPILE = THREE.Material.prototype.onBeforeCompile;
const BASE_KEY = THREE.Material.prototype.customProgramCacheKey;

export function liteMode(search = '') {
  const v = new URLSearchParams(search).get('litemat');
  if (v == null) return 'all';
  const s = v.trim().toLowerCase();
  if (s === '0' || s === 'off' || s === 'false' || s === 'no') return 'off';
  return s === 'nometal' ? 'nometal' : 'all';
}

// a MeshStandardMaterial / MeshPhysicalMaterial turned into a MeshLambertMaterial, same object
export function toLambertInPlace(m) {
  const k = m.envMapIntensity ?? 1;
  Object.setPrototypeOf(m, THREE.MeshLambertMaterial.prototype);
  m.type = 'MeshLambertMaterial';
  m.isMeshStandardMaterial = false;
  m.isMeshPhysicalMaterial = false;
  m.isMeshLambertMaterial = true;
  delete m.defines; // STANDARD / PHYSICAL
  // Lambert's own fields; the normal / bump maps are dropped (the cheap shader is the point)
  m.normalMap = null;
  m.bumpMap = null;
  m.specularMap = null;
  m.envMap = null;
  m.combine = THREE.MultiplyOperation;
  m.reflectivity = 1;
  m.refractionRatio = 0.98;
  m.userData.liteOf = m.userData.liteOf || 'standard';
  m.needsUpdate = true;
  return k;
}

export function createLiteMaterials({ mode = 'all', lambertSky = null } = {}) {
  const done = new WeakSet(); // materials already looked at (converted or kept)
  const stats = { sources: 0, meshes: 0 };
  const keep = (m) =>
    !m.isMeshStandardMaterial ||
    m.onBeforeCompile !== BASE_COMPILE ||
    m.customProgramCacheKey !== BASE_KEY ||
    (mode === 'nometal' && (m.metalness > 0.5 || m.isMeshPhysicalMaterial));
  function lite(m) {
    if (done.has(m)) return false;
    done.add(m);
    if (keep(m)) return false;
    const k = toLambertInPlace(m);
    if (lambertSky) lambertSky(m, k);
    stats.sources++;
    return true;
  }
  // every mesh under root: its PBR materials (arrays too) converted; returns how many meshes had a material converted
  // by this pass (meshes sharing an already converted material are not counted again)
  function apply(root) {
    if (mode === 'off' || !root) return 0;
    let n = 0;
    root.traverse((o) => {
      const mat = o.material;
      if (!mat || !(o.isMesh || o.isInstancedMesh || o.isSkinnedMesh)) return;
      let hit = false;
      if (Array.isArray(mat)) {
        for (const x of mat) if (lite(x)) hit = true;
      } else hit = lite(mat);
      if (hit) n++;
    });
    stats.meshes += n;
    return n;
  }
  return { apply, stats, mode };
}
