import type { Dict } from '@/i18n/strings';

/**
 * Time captions in a chat transcript. One goes above the first message and
 * above any message that follows the previous one by more than ten minutes,
 * as in Messages. Times are the device's local time, 24-hour.
 */

/** A gap longer than this between two messages earns a caption. */
export const SEPARATOR_GAP_MS = 10 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

export type TimeLabelCopy = Dict['time'];

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Local calendar day as a whole number, so DST days still count as one. */
function dayNumber(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}

/**
 * Compact local date + time for an individual message or outline entry:
 * "12-20 13:00" within the current year, "2025-12-20 13:00" for other years.
 */
export function messageTimeLabel(at?: number, now = Date.now()): string | null {
  if (at === undefined || !Number.isFinite(at)) {
    return null;
  }
  const date = new Date(at);
  const ref = new Date(now);
  const monthDay = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (date.getFullYear() === ref.getFullYear()) {
    return `${monthDay} ${time}`;
  }
  return `${date.getFullYear()}-${monthDay} ${time}`;
}

/**
 * "14:05" today, "Yesterday 14:05", the weekday within the last week, then
 * the date ("Nov 20 14:05"), with the year once it is not this year's.
 */
export function timeSeparatorLabel(at: number, now: number, copy: TimeLabelCopy): string {
  const date = new Date(at);
  const today = new Date(now);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const daysAgo = dayNumber(today) - dayNumber(date);
  // A clock running ahead of the server can put a message in the future; it
  // still reads as today.
  if (daysAgo <= 0) {
    return time;
  }
  if (daysAgo === 1) {
    return copy.yesterday(time);
  }
  if (daysAgo < 7) {
    return copy.weekday(copy.weekdays[date.getDay()], time);
  }
  const month = copy.months[date.getMonth()];
  if (date.getFullYear() === today.getFullYear()) {
    return copy.monthDay(month, date.getDate(), time);
  }
  return copy.fullDate(date.getFullYear(), month, date.getDate(), time);
}

/** A compact age for the session picker; older rows keep the local date caption. */
export function sessionTimeLabel(
  at: number | null,
  now: number,
  copy: TimeLabelCopy,
): string | null {
  if (at === null) return null;
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return copy.justNow;
  if (minutes < 60) return copy.minutesAgo(minutes);
  if (minutes < 1440) return copy.hoursAgo(Math.floor(minutes / 60));
  return timeSeparatorLabel(at, now, copy);
}

/**
 * The caption above each message, aligned with `times` (null for none).
 * A message without a time gets no caption and does not end a gap: the next
 * timed message is measured against the last one that had a time.
 */
export function timeSeparators(
  times: readonly (number | undefined)[],
  now: number,
  copy: TimeLabelCopy,
): (string | null)[] {
  let previous: number | null = null;
  return times.map(at => {
    if (at === undefined) {
      return null;
    }
    const show = previous === null || at - previous > SEPARATOR_GAP_MS;
    previous = at;
    return show ? timeSeparatorLabel(at, now, copy) : null;
  });
}
