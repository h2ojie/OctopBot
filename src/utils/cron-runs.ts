/**
 * Run-history helpers for the routine detail: status grouping, duration,
 * the one-line result excerpt, paging and timestamps in the server's time
 * zone. Pure TypeScript so the rules are tested without rendering.
 */

import type { CronRun, CronRunPage } from '@/core/api/types';

/** Rows fetched per "Show more". */
export const RUN_PAGE_SIZE = 10;
/** Server cap on `page_size`. */
export const RUN_MAX_PAGE_SIZE = 100;
/** Longest error/summary excerpt shown on a row. */
export const RUN_EXCERPT_LENGTH = 160;

/** Statuses of a run that is not finished yet. */
const ACTIVE_STATUSES = new Set(['queued', 'running', 'waiting_approval']);

export function isRunActive(status: string): boolean {
  return ACTIVE_STATUSES.has(status);
}

export type RunTone = 'success' | 'danger' | 'active' | 'neutral';

/** Color family for a status; unknown statuses stay neutral. */
export function runStatusTone(status: string): RunTone {
  if (status === 'succeeded') {
    return 'success';
  }
  if (status === 'failed' || status === 'timed_out') {
    return 'danger';
  }
  return isRunActive(status) ? 'active' : 'neutral';
}

/** Whole seconds between start and finish, or null when either is missing. */
export function runDurationSeconds(
  run: Pick<CronRun, 'started_at' | 'finished_at'>,
): number | null {
  if (run.started_at == null || run.finished_at == null) {
    return null;
  }
  return Math.max(0, Math.round(run.finished_at - run.started_at));
}

/**
 * One-paragraph excerpt for the row: the error when there is one, else the
 * summary. Whitespace collapses and long text ends in an ellipsis.
 */
export function runExcerpt(
  run: Pick<CronRun, 'error' | 'summary'>,
  max = RUN_EXCERPT_LENGTH,
): { text: string; isError: boolean } | null {
  const error = (run.error ?? '').replace(/\s+/g, ' ').trim();
  const text = error || (run.summary ?? '').replace(/\s+/g, ' ').trim();
  if (!text) {
    return null;
  }
  const clipped = text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
  return { text: clipped, isError: error.length > 0 };
}

/**
 * Accepts a runs response only when it has the paged shape; anything else
 * (an older or proxied server answering 200 with something else) reads as
 * unsupported.
 */
export function parseRunPage(raw: unknown): CronRunPage | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const page = raw as Partial<CronRunPage>;
  if (!Array.isArray(page.items) || typeof page.total !== 'number') {
    return null;
  }
  const items = page.items.filter(
    (item): item is CronRun =>
      typeof item === 'object' &&
      typeof (item as Partial<CronRun>).run_id === 'string' &&
      typeof (item as Partial<CronRun>).status === 'string',
  );
  return {
    items,
    total: page.total,
    page: typeof page.page === 'number' ? page.page : 1,
    page_size: typeof page.page_size === 'number' ? page.page_size : items.length,
  };
}

/**
 * Size of the first page when refreshing a list that already shows
 * `loaded` rows, so a refresh keeps what "Show more" revealed.
 */
export function refreshPageSize(loaded: number): number {
  return Math.min(RUN_MAX_PAGE_SIZE, Math.max(RUN_PAGE_SIZE, loaded));
}

/** 1-based page to request next when `loaded` rows are shown. */
export function nextRunPage(loaded: number): number {
  return Math.floor(loaded / RUN_PAGE_SIZE) + 1;
}

/**
 * Append a fetched page to the shown rows. New runs that started between
 * requests shift the server's offsets, so overlapping rows are dropped.
 */
export function appendRuns(shown: CronRun[], page: CronRun[]): CronRun[] {
  const seen = new Set(shown.map(run => run.run_id));
  return [...shown, ...page.filter(run => !seen.has(run.run_id))];
}

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
};

/**
 * Format an epoch-seconds timestamp in the server's time zone (schedules
 * run there), falling back to the device zone when it is unknown or the
 * runtime rejects it.
 */
export function formatRunTime(
  epochSeconds: number,
  locale: string,
  timeZone: string | null,
): string {
  const date = new Date(epochSeconds * 1000);
  if (timeZone) {
    try {
      return date.toLocaleString(locale, { ...TIME_OPTIONS, timeZone });
    } catch {
      // Unknown zone name on this runtime: fall through to the device zone.
    }
  }
  return date.toLocaleString(locale, TIME_OPTIONS);
}
