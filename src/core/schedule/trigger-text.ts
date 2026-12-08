/**
 * Human text for a routine's wire trigger (`cron:` / `interval:` / `date:` /
 * `agently:`), shared by the Automation list and the routine detail.
 *
 * Only shapes that read unambiguously are named — daily, weekdays, weekly on
 * given days, monthly on a day, hourly at a minute; anything else (steps,
 * ranges in the time fields, month restrictions) falls back to the raw
 * expression. Cron and naive `date:` times are wall-clock in the server's
 * timezone (`GET /api/cron/settings`), so they are shown as written, never
 * converted to the device's zone.
 *
 * The app does not compute a "next run": the server sends none, interval
 * jobs restart their count whenever the scheduler reloads, and the server's
 * cron engine treats day-of-month plus day-of-week differently from Unix
 * cron, so a client-side guess could be confidently wrong.
 */

export type RoutineSchedule =
  | { kind: 'daily'; time: string }
  | { kind: 'weekdays'; time: string }
  | { kind: 'weekly'; days: number[]; time: string }
  | { kind: 'monthly'; day: number; time: string }
  | { kind: 'hourly'; minute: number }
  | { kind: 'interval'; seconds: number }
  | { kind: 'once'; when: string }
  | { kind: 'mail' }
  | { kind: 'cron'; expr: string }
  | { kind: 'raw'; value: string };

const NUMBER = /^\d+$/;

function clock(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** `1-5`, `1,3,5`, `0` / `7` (both Sunday) → sorted unique 0…6, or null. */
function parseWeekdays(field: string): number[] | null {
  const days = new Set<number>();
  for (const part of field.split(',')) {
    const range = /^(\d)(?:-(\d))?$/.exec(part);
    if (!range) {
      return null;
    }
    const first = Number(range[1]);
    const last = range[2] === undefined ? first : Number(range[2]);
    if (first > 7 || last > 7 || first > last) {
      return null;
    }
    for (let day = first; day <= last; day += 1) {
      days.add(day % 7);
    }
  }
  return [...days].sort((a, b) => a - b);
}

function parseCron(expr: string): RoutineSchedule {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) {
    return { kind: 'cron', expr };
  }
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields;
  const fallback: RoutineSchedule = { kind: 'cron', expr: fields.join(' ') };
  if (month !== '*' || !NUMBER.test(minute) || Number(minute) > 59) {
    return fallback;
  }
  const min = Number(minute);
  if (hour === '*') {
    return dayOfMonth === '*' && dayOfWeek === '*' ? { kind: 'hourly', minute: min } : fallback;
  }
  if (!NUMBER.test(hour) || Number(hour) > 23) {
    return fallback;
  }
  const time = clock(Number(hour), min);
  if (dayOfMonth === '*' && dayOfWeek === '*') {
    return { kind: 'daily', time };
  }
  if (dayOfMonth === '*') {
    const days = parseWeekdays(dayOfWeek);
    if (!days) {
      return fallback;
    }
    if (days.length === 7) {
      return { kind: 'daily', time };
    }
    if (days.join(',') === '1,2,3,4,5') {
      return { kind: 'weekdays', time };
    }
    return { kind: 'weekly', days, time };
  }
  if (dayOfWeek === '*' && NUMBER.test(dayOfMonth)) {
    const day = Number(dayOfMonth);
    return day >= 1 && day <= 31 ? { kind: 'monthly', day, time } : fallback;
  }
  return fallback;
}

/** `2030-01-02T08:00:00` → `2030-01-02 08:00`; anything else as written. */
function onceText(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/.exec(value);
  return match ? `${match[1]} ${match[2]}:${match[3]}` : value;
}

export function parseRoutineSchedule(trigger: string): RoutineSchedule {
  const trimmed = trigger.trim();
  const colon = trimmed.indexOf(':');
  const kind = colon > 0 ? trimmed.slice(0, colon) : '';
  const value = colon > 0 ? trimmed.slice(colon + 1).trim() : '';
  if (!value) {
    return { kind: 'raw', value: trigger };
  }
  switch (kind) {
    case 'cron':
      return parseCron(value);
    case 'interval': {
      const seconds = Number(value);
      return Number.isInteger(seconds) && seconds > 0
        ? { kind: 'interval', seconds }
        : { kind: 'raw', value: trigger };
    }
    case 'date':
      return { kind: 'once', when: onceText(value) };
    case 'agently':
      return { kind: 'mail' };
    default:
      return { kind: 'raw', value: trigger };
  }
}

/** Localised phrases; the app's string tables provide them. */
export interface ScheduleLabels {
  daily: (time: string) => string;
  weekdays: (time: string) => string;
  /** `days` is already joined, e.g. "Mon, Wed". */
  weekly: (days: string, time: string) => string;
  monthly: (day: number, time: string) => string;
  hourly: (minute: number) => string;
  intervalEvery: (seconds: number) => string;
  once: (when: string) => string;
  mail: string;
  /** Sunday first, as cron numbers them. */
  weekdayNames: readonly string[];
  daySeparator: string;
}

export function routineScheduleText(trigger: string, labels: ScheduleLabels): string {
  const schedule = parseRoutineSchedule(trigger);
  switch (schedule.kind) {
    case 'daily':
      return labels.daily(schedule.time);
    case 'weekdays':
      return labels.weekdays(schedule.time);
    case 'weekly':
      return labels.weekly(
        schedule.days.map(day => labels.weekdayNames[day] ?? String(day)).join(labels.daySeparator),
        schedule.time,
      );
    case 'monthly':
      return labels.monthly(schedule.day, schedule.time);
    case 'hourly':
      return labels.hourly(schedule.minute);
    case 'interval':
      return labels.intervalEvery(schedule.seconds);
    case 'once':
      return labels.once(schedule.when);
    case 'mail':
      return labels.mail;
    case 'cron':
      return schedule.expr;
    case 'raw':
      return schedule.value;
  }
}

export type LastRunOutcome = 'ok' | 'error' | 'missed' | 'other';

/** Server `last_status`: `ok`, `error`, or `missed` for a one-shot that never ran. */
export function lastRunOutcome(status: string | null | undefined): LastRunOutcome | null {
  if (!status) {
    return null;
  }
  return status === 'ok' || status === 'error' || status === 'missed' ? status : 'other';
}

/**
 * A run time (epoch seconds) in the server's timezone when it is known, so
 * it lines up with the schedule text; the device zone otherwise, or when the
 * runtime rejects the zone name.
 */
export function formatRunTime(
  epochSeconds: number,
  locale: string,
  timeZone: string | null,
): string {
  const date = new Date(epochSeconds * 1000);
  const options: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  };
  if (timeZone) {
    try {
      return date.toLocaleString(locale, { ...options, timeZone });
    } catch {
      // Unknown zone on this runtime: fall through to the device zone.
    }
  }
  return date.toLocaleString(locale, options);
}
