import {
  CRON_PRESETS,
  cronTrigger,
  describeCronTrigger,
  isValidCronExpression,
} from '../cron-trigger';

describe('isValidCronExpression', () => {
  it('accepts the builder presets', () => {
    expect(isValidCronExpression('0 9 * * *')).toBe(true);
    expect(isValidCronExpression('0 18 * * 1-5')).toBe(true);
    expect(isValidCronExpression('0 10 * * 1')).toBe(true);
  });

  it('accepts steps, ranges and lists within bounds', () => {
    expect(isValidCronExpression('*/15 * * * *')).toBe(true);
    expect(isValidCronExpression('0 9-17 * * 1-5')).toBe(true);
    expect(isValidCronExpression('0,30 8 1,15 * *')).toBe(true);
    expect(isValidCronExpression('0 0 1 1 7')).toBe(true);
    expect(isValidCronExpression('  0 9 * * *  ')).toBe(true);
  });

  it('rejects wrong field counts and junk', () => {
    expect(isValidCronExpression('')).toBe(false);
    expect(isValidCronExpression('0 9 * *')).toBe(false);
    expect(isValidCronExpression('0 9 * * * *')).toBe(false);
    expect(isValidCronExpression('every day at nine')).toBe(false);
    expect(isValidCronExpression('0 9 * * MON')).toBe(false);
  });

  it('rejects out-of-bounds and inverted ranges', () => {
    expect(isValidCronExpression('60 9 * * *')).toBe(false);
    expect(isValidCronExpression('0 24 * * *')).toBe(false);
    expect(isValidCronExpression('0 9 0 * *')).toBe(false);
    expect(isValidCronExpression('0 9 * 13 *')).toBe(false);
    expect(isValidCronExpression('0 9 * * 8')).toBe(false);
    expect(isValidCronExpression('0 17-9 * * *')).toBe(false);
    expect(isValidCronExpression('*/0 * * * *')).toBe(false);
    expect(isValidCronExpression('0 9 * * 1-')).toBe(false);
  });
});

describe('cronTrigger', () => {
  it('wraps the expression as the server trigger', () => {
    expect(cronTrigger('0 9 * * *')).toBe('cron:0 9 * * *');
    expect(CRON_PRESETS.hourly).toBe('interval:3600');
  });
});

describe('describeCronTrigger', () => {
  it('recognizes built-in presets', () => {
    expect(describeCronTrigger('cron:0 9 * * *')).toEqual({ kind: 'preset', preset: 'daily' });
    expect(describeCronTrigger('cron:0 18 * * 1-5')).toEqual({
      kind: 'preset',
      preset: 'weekdays',
    });
    expect(describeCronTrigger('cron:0 10 * * 1')).toEqual({ kind: 'preset', preset: 'weekly' });
    expect(describeCronTrigger('interval:3600')).toEqual({ kind: 'preset', preset: 'hourly' });
  });

  it('classifies custom intervals, cron expressions, dates, and raw triggers', () => {
    expect(describeCronTrigger('interval:1800')).toEqual({ kind: 'interval', seconds: 1800 });
    expect(describeCronTrigger('cron:*/15 * * * *')).toEqual({
      kind: 'cron',
      expr: '*/15 * * * *',
    });
    expect(describeCronTrigger('date:2026-12-03T09:00:00Z')).toEqual({
      kind: 'date',
      value: '2026-12-03T09:00:00Z',
    });
    expect(describeCronTrigger('agently:custom')).toEqual({
      kind: 'raw',
      value: 'agently:custom',
    });
  });
});
