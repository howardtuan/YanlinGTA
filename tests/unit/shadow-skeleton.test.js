import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { WebGLObjects } from 'three/src/renderers/webgl/WebGLObjects.js';
import { installShadowDepth } from '../../src/graphics/ShadowFix.js';

// A stand-in for WebGLRenderer.render() (three r160) with the same order of the steps that matter here: cull the
// scene (objects.update: skeletons refresh at most once per info.render.frame), frame++, then the shadow map, whose
// pass calls objects.update again for every caster — but only when it is due (autoUpdate / needsUpdate).
function fakeRenderer(mesh) {
  const info = { render: { frame: 0 } };
  const objects = WebGLObjects(null, { get: (o, g) => g, update() {} }, { update() {} }, info);
  const shadowMap = {
    enabled: true,
    autoUpdate: false,
    needsUpdate: false,
    render() {
      if (!this.enabled || (!this.autoUpdate && !this.needsUpdate)) return;
      objects.update(mesh);
      this.needsUpdate = false;
    },
  };
  return {
    info,
    shadowMap,
    render(scene) {
      scene.updateMatrixWorld();
      objects.update(mesh);
      info.render.frame++;
      shadowMap.render([], scene, null);
    },
  };
}

function rig() {
  const scene = new THREE.Scene();
  const bone = new THREE.Bone();
  scene.add(bone);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0], 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
  scene.add(mesh);
  scene.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([bone]));
  return { scene, bone, mesh };
}

// x of the bone as the skinned mesh is drawn (boneMatrices = bone.matrixWorld * boneInverse; the inverse is identity)
const drawnX = (mesh) => mesh.skeleton.boneMatrices[12];

describe('skinned bodies with the half-rate shadow map (#473 reopened: medium-quality ghosting)', () => {
  for (const [name, fixed] of [
    ['three.js alone shows the bug', false],
    ['the ShadowFix wrapper fixes it', true],
  ])
    it(name, () => {
      const { scene, bone, mesh } = rig();
      const r = fakeRenderer(mesh);
      if (fixed) installShadowDepth(r, scene);
      const lag = [];
      for (let f = 1; f <= 6; f++) {
        bone.position.x = f; // the character walks on
        r.shadowMap.needsUpdate = f % 2 === 1; // shadowRate 2 (GameLoop.loop)
        r.render(scene);
        lag.push(bone.position.x - drawnX(mesh));
      }
      if (fixed) expect(lag).toEqual([0, 0, 0, 0, 0, 0]);
      else expect(lag).toEqual([0, 1, 0, 1, 0, 1]); // every other frame the body is one step behind
    });

  it('every frame shadows (shadowRate 1) stay right', () => {
    const { scene, bone, mesh } = rig();
    const r = fakeRenderer(mesh);
    installShadowDepth(r, scene);
    r.shadowMap.autoUpdate = true;
    for (let f = 1; f <= 4; f++) {
      bone.position.x = f;
      r.render(scene);
      expect(drawnX(mesh)).toBe(f);
    }
  });
});
