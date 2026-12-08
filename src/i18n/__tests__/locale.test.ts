import { isPlanExecuteUtterance } from '@/core/composer/conversation-mode';
import { localeFromTag } from '../I18nProvider';
import { dictFor } from '../strings';

describe('localeFromTag', () => {
  it('maps English tags to en', () => {
    expect(localeFromTag('en')).toBe('en');
    expect(localeFromTag('en-US')).toBe('en');
    expect(localeFromTag('en-GB')).toBe('en');
  });

  it('maps everything else to zh', () => {
    expect(localeFromTag('zh')).toBe('zh');
    expect(localeFromTag('zh-CN')).toBe('zh');
    expect(localeFromTag('zh-Hans-CN')).toBe('zh');
    expect(localeFromTag('ja-JP')).toBe('zh');
    expect(localeFromTag('fr')).toBe('zh');
  });
});

describe('processSummary', () => {
  it('omits zero tool or thinking counts in Chinese', () => {
    const zh = dictFor('zh').chat;
    expect(zh.processSummary(0, 1)).toBe('1 次深度思考');
    expect(zh.processSummary(2, 0)).toBe('已调用 2 次工具');
    expect(zh.processSummary(1, 2)).toBe('已调用 1 次工具，2 次深度思考');
    expect(zh.processSummary(0, 0)).toBe('');
  });

  it('omits zero counts and singularizes in English', () => {
    const en = dictFor('en').chat;
    expect(en.processSummary(0, 1)).toBe('1 thinking step');
    expect(en.processSummary(2, 0)).toBe('2 tool calls');
    expect(en.processSummary(1, 2)).toBe('1 tool call, 2 thinking steps');
    expect(en.processSummary(0, 0)).toBe('');
  });
});

describe('runDuration', () => {
  it('scales seconds to minutes and hours', () => {
    const en = dictFor('en').automation;
    expect(en.runDuration(42)).toBe('42s');
    expect(en.runDuration(192)).toBe('3m 12s');
    expect(en.runDuration(3840)).toBe('1h 4m');
    const zh = dictFor('zh').automation;
    expect(zh.runDuration(42)).toBe('42 秒');
    expect(zh.runDuration(3840)).toBe('1 小时 4 分');
  });
});

describe('plan execute utterance', () => {
  it('is a sentence the server recognises in both locales', () => {
    for (const locale of ['zh', 'en'] as const) {
      const text = dictFor(locale).composer.planExecuteUtterance('plans/weekly-review.md');
      expect(isPlanExecuteUtterance(text)).toBe(true);
    }
  });
});
