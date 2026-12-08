/**
 * Older-history paging for a reopened thread: the raw rows the app has read,
 * how to join an older page onto them, and the transcript rebuilt from them.
 *
 * The server pages newest-first by `offset` over its stored rows (tool rows
 * included); `next_cursor` is always null. Rows that cannot be shown are still
 * counted, so the next offset advances by the page size, not by the number of
 * messages returned.
 */

import type { HistoryMessage } from '../api/types';
import { historyAttachments, readableText } from '../api/threads';
import { exchangeProcessesFromHistory } from './process-steps';
import type { ChatTurn } from './turn-reducer';

/** Rows asked for per history request (the server clamps to 1..200). */
export const HISTORY_PAGE_SIZE = 50;

/**
 * Older pages one "Show earlier" may read past when every row they hold is
 * newer than the rows on screen (see `olderHistoryRows`). The offset reached
 * is kept, so the next request carries on from there.
 */
export const OLDER_PAGE_HOPS = 5;

/** Prefix of turn ids that come from history rows (live turns use `u-` / `a-` / …). */
const HISTORY_ID_PREFIX = 'hist:';

/** Where the next older page starts, or null when the server has nothing older. */
export function nextHistoryOffset(offset: number, limit: number, hasMore: boolean): number | null {
  return hasMore ? offset + limit : null;
}

/**
 * Identity of a history row across pages. Rows carry the server message id;
 * the fallback (role, time, content) only has to tell apart the rows of one
 * thread.
 */
export function historyRowKey(row: HistoryMessage): string {
  if (typeof row.id === 'string' && row.id.length > 0) {
    return `id:${row.id}`;
  }
  return `row:${row.role}:${row.created_at ?? ''}:${JSON.stringify(row.content)}`;
}

/**
 * Join two runs of rows, `older` in front. Both are oldest-first; a row in
 * both keeps the `newer` copy. Used to lay the newest page over the rows
 * already read when history is read again.
 */
export function joinHistoryRows(
  older: HistoryMessage[],
  newer: HistoryMessage[],
): HistoryMessage[] {
  const held = new Set(newer.map(historyRowKey));
  const fresh: HistoryMessage[] = [];
  for (const row of older) {
    const key = historyRowKey(row);
    if (!held.has(key)) {
      held.add(key);
      fresh.push(row);
    }
  }
  return fresh.length === 0 ? newer : [...fresh, ...newer];
}

/** Server time of a row in ms, when it sent one. */
function rowTime(row: HistoryMessage): number | null {
  return typeof row.timestamp === 'number' && Number.isFinite(row.timestamp) ? row.timestamp : null;
}

/**
 * The rows of an older page that come before every row already held (both
 * oldest-first). Offsets count from the newest stored row, so every row
 * stored since the first read — this session's turns, on screen under live
 * ids rather than history ids — moves the pages toward the present: a page
 * can repeat held rows, or hold only rows newer than any held. Rows are cut
 * at the oldest held row when the page contains it, otherwise by server
 * time; a row already held is never returned. An empty result while the
 * server has more means the page is all newer rows: read the next one.
 */
export function olderHistoryRows(page: HistoryMessage[], held: HistoryMessage[]): HistoryMessage[] {
  if (held.length === 0) {
    return page;
  }
  const oldest = held[0];
  const anchor = page.findIndex(row => historyRowKey(row) === historyRowKey(oldest));
  let candidates = page;
  if (anchor >= 0) {
    candidates = page.slice(0, anchor);
  } else {
    const limit = rowTime(oldest);
    if (limit !== null) {
      // Equal times are kept: rows of one exchange can share a timestamp,
      // and the id check below still drops a held one.
      candidates = page.filter(row => {
        const time = rowTime(row);
        return time === null || time <= limit;
      });
    }
  }
  const heldKeys = new Set(held.map(historyRowKey));
  return candidates.filter(row => !heldKeys.has(historyRowKey(row)));
}

/**
 * Transcript turns for the rows read so far (oldest-first). Ids come from the
 * server message id, or from the row's distance to the newest row read —
 * both stay the same when older rows are joined in front, so list keys are
 * stable across pages and never collide.
 */
export function replayTurnsFromHistory(agentId: string, rows: HistoryMessage[]): ChatTurn[] {
  const exchangeProcesses = exchangeProcessesFromHistory(rows);
  const turns: ChatTurn[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const m = rows[i];
    if (m.role !== 'user' && m.role !== 'assistant') {
      continue;
    }
    const text = readableText(m.content);
    const attachments = m.role === 'user' ? historyAttachments(agentId, m) : undefined;
    if (!text && (attachments === undefined || attachments.length === 0)) {
      continue;
    }
    const id =
      typeof m.id === 'string' && m.id.length > 0
        ? `${HISTORY_ID_PREFIX}${m.id}`
        : `${HISTORY_ID_PREFIX}@${rows.length - i}`;
    if (m.status === 'error') {
      turns.push({ kind: 'error', id, text: text || (attachments?.[0]?.filename ?? '') });
    } else if (m.role === 'user') {
      turns.push({ kind: 'user', id, text, attachments });
    } else {
      turns.push({ kind: 'assistant', id, text, process: exchangeProcesses.get(i) });
    }
  }
  return turns;
}

/**
 * Put a rebuilt history transcript under the turns on screen. Turns the
 * screen already has keep their place (history turns take the rebuilt copy:
 * an exchange cut by the old page edge now has its full process); turns new
 * to the screen are older ones and go in front. Live turns are untouched.
 */
export function prependHistoryTurns(current: ChatTurn[], rebuilt: ChatTurn[]): ChatTurn[] {
  const onScreen = new Set(current.map(t => t.id));
  const byId = new Map(rebuilt.map(t => [t.id, t] as const));
  const older = rebuilt.filter(t => !onScreen.has(t.id));
  let changed = older.length > 0;
  const kept = current.map(t => {
    const fresh = t.id.startsWith(HISTORY_ID_PREFIX) ? byId.get(t.id) : undefined;
    if (!fresh || sameProcess(t, fresh)) {
      // Unchanged turns keep their identity so memoized rows skip re-rendering.
      return t;
    }
    changed = true;
    return fresh;
  });
  return changed ? [...older, ...kept] : current;
}

function sameProcess(a: ChatTurn, b: ChatTurn): boolean {
  if (a.kind !== 'assistant' || b.kind !== 'assistant') {
    return a.kind === b.kind;
  }
  return (
    a.process?.tools === b.process?.tools &&
    a.process?.thinking === b.process?.thinking &&
    a.process?.steps.length === b.process?.steps.length
  );
}
