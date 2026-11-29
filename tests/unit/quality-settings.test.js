// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { loadSettings, saveSettings } from '../../src/systems/AudioSystem.js';
import { resolveQuality } from '../../src/core/GameLoop.js';
import { DEVICES } from '../../src/core/PerfProfile.js';

const KEY = 'cycu-shun-settings-v2';
const start = (device) => {
  const s = loadSettings();
  return resolveQuality(s.quality, s, DEVICES[device]);
};

// #473：沒有「自動」畫質了——第一次依裝置預設，之後記住玩家上次選的檔位
describe('畫質設定記憶（#473）', () => {
  beforeEach(() => localStorage.removeItem(KEY));

  it('新玩家不寫任何檔位：桌機從中、手機從低開始', () => {
    expect(loadSettings().quality).toBeUndefined();
    expect(start('desktop')).toBe('medium');
    expect(start('mobile')).toBe('low');
  });

  it('手動選過的檔位重開後照舊', () => {
    for (const q of ['xlow', 'low', 'medium', 'high', 'ultra']) {
      saveSettings({ ...loadSettings(), quality: q });
      expect(start('desktop')).toBe(q);
      expect(start('mobile')).toBe(q);
    }
  });

  it('舊版 auto、autoQ 與非法值退回裝置預設，autoQ 被清掉', () => {
    localStorage.setItem(KEY, JSON.stringify({ quality: 'auto', autoQ: 'ultra', sfxVol: 0.4 }));
    const s = loadSettings();
    expect(s.quality).toBeUndefined();
    expect(s.autoQ).toBeUndefined();
    expect(s.sfxVol).toBe(0.4);
    expect(start('desktop')).toBe('medium');
    expect(start('mobile')).toBe('low');
    localStorage.setItem(KEY, JSON.stringify({ quality: 'full' }));
    expect(start('mobile')).toBe('low');
    localStorage.setItem(KEY, JSON.stringify({ quality: 3 }));
    expect(start('desktop')).toBe('medium');
  });
});
