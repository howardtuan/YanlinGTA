import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { spawnWorldCones } from '../../src/world/WorldProps.js';

describe('WorldProps — dynamic world traffic cones', () => {
  it('spawns shared-geometry cone meshes, deduplicates overlapping points, and attaches cone physics props', () => {
    const scene = new THREE.Scene();
    const added = [];
    const physics = {
      ready: true,
      addProp: vi.fn((grp, opt) => {
        const rec = { grp, opt };
        added.push(rec);
        return rec;
      }),
    };

    const cones = spawnWorldCones(scene, physics, [
      [-200.6, 90.2],
      [-200.62, 90.21], // duplicate within 0.2m -> skipped
      [-193.6, 92.4],
      [Number.NaN, 10], // invalid -> skipped
    ]);

    expect(cones.length).toBe(2);
    // three InstancedMeshes (base, body, band) hold every cone: three draw calls however many cones there are
    expect(scene.children.length).toBe(3);
    expect(scene.children.every((o) => o.isInstancedMesh && o.count === 2)).toBe(true);
    expect(physics.addProp).toHaveBeenCalledTimes(2);
    expect(added[0].opt.sound).toBe('cone');
    expect(added[0].opt.parts).toHaveLength(2);
    // each cone's pose is its instance matrix in all three meshes; moving it (as Physics.js does) moves them
    const m = new THREE.Matrix4();
    const body = scene.children.find((o) => o.name === 'worldCones:body');
    body.getMatrixAt(1, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBeCloseTo(-193.6);
    cones[1].grp.position.x += 2;
    cones[1].grp.updateMatrix();
    for (const im of scene.children) {
      im.getMatrixAt(1, m);
      expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBeCloseTo(-191.6);
    }
    expect(scene.children.find((o) => o.name === 'worldCones:band').castShadow).toBe(false);
  });

  it('still places visual cones gracefully when physics is disabled', () => {
    const scene = new THREE.Scene();
    const cones = spawnWorldCones(scene, { ready: false }, [[-190.4, 93.2]]);
    expect(cones.length).toBe(1);
    expect(cones[0].prop).toBeNull();
    expect(scene.children.length).toBe(3);
  });
});
