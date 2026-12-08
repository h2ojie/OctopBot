import type { ProactiveCareConfig } from './api/proactive-care';

/** Upper bound the phone offers for either interval: one week. */
export const CARE_INTERVAL_MAX_HOURS = 168;
/** The server rejects a minimum below one hour. */
export const CARE_INTERVAL_MIN_HOURS = 1;

function parseClock(value: string): { hours: number; minutes: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return null;
  }
  return { hours, minutes };
}

function formatClock(hours: number, minutes: number): string {
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** Moves an `HH:MM` value by whole hours around the clock, keeping minutes. */
export function shiftClock(value: string, deltaHours: number): string {
  const parsed = parseClock(value) ?? { hours: 0, minutes: 0 };
  const hours = (((parsed.hours + deltaHours) % 24) + 24) % 24;
  return formatClock(hours, parsed.minutes);
}

/** Normalises a server value for display (`9:00` → `09:00`). */
export function formatCareClock(value: string): string {
  const parsed = parseClock(value);
  return parsed ? formatClock(parsed.hours, parsed.minutes) : value;
}

/**
 * Steps one end of the care window by an hour. The server rejects a window
 * whose ends are equal, so a step that would land on the other end skips
 * over it.
 */
export function stepCareHours(
  config: ProactiveCareConfig,
  field: 'active_hours_start' | 'active_hours_end',
  delta: 1 | -1,
): ProactiveCareConfig {
  const other =
    field === 'active_hours_start' ? config.active_hours_end : config.active_hours_start;
  let next = shiftClock(config[field], delta);
  if (formatCareClock(next) === formatCareClock(other)) {
    next = shiftClock(next, delta);
  }
  return { ...config, [field]: next };
}

/**
 * Steps one interval bound by an hour inside 1…168 and drags the other bound
 * along, so the pair always satisfies the server's `min <= max`.
 */
export function stepCareInterval(
  config: ProactiveCareConfig,
  field: 'min_interval_hours' | 'max_interval_hours',
  delta: 1 | -1,
): ProactiveCareConfig {
  const value = Math.min(
    CARE_INTERVAL_MAX_HOURS,
    Math.max(CARE_INTERVAL_MIN_HOURS, config[field] + delta),
  );
  if (field === 'min_interval_hours') {
    return {
      ...config,
      min_interval_hours: value,
      max_interval_hours: Math.max(config.max_interval_hours, value),
    };
  }
  return {
    ...config,
    max_interval_hours: value,
    min_interval_hours: Math.min(config.min_interval_hours, value),
  };
}

export function canStepCareInterval(
  config: ProactiveCareConfig,
  field: 'min_interval_hours' | 'max_interval_hours',
  delta: 1 | -1,
): boolean {
  const value = config[field];
  return delta > 0 ? value < CARE_INTERVAL_MAX_HOURS : value > CARE_INTERVAL_MIN_HOURS;
}

/** True when the window ends before it starts, i.e. runs past midnight. */
export function careWindowCrossesMidnight(config: ProactiveCareConfig): boolean {
  const start = parseClock(config.active_hours_start);
  const end = parseClock(config.active_hours_end);
  if (!start || !end) {
    return false;
  }
  return end.hours * 60 + end.minutes < start.hours * 60 + start.minutes;
}
