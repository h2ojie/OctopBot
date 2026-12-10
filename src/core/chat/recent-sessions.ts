import type { ThreadActivity } from '@/core/chat/thread-activity';

export interface SessionThread {
  threadId: string;
  title: string;
  pinned: boolean;
  unreadCount: number;
  /** Epoch milliseconds, or null when the server has no timestamp. */
  lastActive: number | null;
  activity: ThreadActivity;
}

interface SessionExpert {
  agentId: string;
  iconName?: string | null;
  iconUrl?: string | null;
  color?: string | null;
  bridge?: boolean;
  bridgeConnectionName?: string;
}

export interface SessionGroup extends SessionExpert {
  name: string;
  items: SessionThread[];
}

export interface RecentSession extends SessionExpert, SessionThread {
  agentName: string;
}

export const RECENT_SESSIONS_PAGE_SIZE = 20;

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortedRecentSessions(groups: readonly SessionGroup[]): RecentSession[] {
  return groups
    .flatMap(({ agentId, name, iconName, iconUrl, color, bridge, bridgeConnectionName, items }) =>
      items.map(thread => ({
        ...thread,
        agentId,
        agentName: name,
        iconName,
        iconUrl,
        color,
        bridge,
        bridgeConnectionName,
      })),
    )
    .sort(
      (a, b) =>
        (b.lastActive ?? -Infinity) - (a.lastActive ?? -Infinity) ||
        Number(b.pinned) - Number(a.pinned) ||
        compareText(a.title, b.title) ||
        compareText(a.threadId, b.threadId) ||
        compareText(a.agentId, b.agentId),
    );
}

export function selectRecentSessions(
  groups: readonly SessionGroup[],
  limit = RECENT_SESSIONS_PAGE_SIZE,
): RecentSession[] {
  return sortedRecentSessions(groups).slice(0, Math.max(0, limit));
}
