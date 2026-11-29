import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createLiteMaterials, liteMode } from '../../src/graphics/LiteMaterials.js';

const mesh = (m) => new THREE.Mesh(new THREE.BoxGeometry(), m);

describe('LiteMaterials (#472 experiment)', () => {
  it('?litemat= picks the mode (default all)', () => {
    expect(liteMode('')).toBe('all');
    expect(liteMode('?litemat=0')).toBe('off');
    expect(liteMode('?litemat=off')).toBe('off');
    expect(liteMode('?litemat=nometal')).toBe('nometal');
    expect(liteMode('?litemat=1')).toBe('all');
  });

  it('turns PBR materials into Lambert in place, keeping colour, map and alpha', () => {
    const tex = new THREE.Texture(),
      nrm = new THREE.Texture();
    const src = new THREE.MeshStandardMaterial({
      color: 0x336699,
      map: tex,
      normalMap: nrm,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
    });
    const root = new THREE.Group();
    const a = mesh(src),
      b = mesh(src);
    root.add(a, b);
    const lite = createLiteMaterials();
    const v = src.version;
    expect(lite.apply(root)).toBe(1); // b shares the material already converted for a
    expect(lite.stats.sources).toBe(1);
    expect(a.material).toBe(src); // same object: the game's references keep working
    expect(src).toBeInstanceOf(THREE.MeshLambertMaterial);
    expect(src.isMeshLambertMaterial).toBe(true);
    expect(src.isMeshStandardMaterial).toBe(false);
    expect(src.type).toBe('MeshLambertMaterial');
    expect(src.defines).toBeUndefined();
    expect(src.color.getHex()).toBe(0x336699);
    expect(src.map).toBe(tex);
    expect(src.normalMap).toBe(null);
    expect(src.transparent).toBe(true);
    expect(src.opacity).toBe(0.5);
    expect(src.side).toBe(THREE.DoubleSide);
    expect(src.version).toBeGreaterThan(v); // program rebuilt
    expect(lite.apply(root)).toBe(0); // a second pass finds nothing new
  });

  it('clones of a converted material are plain Lambert materials', () => {
    const src = new THREE.MeshStandardMaterial({ color: 0x112233, emissive: 0x445566 });
    createLiteMaterials().apply(mesh(src));
    const c = src.clone();
    expect(c).toBeInstanceOf(THREE.MeshLambertMaterial);
    expect(c.color.getHex()).toBe(0x112233);
    expect(c.emissive.getHex()).toBe(0x445566);
  });

  it('adds the sky light through lambertSky with the source envMapIntensity', () => {
    const src = new THREE.MeshStandardMaterial({ envMapIntensity: 0.4 });
    const seen = [];
    createLiteMaterials({ lambertSky: (m, k) => seen.push([m, k]) }).apply(mesh(src));
    expect(seen).toEqual([[src, 0.4]]);
  });

  it('keeps custom shaders and non-PBR materials', () => {
    const custom = new THREE.MeshStandardMaterial();
    custom.onBeforeCompile = () => {};
    const key = new THREE.MeshStandardMaterial();
    key.customProgramCacheKey = () => 'x';
    const basic = new THREE.MeshBasicMaterial();
    const root = new THREE.Group();
    root.add(mesh(custom), mesh(key), mesh(basic));
    expect(createLiteMaterials().apply(root)).toBe(0);
    expect(custom.isMeshStandardMaterial).toBe(true);
  });

  it('nometal keeps metal and car paint PBR; off changes nothing', () => {
    const metal = new THREE.MeshStandardMaterial({ metalness: 0.9 });
    const paint = new THREE.MeshPhysicalMaterial({ clearcoat: 1 });
    const plain = new THREE.MeshStandardMaterial({ metalness: 0.1 });
    const root = new THREE.Group();
    root.add(mesh(metal), mesh(paint), mesh(plain));
    expect(createLiteMaterials({ mode: 'off' }).apply(root)).toBe(0);
    expect(plain.isMeshStandardMaterial).toBe(true);
    expect(createLiteMaterials({ mode: 'nometal' }).apply(root)).toBe(1);
    expect(metal.isMeshStandardMaterial).toBe(true);
    expect(paint.isMeshPhysicalMaterial).toBe(true);
    expect(plain.isMeshLambertMaterial).toBe(true);
  });

  it('all converts car paint too, and material arrays element by element', () => {
    const paint = new THREE.MeshPhysicalMaterial({ clearcoat: 1 }),
      keep = new THREE.MeshBasicMaterial();
    createLiteMaterials().apply(mesh([paint, keep]));
    expect(paint.isMeshLambertMaterial).toBe(true);
    expect(paint.isMeshPhysicalMaterial).toBe(false);
    expect(keep.isMeshBasicMaterial).toBe(true);
  });
});
