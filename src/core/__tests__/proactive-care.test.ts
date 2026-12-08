import type { ProactiveCareConfig } from '../api/proactive-care';
import {
  canStepCareInterval,
  careWindowCrossesMidnight,
  formatCareClock,
  shiftClock,
  stepCareHours,
  stepCareInterval,
} from '../proactive-care';

const base: ProactiveCareConfig = {
  enabled: true,
  active_hours_start: '09:00',
  active_hours_end: '22:00',
  min_interval_hours: 5,
  max_interval_hours: 24,
};

describe('shiftClock / formatCareClock', () => {
  it('wraps around midnight and keeps minutes', () => {
    expect(shiftClock('23:30', 1)).toBe('00:30');
    expect(shiftClock('00:15', -1)).toBe('23:15');
    expect(shiftClock('9:00', 1)).toBe('10:00');
  });

  it('treats an unreadable value as midnight', () => {
    expect(shiftClock('later', 1)).toBe('01:00');
  });

  it('pads single-digit hours for display only when parseable', () => {
    expect(formatCareClock('9:05')).toBe('09:05');
    expect(formatCareClock('soon')).toBe('soon');
  });
});

describe('stepCareHours', () => {
  it('moves one end by an hour', () => {
    expect(stepCareHours(base, 'active_hours_start', 1).active_hours_start).toBe('10:00');
    expect(stepCareHours(base, 'active_hours_end', -1).active_hours_end).toBe('21:00');
  });

  it('skips over the other end instead of making an empty window', () => {
    const touching = { ...base, active_hours_start: '21:00' };
    expect(stepCareHours(touching, 'active_hours_start', 1).active_hours_start).toBe('23:00');
    const reverse = { ...base, active_hours_end: '10:00' };
    expect(stepCareHours(reverse, 'active_hours_end', -1).active_hours_end).toBe('08:00');
  });
});

describe('stepCareInterval', () => {
  it('drags the maximum up with the minimum', () => {
    const tight = { ...base, min_interval_hours: 6, max_interval_hours: 6 };
    expect(stepCareInterval(tight, 'min_interval_hours', 1)).toMatchObject({
      min_interval_hours: 7,
      max_interval_hours: 7,
    });
  });

  it('drags the minimum down with the maximum', () => {
    const tight = { ...base, min_interval_hours: 6, max_interval_hours: 6 };
    expect(stepCareInterval(tight, 'max_interval_hours', -1)).toMatchObject({
      min_interval_hours: 5,
      max_interval_hours: 5,
    });
  });

  it('stays within one hour and one week', () => {
    const low = { ...base, min_interval_hours: 1 };
    expect(stepCareInterval(low, 'min_interval_hours', -1).min_interval_hours).toBe(1);
    expect(canStepCareInterval(low, 'min_interval_hours', -1)).toBe(false);
    const high = { ...base, max_interval_hours: 168 };
    expect(stepCareInterval(high, 'max_interval_hours', 1).max_interval_hours).toBe(168);
    expect(canStepCareInterval(high, 'max_interval_hours', 1)).toBe(false);
    expect(canStepCareInterval(base, 'max_interval_hours', 1)).toBe(true);
  });
});

describe('careWindowCrossesMidnight', () => {
  it('detects an end before the start', () => {
    expect(careWindowCrossesMidnight(base)).toBe(false);
    expect(
      careWindowCrossesMidnight({
        ...base,
        active_hours_start: '22:00',
        active_hours_end: '07:30',
      }),
    ).toBe(true);
  });
});
