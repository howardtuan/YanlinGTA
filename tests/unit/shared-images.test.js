// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';

// #486: 彥霖's wallpaper (assets/pc/yanlin.jpg) is drawn into two canvases (his desktop at home, src/world/Kit.js
// T.screenOwn, and 吱吱's laptop, src/entities/npcs/Zz.js). With the street signs drawn after the title screen the
// boot got fast enough for both to ask for it before the first answer was in, and the browser fetched it twice (206 KB).
// whenImage() keeps one picture per address: every canvas that wants it is called back with the same one.
describe('whenImage: one download per picture, every caller drawn once it has loaded', () => {
  it('two callers of one address share one Image (one request) and are both called back on load, after the call', async () => {
    vi.resetModules();
    const made = [];
    const RealImage = globalThis.Image;
    globalThis.Image = class extends RealImage {
      constructor(...a) {
        super(...a);
        made.push(this);
      }
    };
    try {
      const { whenImage } = await import('../../src/graphics/SharedImages.js');
      const got = [];
      const a = whenImage('assets/pc/test.jpg', (im) => got.push(['a', im]));
      const b = whenImage('assets/pc/test.jpg', (im) => got.push(['b', im]));
      expect(made.length).toBe(1);
      expect(b).toBe(a);
      expect(got).toEqual([]);
      a.dispatchEvent(new Event('load'));
      expect(got.map((x) => x[0])).toEqual(['a', 'b']);
      expect(got.every((x) => x[1] === a)).toBe(true);
      // asked for after it has loaded: still called back, still after the call returns
      Object.defineProperty(a, 'complete', { value: true });
      Object.defineProperty(a, 'naturalWidth', { value: 64 });
      let late = null;
      whenImage('assets/pc/test.jpg', (im) => (late = im));
      expect(late).toBe(null);
      await Promise.resolve();
      expect(late).toBe(a);
      expect(made.length).toBe(1);
      // another address: its own picture
      whenImage('assets/pc/other.jpg', () => {});
      expect(made.length).toBe(2);
    } finally {
      globalThis.Image = RealImage;
    }
  });
});
