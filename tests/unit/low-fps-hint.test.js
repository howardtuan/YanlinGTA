import { describe, it, expect } from 'vitest';
import {
  drsStep,
  drsActive,
  newDrs,
  DRS_WINDOW_MS,
  DRS_UP_HOLD_MS,
  newLowFps,
  lowFpsStep,
  lowFpsReset,
  lowFpsTarget,
  lowFpsPaused,
  resolveQuality,
  HINT_WARM_MS,
  HINT_WINDOW_MS,
  HINT_SLOW_MS,
} from '../../src/core/GameLoop.js';
import { AUTO_TUNING } from '../../src/core/GraphicsConfig.js';
import { DEVICES } from '../../src/core/PerfProfile.js';

const MOB = AUTO_TUNING.mobile,
  DESK = AUTO_TUNING.desktop;

// feed `ms` of frames at a steady frame rate; returns every fps the hint fired with
function run(H, fps, ms, hintFps) {
  const dt = 1000 / fps,
    out = [];
  for (let t = 0; t < ms; t += dt) {
    const r = lowFpsStep(H, dt, hintFps);
    if (r != null) out.push(r);
  }
  return out;
}

describe('resolveQuality (#473): last pick, else the device default', () => {
  it('a level picked by hand wins (it is what the next start remembers)', () => {
    expect(resolveQuality('high', {}, DEVICES.mobile)).toBe('high');
    expect(resolveQuality('ultra', {}, DEVICES.mobile)).toBe('ultra');
    expect(resolveQuality('xlow', {}, DEVICES.desktop)).toBe('xlow');
  });
  it('first start: desktop medium, mobile low', () => {
    expect(resolveQuality(undefined, {}, DEVICES.desktop)).toBe('medium');
    expect(resolveQuality(undefined, {}, DEVICES.mobile)).toBe('low');
  });
  it('an old 自動 save, its autoQ or a bogus value fall back to the device default', () => {
    expect(resolveQuality('auto', { autoQ: 'xlow' }, DEVICES.desktop)).toBe('medium');
    expect(resolveQuality('auto', { autoQ: 'ultra' }, DEVICES.mobile)).toBe('low');
    expect(resolveQuality('full', {}, DEVICES.mobile)).toBe('low');
    expect(resolveQuality(42, {}, DEVICES.desktop)).toBe('medium');
  });
});

describe('lowFpsStep: 12 s in a row under the device threshold', () => {
  it('thresholds: phones 20 fps, desktops 25 fps', () => {
    expect(MOB.hintFps).toBe(20);
    expect(DESK.hintFps).toBe(25);
  });
  it('a phone at 18 fps fires once after warm-up + 12 s, with the streak average', () => {
    const H = newLowFps();
    expect(run(H, 18, HINT_WARM_MS + HINT_SLOW_MS - 500, MOB.hintFps)).toEqual([]);
    const s = run(H, 18, HINT_WINDOW_MS + 200, MOB.hintFps);
    expect(s).toHaveLength(1);
    expect(s[0]).toBeGreaterThan(17);
    expect(s[0]).toBeLessThan(19);
  });
  it('one good window breaks the streak', () => {
    const H = newLowFps();
    run(H, 30, HINT_WARM_MS, MOB.hintFps);
    expect(run(H, 15, HINT_SLOW_MS - HINT_WINDOW_MS, MOB.hintFps)).toEqual([]);
    expect(run(H, 30, HINT_WINDOW_MS, MOB.hintFps)).toEqual([]);
    expect(run(H, 15, HINT_SLOW_MS - HINT_WINDOW_MS, MOB.hintFps)).toEqual([]);
  });
  it('a phone holding 22 fps or a desktop holding 30 never fires', () => {
    expect(run(newLowFps(), 22, 120000, MOB.hintFps)).toEqual([]);
    expect(run(newLowFps(), 30, 120000, DESK.hintFps)).toEqual([]);
    expect(run(newLowFps(), 20, HINT_WARM_MS + HINT_SLOW_MS * 2, DESK.hintFps)).toHaveLength(2);
  });
  it('ignores background-tab frames; reset starts the warm-up again', () => {
    const H = newLowFps();
    expect(lowFpsStep(H, 5000, DESK.hintFps)).toBeNull();
    expect(H.warm).toBe(0);
    run(H, 15, HINT_WARM_MS + HINT_SLOW_MS - 1000, DESK.hintFps);
    lowFpsReset(H);
    expect(H.slowMs).toBe(0);
    expect(run(H, 15, HINT_SLOW_MS, DESK.hintFps)).toEqual([]); // warm-up again first
  });
});

describe('lowFpsTarget: the level to suggest', () => {
  it('one level down inside the recommended box, nothing at 超低', () => {
    expect(lowFpsTarget('low', DEVICES.mobile)).toBe('xlow');
    expect(lowFpsTarget('xlow', DEVICES.mobile)).toBeNull();
    expect(lowFpsTarget('xlow', DEVICES.desktop)).toBeNull();
    expect(lowFpsTarget('medium', DEVICES.desktop)).toBe('low');
    expect(lowFpsTarget('high', DEVICES.desktop)).toBe('medium');
  });
  it('above the box: straight to the highest recommended level', () => {
    expect(lowFpsTarget('ultra', DEVICES.desktop)).toBe('high');
    expect(lowFpsTarget('high', DEVICES.mobile)).toBe('low');
    expect(lowFpsTarget('ultra', DEVICES.mobile)).toBe('low');
    expect(lowFpsTarget('medium', DEVICES.mobile)).toBe('low');
  });
});

describe('lowFpsPaused: normal open-world play only', () => {
  const g = (o = {}) => ({ state: 'play', hud: {}, ...o });
  it('samples in plain play', () => {
    expect(lowFpsPaused(g())).toBe(false);
  });
  it('pauses on the computer, a video, the phone, dialogue, busy UI, mahjong, the film, outside play', () => {
    expect(lowFpsPaused(g({ state: 'title' }))).toBe(true);
    expect(lowFpsPaused(g({ pc: { isOpen: true } }))).toBe(true);
    expect(lowFpsPaused(g({ videoOpen: true }))).toBe(true);
    expect(lowFpsPaused(g({ phone: { open: true } }))).toBe(true);
    expect(lowFpsPaused(g({ hud: { inDialog: true } }))).toBe(true);
    expect(lowFpsPaused(g({ uiBusy: true }))).toBe(true);
    expect(lowFpsPaused(g({ mahjong: { playing: true } }))).toBe(true);
    expect(lowFpsPaused(g({ zzQuest: { film: { active: true } } }))).toBe(true);
  });
});

describe('dynamic resolution (#438)', () => {
  const feed = (D, fps, ms, min = 0.8, cap = 1.25, tune = DESK) => {
    const dt = 1000 / fps,
      out = [];
    for (let t = 0; t < ms; t += dt) {
      const r = drsStep(D, dt, min, cap, tune);
      if (r != null) {
        D.scale = r;
        out.push(r);
      }
    }
    return out;
  };
  it('steps down 0.1 per slow 2 s window to the floor, never below', () => {
    const D = newDrs(1.25);
    feed(D, 60, 3000); // warm-up
    expect(feed(D, 30, DRS_WINDOW_MS * 6)).toEqual([1.15, 1.05, 0.95, 0.85, 0.8]);
  });
  it('creeps back up 0.05 at a time only with headroom, and not right after a change', () => {
    const D = newDrs(1.25);
    feed(D, 60, 3000);
    feed(D, 30, DRS_WINDOW_MS * 2 + 50); // 1.15, 1.05
    expect(D.scale).toBe(1.05);
    D.t = D.sum = D.n = 0; // start the fast frames on a fresh window
    expect(feed(D, 70, DRS_UP_HOLD_MS - 500)).toEqual([]); // held
    const up = feed(D, 70, DRS_UP_HOLD_MS * 3);
    expect(up[0]).toBe(1.1);
    expect(Math.max(...up)).toBeLessThanOrEqual(1.25);
  });
  it('a steady 50 fps on a desktop (between 45 and 57) keeps the scale', () => {
    const D = newDrs(1.25);
    expect(feed(D, 50, 60000)).toEqual([]);
  });
  it('phones use their own 24 / 29 fps thresholds (#458 used the desktop 45 / 57 everywhere)', () => {
    const D = newDrs(1.0);
    expect(feed(D, 30, 60000, 0.8, 1.0, MOB)).toEqual([]); // a phone at its 30 fps cap keeps full sharpness
    expect(feed(D, 26, 60000, 0.8, 1.0, MOB)).toEqual([]); // 26: between the thresholds
    expect(feed(D, 20, DRS_WINDOW_MS * 3 + 50, 0.8, 1.0, MOB)).toEqual([0.9, 0.8]);
    D.t = D.sum = D.n = 0;
    const up = feed(D, 30, DRS_UP_HOLD_MS * 3, 0.8, 1.0, MOB);
    expect(up[0]).toBe(0.85);
    expect(Math.max(...up)).toBeLessThanOrEqual(1.0);
  });
  it('runs only in play, when the level has it and 清晰度倍率 is not fixed by hand or URL', () => {
    const g = (o = {}) => ({
      state: 'play',
      gfx: { dynRes: true },
      settings: {},
      _gfxOpts: { url: {} },
      ...o,
    });
    expect(drsActive(g())).toBe(true);
    expect(drsActive(g({ state: 'title' }))).toBe(false);
    expect(drsActive(g({ gfx: { dynRes: false } }))).toBe(false);
    expect(drsActive(g({ settings: { gfx: { dprCap: 1.1 } } }))).toBe(false);
    expect(drsActive(g({ _gfxOpts: { url: { dprCap: 1 } } }))).toBe(false);
  });
});
