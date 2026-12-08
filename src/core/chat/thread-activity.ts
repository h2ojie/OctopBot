/**
 * What a conversation is doing right now, as the drawer shows it. Pure, so
 * the server snapshot, the live reports of the thread on screen and the
 * group roll-up are mapped the same way everywhere and tested in one place.
 */

/**
 * `idle` has no marker. `replying`: a turn is still running server-side.
 * `needsAnswer`: the turn is paused on an approval or a question.
 */
export type ThreadActivity = 'idle' | 'replying' | 'needsAnswer';

const RANK: Record<ThreadActivity, number> = { idle: 0, replying: 1, needsAnswer: 2 };

/**
 * Activity from a thread-list row (`turn_active`, `awaiting_user`). Anything
 * but a literal `true` counts as off, so an older server that leaves a field
 * out reads as idle. A pending approval wins over a running turn: while it
 * waits, only the person can move the conversation on.
 */
export function threadActivityFromSummary(row: {
  turn_active?: unknown;
  awaiting_user?: unknown;
}): ThreadActivity {
  if (row.awaiting_user === true) {
    return 'needsAnswer';
  }
  return row.turn_active === true ? 'replying' : 'idle';
}

/** Activity of the conversation on screen, from its live chat state. */
export function liveThreadActivity(state: { streaming: boolean; hitl: unknown }): ThreadActivity {
  if (state.hitl !== null && state.hitl !== undefined) {
    return 'needsAnswer';
  }
  return state.streaming ? 'replying' : 'idle';
}

/** The most pressing of several activities (an expert group's roll-up). */
export function strongestActivity(activities: Iterable<ThreadActivity>): ThreadActivity {
  let strongest: ThreadActivity = 'idle';
  for (const activity of activities) {
    if (RANK[activity] > RANK[strongest]) {
      strongest = activity;
    }
  }
  return strongest;
}

/**
 * Agents with at least one conversation that is not idle — the only lists
 * the drawer needs to re-read to see those states end.
 */
export function agentsWithActivity(
  groups: readonly { agentId: string; items: readonly { activity: ThreadActivity }[] }[],
): string[] {
  return groups
    .filter(group => group.items.some(item => item.activity !== 'idle'))
    .map(group => group.agentId);
}

/**
 * Sets one conversation's activity. Returns the same array when nothing
 * changes, so a repeated report does not re-render the drawer.
 */
export function withThreadActivity<T extends { threadId: string; activity: ThreadActivity }>(
  items: T[],
  threadId: string,
  activity: ThreadActivity,
): T[] {
  if (!items.some(item => item.threadId === threadId && item.activity !== activity)) {
    return items;
  }
  return items.map(item => (item.threadId === threadId ? { ...item, activity } : item));
}
