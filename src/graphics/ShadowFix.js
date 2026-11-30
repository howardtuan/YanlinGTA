// Shadow pass: one depth material per kind of object.
// three.js (r160) draws every shadow caster with the same MeshDepthMaterial. That material's shader
// differs for plain meshes, InstancedMesh (trees, lamps, parked scooters ...) and SkinnedMesh
// (people), and the shadow pass walks the scene in tree order, so it switched between those variants
// thousands of times a frame, re-checking the program each time (getProgram / getParameters showed up
// as a big part of the CPU time of a frame). Giving instanced and skinned casters a depth material of
// their own keeps each variant on its own material, so nothing switches.
// Below high quality, tiny casters (under TINY m across, ~3 texels of the 2048 shadow map: scooter
// mirrors, small parts of people and furniture) skip the shadow pass too: about half of the shadow
// draw calls for shadows nobody can see. They cast again when the quality goes back to high.
import * as THREE from 'three';

const make = () => new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); // same as three's own
const DEPTH = { inst: make(), skin: make() };

// casters whose material needs its own depth variant (alpha-tested leaves ...) keep three's handling
const needsOwn = (m) =>
  (m.alphaTest > 0 && (m.map || m.alphaMap)) ||
  (m.displacementMap && m.displacementScale !== 0) ||
  (m.clippingPlanes && m.clippingPlanes.length);

const TINY = 0.15; // bounding-sphere radius (m)
// a caster that skips the shadow pass below high quality. userData.tinyCaster: a figure's small parts merged into one
// skinned mesh (src/entities/BodyMesh.js mergeRigidParts) — each of them was tiny on its own, together they are not
export function tinyCaster(o) {
  if (o.userData.tinyCaster) return true;
  if (o.isInstancedMesh || !o.geometry) return false;
  const g = o.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  return g.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis() < TINY;
}
function tag(o, skipTiny) {
  if (!o.isMesh) return;
  if (o.userData.tinyShadow) {
    if (!skipTiny) {
      o.castShadow = true;
      o.userData.tinyShadow = false;
    }
    return;
  }
  if (!o.castShadow) return;
  if (skipTiny && tinyCaster(o)) {
    o.castShadow = false;
    o.userData.tinyShadow = true;
    return;
  }
  if (o.customDepthMaterial || !(o.isInstancedMesh || o.isSkinnedMesh)) return;
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  if (mats.some((m) => m && needsOwn(m))) return;
  o.customDepthMaterial = o.isSkinnedMesh ? DEPTH.skin : DEPTH.inst;
}

// tags the scene now and again every `everyMs` (people and vehicles appear while you play);
// skipTiny(): whether tiny casters should skip the shadow pass right now
//
// Skinned bodies and the half-rate shadow map (#473 reopened: 彥霖 trailing his own body on medium).
// three.js (r160) refreshes a skeleton's bone matrices at most once per info.render.frame (WebGLObjects.update).
// WebGLRenderer.render() culls the scene (skeleton.update for frame F), then does frame++ and draws the shadow map,
// which calls objects.update again under F + 1. The next render() starts with F + 1 as well, so its skinned meshes
// count as already updated and keep last frame's bones, unless the shadow map is drawn again on that frame (it
// refreshes them before the colour pass). With shadowRate 2 (shadow map every other frame) and exactly one render()
// per frame (postFx 'off': no composer passes in between bumping the counter) every second frame showed the
// character's skinned torso, arms and legs one frame behind its rigid head, hands and shoes: a ghost trail while
// moving, on medium only. The shadow pass now uses up its own frame number, so the next render() never shares it.
export function installShadowDepth(renderer, scene, skipTiny = () => false, everyMs = 1000) {
  const sm = renderer.shadowMap,
    render = sm.render.bind(sm),
    info = renderer.info.render;
  let next = 0;
  sm.render = (lights, sc, camera) => {
    const now = performance.now();
    if (now >= next) {
      next = now + everyMs;
      const t = skipTiny();
      scene.traverse((o) => tag(o, t));
    }
    render(lights, sc, camera);
    info.frame++;
  };
}
