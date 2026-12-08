import type { CronRun } from '@/core/api/types';

import {
  RUN_PAGE_SIZE,
  appendRuns,
  formatRunTime,
  isRunActive,
  nextRunPage,
  parseRunPage,
  refreshPageSize,
  runDurationSeconds,
  runExcerpt,
  runStatusTone,
} from '../cron-runs';

function run(overrides: Partial<CronRun> = {}): CronRun {
  return {
    run_id: 'r1',
    cron_id: 'c1',
    thread_id: '',
    status: 'succeeded',
    started_at: 1_700_000_000,
    finished_at: 1_700_000_042,
    summary: '',
    error: null,
    pending_id: null,
    created_at: 1_700_000_000,
    ...overrides,
  };
}

describe('status helpers', () => {
  it('treats queued, running and waiting for approval as active', () => {
    expect(isRunActive('queued')).toBe(true);
    expect(isRunActive('running')).toBe(true);
    expect(isRunActive('waiting_approval')).toBe(true);
    expect(isRunActive('succeeded')).toBe(false);
    expect(isRunActive('failed')).toBe(false);
  });

  it('maps statuses to tones and keeps unknown ones neutral', () => {
    expect(runStatusTone('succeeded')).toBe('success');
    expect(runStatusTone('failed')).toBe('danger');
    expect(runStatusTone('timed_out')).toBe('danger');
    expect(runStatusTone('running')).toBe('active');
    expect(runStatusTone('cancelled')).toBe('neutral');
    expect(runStatusTone('something_new')).toBe('neutral');
  });
});

describe('runDurationSeconds', () => {
  it('needs both ends', () => {
    expect(runDurationSeconds(run())).toBe(42);
    expect(runDurationSeconds(run({ finished_at: null }))).toBeNull();
    expect(runDurationSeconds(run({ started_at: null }))).toBeNull();
  });

  it('never goes negative', () => {
    expect(runDurationSeconds(run({ finished_at: 1_699_999_990 }))).toBe(0);
  });
});

describe('runExcerpt', () => {
  it('prefers the error and flags it', () => {
    expect(runExcerpt(run({ error: 'model\n  timed out', summary: 'partial' }))).toEqual({
      text: 'model timed out',
      isError: true,
    });
  });

  it('falls back to the summary and to null', () => {
    expect(runExcerpt(run({ summary: 'All done' }))).toEqual({ text: 'All done', isError: false });
    expect(runExcerpt(run({ summary: '   ' }))).toBeNull();
  });

  it('clips long text with an ellipsis', () => {
    const excerpt = runExcerpt(run({ summary: 'word '.repeat(100) }), 20);
    expect(excerpt?.text.length).toBeLessThanOrEqual(20);
    expect(excerpt?.text.endsWith('…')).toBe(true);
  });
});

describe('parseRunPage', () => {
  it('accepts the paged shape and drops malformed rows', () => {
    const page = parseRunPage({
      items: [run(), { nope: true }],
      total: 1,
      page: 1,
      page_size: 10,
    });
    expect(page?.items).toHaveLength(1);
    expect(page?.total).toBe(1);
  });

  it('rejects anything else', () => {
    expect(parseRunPage(null)).toBeNull();
    expect(parseRunPage([run()])).toBeNull();
    expect(parseRunPage('<html>')).toBeNull();
    expect(parseRunPage({ items: [] })).toBeNull();
  });
});

describe('paging', () => {
  it('refreshes at least one page and at most the server cap', () => {
    expect(refreshPageSize(0)).toBe(RUN_PAGE_SIZE);
    expect(refreshPageSize(30)).toBe(30);
    expect(refreshPageSize(500)).toBe(100);
  });

  it('asks for the page after the shown rows', () => {
    expect(nextRunPage(10)).toBe(2);
    expect(nextRunPage(30)).toBe(4);
    expect(nextRunPage(27)).toBe(3);
  });

  it('drops rows that shifted into the next page', () => {
    const shown = [run({ run_id: 'a' }), run({ run_id: 'b' })];
    const merged = appendRuns(shown, [run({ run_id: 'b' }), run({ run_id: 'c' })]);
    expect(merged.map(r => r.run_id)).toEqual(['a', 'b', 'c']);
  });
});

describe('formatRunTime', () => {
  const at = Date.UTC(2030, 0, 2, 23, 30) / 1000;

  it('formats in the server time zone', () => {
    expect(formatRunTime(at, 'en-US', 'UTC')).toContain('11:30');
    expect(formatRunTime(at, 'en-US', 'Asia/Shanghai')).toContain('07:30');
  });

  it('falls back to the device zone for an unknown zone', () => {
    expect(() => formatRunTime(at, 'en-US', 'Not/AZone')).not.toThrow();
    expect(formatRunTime(at, 'en-US', 'Not/AZone')).toBe(formatRunTime(at, 'en-US', null));
  });
});
