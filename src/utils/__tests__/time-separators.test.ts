import { dictFor } from '@/i18n/strings';

import {
  SEPARATOR_GAP_MS,
  messageTimeLabel,
  sessionTimeLabel,
  timeSeparatorLabel,
  timeSeparators,
} from '../time-separators';

const en = dictFor('en').time;
const zh = dictFor('zh').time;

// Local wall-clock times, so the expectations hold in any time zone.
const at = (y: number, m: number, d: number, h: number, min: number) =>
  new Date(y, m - 1, d, h, min).getTime();

// Thursday, 14 May 2026, 15:00.
const NOW = at(2026, 5, 14, 15, 0);

describe('timeSeparatorLabel', () => {
  it('shows only the time today', () => {
    expect(timeSeparatorLabel(at(2026, 5, 14, 14, 5), NOW, en)).toBe('14:05');
    expect(timeSeparatorLabel(at(2026, 5, 14, 9, 3), NOW, zh)).toBe('09:03');
  });

  it('says yesterday for the previous calendar day', () => {
    expect(timeSeparatorLabel(at(2026, 5, 13, 23, 59), NOW, en)).toBe('Yesterday 23:59');
    expect(timeSeparatorLabel(at(2026, 5, 13, 0, 0), NOW, zh)).toBe('昨天 00:00');
  });

  it('splits days at midnight, not at 24 hours', () => {
    const justAfterMidnight = at(2026, 5, 14, 0, 1);
    expect(timeSeparatorLabel(at(2026, 5, 14, 0, 0), justAfterMidnight, en)).toBe('00:00');
    expect(timeSeparatorLabel(at(2026, 5, 13, 23, 59), justAfterMidnight, en)).toBe(
      'Yesterday 23:59',
    );
    // Calendar days, not elapsed hours: 46 hours back is still yesterday, and
    // just over 24 hours back can already be two days ago.
    expect(timeSeparatorLabel(at(2026, 5, 12, 23, 59), at(2026, 5, 13, 23, 0), en)).toBe(
      'Yesterday 23:59',
    );
    expect(timeSeparatorLabel(at(2026, 5, 12, 0, 30), at(2026, 5, 13, 23, 0), en)).toBe(
      'Yesterday 00:30',
    );
    expect(timeSeparatorLabel(at(2026, 5, 11, 23, 59), at(2026, 5, 13, 0, 1), en)).toBe(
      'Monday 23:59',
    );
  });

  it('names the weekday within the last week', () => {
    expect(timeSeparatorLabel(at(2026, 5, 11, 9, 30), NOW, en)).toBe('Monday 09:30');
    expect(timeSeparatorLabel(at(2026, 5, 11, 9, 30), NOW, zh)).toBe('星期一 09:30');
    // Six days back is still this week's Friday.
    expect(timeSeparatorLabel(at(2026, 5, 8, 18, 0), NOW, en)).toBe('Friday 18:00');
  });

  it('falls back to the date from a week back', () => {
    expect(timeSeparatorLabel(at(2026, 5, 7, 8, 0), NOW, en)).toBe('May 7 08:00');
    expect(timeSeparatorLabel(at(2026, 5, 7, 8, 0), NOW, zh)).toBe('5月7日 08:00');
  });

  it('adds the year once it is not this year', () => {
    expect(timeSeparatorLabel(at(2025, 11, 20, 22, 10), NOW, en)).toBe('Nov 20, 2025 22:10');
    expect(timeSeparatorLabel(at(2025, 11, 20, 22, 10), NOW, zh)).toBe('2025年11月20日 22:10');
  });

  it('keeps relative labels across the new year', () => {
    const newYear = at(2026, 1, 2, 10, 0);
    expect(timeSeparatorLabel(at(2026, 1, 1, 10, 0), newYear, en)).toBe('Yesterday 10:00');
    expect(timeSeparatorLabel(at(2025, 12, 31, 10, 0), newYear, en)).toBe('Wednesday 10:00');
  });

  it('reads a time ahead of the device clock as today', () => {
    expect(timeSeparatorLabel(at(2026, 5, 15, 1, 0), NOW, en)).toBe('01:00');
  });
});

describe('timeSeparators', () => {
  const start = at(2026, 5, 14, 14, 0);
  const min = 60 * 1000;

  it('captions the first message and every gap longer than ten minutes', () => {
    expect(
      timeSeparators(
        [start, start + 5 * min, start + 16 * min, start + 20 * min, start + 31 * min],
        NOW,
        en,
      ),
    ).toEqual(['14:00', null, '14:16', null, '14:31']);
  });

  it('does not caption a gap of exactly ten minutes', () => {
    expect(timeSeparators([start, start + SEPARATOR_GAP_MS], NOW, en)).toEqual(['14:00', null]);
  });

  it('skips messages without a time and measures from the last timed one', () => {
    expect(
      timeSeparators([undefined, start, undefined, start + 4 * min, start + 15 * min], NOW, en),
    ).toEqual([null, '14:00', null, null, '14:15']);
  });

  it('returns nothing for an empty transcript', () => {
    expect(timeSeparators([], NOW, en)).toEqual([]);
  });
});

it('formats session ages in the active language and omits an unknown time', () => {
  expect(sessionTimeLabel(null, NOW, zh)).toBeNull();
  expect(sessionTimeLabel(NOW + 1000, NOW, zh)).toBe('刚刚');
  expect(sessionTimeLabel(NOW - 60_000, NOW, zh)).toBe('1 分钟前');
  expect(sessionTimeLabel(NOW - 3_600_000, NOW, en)).toBe('1 hr ago');
  expect(sessionTimeLabel(NOW - 86_400_000, NOW, en)).toBe('Yesterday 15:00');
});

it('formats per-message date+time labels and omits invalid timestamps', () => {
  expect(messageTimeLabel(undefined, NOW)).toBeNull();
  expect(messageTimeLabel(Number.NaN, NOW)).toBeNull();
  expect(messageTimeLabel(at(2026, 5, 14, 9, 5), NOW)).toBe('05-14 09:05');
  expect(messageTimeLabel(at(2026, 12, 20, 13, 0), NOW)).toBe('12-20 13:00');
  expect(messageTimeLabel(at(2025, 11, 20, 22, 10), NOW)).toBe('2025-11-20 22:10');
});
