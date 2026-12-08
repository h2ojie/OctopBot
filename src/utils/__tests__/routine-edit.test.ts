import type { CronJob } from '@/core/api/types';

import { CRON_PRESETS } from '../cron-trigger';
import {
  editableSchedule,
  isPromptEditable,
  routinePatch,
  triggerForChoice,
} from '../routine-edit';

function job(overrides: Partial<CronJob> = {}): CronJob {
  return {
    id: 'c1',
    name: 'Daily check',
    trigger: 'cron:0 9 * * *',
    prompt: 'Summarize my day',
    enabled: true,
    task_type: 'agent',
    ...overrides,
  };
}

describe('editableSchedule', () => {
  it('maps builder presets back onto their chips', () => {
    expect(editableSchedule(CRON_PRESETS.daily)).toEqual({ choice: 'daily', expr: '' });
    expect(editableSchedule(CRON_PRESETS.weekdays)).toEqual({ choice: 'weekdays', expr: '' });
    expect(editableSchedule(CRON_PRESETS.weekly)).toEqual({ choice: 'weekly', expr: '' });
    expect(editableSchedule(CRON_PRESETS.hourly)).toEqual({ choice: 'hourly', expr: '' });
  });

  it('prefills other valid cron expressions as custom', () => {
    expect(editableSchedule('cron:*/15 8-18 * * 1-5')).toEqual({
      choice: 'custom',
      expr: '*/15 8-18 * * 1-5',
    });
  });

  it('keeps triggers the builder cannot express', () => {
    expect(editableSchedule('interval:900').choice).toBe('keep');
    expect(editableSchedule('date:2030-01-01T08:00:00').choice).toBe('keep');
    expect(editableSchedule('agently:inst_1').choice).toBe('keep');
    expect(editableSchedule('cron:0 9 * * MON').choice).toBe('keep');
  });
});

describe('triggerForChoice', () => {
  it('builds wire triggers and returns null for keep', () => {
    expect(triggerForChoice('weekly', '')).toBe(CRON_PRESETS.weekly);
    expect(triggerForChoice('custom', ' 30 7 * * * ')).toBe('cron:30 7 * * *');
    expect(triggerForChoice('keep', '')).toBeNull();
  });
});

describe('routinePatch', () => {
  it('returns null when nothing changed', () => {
    expect(
      routinePatch(job(), { name: ' Daily check ', prompt: 'Summarize my day ', trigger: null }),
    ).toBeNull();
    expect(
      routinePatch(job(), {
        name: 'Daily check',
        prompt: 'Summarize my day',
        trigger: 'cron:0 9 * * *',
      }),
    ).toBeNull();
  });

  it('sends only the changed fields, trimmed', () => {
    expect(
      routinePatch(job(), { name: 'Morning', prompt: 'Summarize my day', trigger: null }),
    ).toEqual({ name: 'Morning' });
    expect(
      routinePatch(job(), {
        name: 'Daily check',
        prompt: '  Read my inbox  ',
        trigger: CRON_PRESETS.weekdays,
      }),
    ).toEqual({ prompt: 'Read my inbox', trigger: CRON_PRESETS.weekdays });
  });

  it('sends a cleared name so the server falls back to the prompt', () => {
    expect(routinePatch(job(), { name: '  ', prompt: 'Summarize my day', trigger: null })).toEqual({
      name: '',
    });
  });

  it('treats a null saved name as blank', () => {
    expect(
      routinePatch(job({ name: null }), { name: '', prompt: 'Summarize my day', trigger: null }),
    ).toBeNull();
  });

  it('never patches the prompt of a script job', () => {
    const script = job({ task_type: 'script', prompt: 'print(1)' });
    expect(isPromptEditable(script)).toBe(false);
    expect(routinePatch(script, { name: 'Daily check', prompt: '', trigger: null })).toBeNull();
  });
});
