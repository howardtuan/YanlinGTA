import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Nano, schema, parse } from '../../src/ui/phone/Nano.js';

function makeChatState(overrides = {}) {
  return {
    c: {
      id: 'zz',
      name: '吱吱',
      sub: '排球少年',
      group: false,
      ...overrides.c,
    },
    msgs: overrides.msgs ?? [{ who: 'zz', text: '哈囉' }],
    session: overrides.session ?? null,
    members: overrides.members ?? ['吱吱'],
  };
}

function stubChrome(languageModel) {
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 Chrome/135.0.0.0 Safari/537.36',
    userAgentData: { brands: [{ brand: 'Google Chrome', version: '135' }] },
  });
  vi.stubGlobal('LanguageModel', languageModel);
}

function makeStreamingSession(chunks) {
  const clone = {
    promptStreaming: vi.fn((_q, { signal }) => ({
      async *[Symbol.asyncIterator]() {
        for (const ch of chunks) {
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          yield ch;
        }
      },
    })),
    destroy: vi.fn(),
  };
  return {
    clone: vi.fn(async () => clone),
    destroy: vi.fn(),
    _clone: clone,
  };
}

describe('Nano.js pure-Node regression tests', () => {
  beforeEach(() => {
    clearTimeout(Nano._stallT);
    Nano.state = 'available';
    Nano.progress = 0;
    Nano.fails = 0;
    Nano.active = 0;
    Nano.langOpt = null;
    Nano.stallUntil = 0;
    Nano._dl = null;
    Nano.listeners = new Set();
  });

  afterEach(() => {
    clearTimeout(Nano._stallT);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('schema()', () => {
    it('builds single-contact schema with maxItems 1 and free string who', () => {
      const s = schema(false, ['吱吱']);
      expect(s.type).toBe('object');
      expect(s.required).toEqual(['replies', 'options']);
      expect(s.properties.replies.minItems).toBe(1);
      expect(s.properties.replies.maxItems).toBe(1);
      expect(s.properties.replies.items.properties.who).toEqual({ type: 'string' });
      expect(s.properties.options.minItems).toBe(2);
      expect(s.properties.options.maxItems).toBe(2);
    });

    it('builds group schema with maxItems 2 and enum of group members', () => {
      const members = ['吱吱', '理查', '霍華德'];
      const s = schema(true, members);
      expect(s.properties.replies.minItems).toBe(1);
      expect(s.properties.replies.maxItems).toBe(2);
      expect(s.properties.replies.items.properties.who).toEqual({
        type: 'string',
        enum: members,
      });
    });
  });

  describe('parse()', () => {
    it('parses valid JSON directly', () => {
      const input = '{"replies":[{"who":"吱吱","text":"走去打球"}],"options":["走啊","等一下"]}';
      expect(parse(input)).toEqual({
        replies: [{ who: '吱吱', text: '走去打球' }],
        options: ['走啊', '等一下'],
      });
    });

    it('extracts JSON object surrounded by markdown fences or noise', () => {
      const noisy =
        '以下是回覆：\n```json\n{"replies":[{"who":"吱吱","text":"加油"}],"options":["好","謝啦"]}\n```\n祝順利！';
      expect(parse(noisy)).toEqual({
        replies: [{ who: '吱吱', text: '加油' }],
        options: ['好', '謝啦'],
      });
    });

    it('degrades safely to null on non-string, missing braces, or malformed JSON', () => {
      expect(parse(null)).toBeNull();
      expect(parse(undefined)).toBeNull();
      expect(parse(123)).toBeNull();
      expect(parse('沒有 JSON 括號')).toBeNull();
      expect(parse('}{')).toBeNull();
      expect(parse('{"replies": [invalid json}')).toBeNull();
    });
  });

  describe('MAX_CHARS (320) truncation, partial JSON repair, and safe fallback', () => {
    it('repairs partial JSON before "options" and fires onReplies early', async () => {
      const base = makeStreamingSession([
        '{"replies":[{"who":"吱吱","text":"先去體育館佔場！"}],',
        '"options":["馬上過去","等我五分鐘"]}',
      ]);
      stubChrome({ create: vi.fn(async () => base) });

      const onReplies = vi.fn();
      const st = makeChatState({ session: Promise.resolve(base) });
      const res = await Nano.reply(st, '打球嗎', undefined, onReplies);

      expect(onReplies).toHaveBeenCalledTimes(1);
      expect(onReplies).toHaveBeenCalledWith([{ who: 'zz', text: '先去體育館佔場！' }]);
      expect(res.early).toBe(true);
      expect(res.replies).toEqual([{ who: 'zz', text: '先去體育館佔場！' }]);
      expect(res.options).toEqual(['馬上過去', '等我五分鐘']);
      expect(Nano.fails).toBe(0);
    });

    it('aborts runaway stream exceeding MAX_CHARS (320) and increments fails', async () => {
      const longText = 'A'.repeat(330);
      const base = makeStreamingSession([`{"replies":[{"who":"吱吱","text":"${longText}"}]`]);
      stubChrome({ create: vi.fn(async () => base) });

      const st = makeChatState({ session: Promise.resolve(base) });
      await expect(Nano.reply(st, '你在幹嘛')).rejects.toThrow('runaway');

      expect(base.clone).toHaveBeenCalledTimes(2);
      expect(Nano.fails).toBe(1);
    });

    it('increments fails and throws bad output when replies field is missing or empty', async () => {
      const base = {
        clone: vi.fn(async () => ({
          prompt: vi.fn(async () => '{"options":["好喔","算了"]}'),
          destroy: vi.fn(),
        })),
        destroy: vi.fn(),
      };
      stubChrome({ create: vi.fn(async () => base) });

      const st = makeChatState({ session: Promise.resolve(base) });
      await expect(Nano.reply(st, '安安')).rejects.toThrow('bad output');
      expect(Nano.fails).toBe(1);
    });
  });

  describe('180s (180000 ms) circuit breaker and failure fallback', () => {
    it('disables Nano.on after 3 consecutive failures and resets on a successful reply', async () => {
      const badBase = {
        clone: vi.fn(async () => ({
          prompt: vi.fn(async () => 'not-json'),
          destroy: vi.fn(),
        })),
        destroy: vi.fn(),
      };
      stubChrome({ create: vi.fn(async () => badBase) });

      const st = makeChatState({ session: Promise.resolve(badBase) });
      await expect(Nano.reply(st, '1')).rejects.toThrow('bad output');
      await expect(Nano.reply(st, '2')).rejects.toThrow('bad output');
      expect(Nano.on).toBe(true);

      await expect(Nano.reply(st, '3')).rejects.toThrow('bad output');
      expect(Nano.fails).toBe(3);
      expect(Nano.on).toBe(false);

      // Recovering once resets fails back to 0
      Nano.fails = 2;
      const goodBase = makeStreamingSession([
        '{"replies":[{"who":"吱吱","text":"收到！"}],"options":["OK","讚"]}',
      ]);
      const okState = makeChatState({ session: Promise.resolve(goodBase) });
      const res = await Nano.reply(okState, '4');
      expect(res.replies).toEqual([{ who: 'zz', text: '收到！' }]);
      expect(Nano.fails).toBe(0);
      expect(Nano.on).toBe(true);
    });

    it('trips 180000 ms stall circuit breaker on session timeout and recovers after 180s', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));

      // Never-resolving create() triggers 15s abort retry + 40s SESSION_MS timeout -> _stall()
      stubChrome({ create: vi.fn(() => new Promise(() => {})) });

      const listener = vi.fn();
      Nano.listeners.add(listener);

      const st = makeChatState();
      const replyPromise = Nano.reply(st, '哈囉');
      const assertion = expect(replyPromise).rejects.toThrow('timeout');

      await vi.advanceTimersByTimeAsync(40000);
      await assertion;

      expect(Nano.stalled).toBe(true);
      expect(Nano.on).toBe(false);
      expect(Nano.label()).toContain('暫時改用劇本對話');
      expect(listener).toHaveBeenCalledWith('available');

      // Still stalled just before 180000 ms
      await vi.advanceTimersByTimeAsync(179999);
      expect(Nano.stalled).toBe(true);
      expect(Nano.on).toBe(false);

      // Recovers once 180000 ms has elapsed, and 180500 ms timer emits update
      await vi.advanceTimersByTimeAsync(501);
      expect(Nano.stalled).toBe(false);
      expect(Nano.on).toBe(true);
      expect(Nano.label()).toBe('已啟用 · 裝置端執行');
      expect(listener).toHaveBeenCalledTimes(2);
    });
  });
});
