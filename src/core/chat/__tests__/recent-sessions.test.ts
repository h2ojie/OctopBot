import {
  selectRecentSessions,
  type SessionGroup,
  type SessionThread,
} from '@/core/chat/recent-sessions';

const thread = (
  threadId: string,
  lastActive: number | null,
  title = '',
  pinned = false,
): SessionThread => ({
  threadId,
  lastActive,
  title,
  pinned,
  unreadCount: 2,
  activity: 'needsAnswer',
});
const group = (agentId: string, ...items: SessionThread[]): SessionGroup => ({
  agentId,
  name: agentId,
  items,
});

it('interleaves experts by activity, keeps metadata and leaves the drawer order untouched', () => {
  const first = group('first', thread('old', 2, 'Older', true), thread('new', 8));
  const second = {
    ...group('second', thread('other', 4, 'Other')),
    iconName: 'book',
    iconUrl: '/avatar',
    color: 'blue',
    bridge: true,
    bridgeConnectionName: 'Peer',
  };
  const recent = selectRecentSessions([first, second]);
  expect(recent.map(item => item.threadId)).toEqual(['new', 'other', 'old']);
  expect(recent[1]).toEqual({
    ...second.items[0],
    agentId: 'second',
    agentName: 'second',
    iconName: 'book',
    iconUrl: '/avatar',
    color: 'blue',
    bridge: true,
    bridgeConnectionName: 'Peer',
  });
  expect(first.items[0].threadId).toBe('old');
});

it('places unknown times last and breaks ties by pin, title, thread and expert IDs', () => {
  const groups = [
    group(
      'b',
      thread('same', 4, 'A'),
      thread('later-id', 4, 'Z'),
      thread('unknown', null, '', true),
    ),
    group(
      'a',
      thread('same', 4, 'A'),
      thread('before', 4, 'A'),
      thread('pin', 4, 'Z', true),
      thread('untimed', null),
    ),
  ];
  const ids = (input: SessionGroup[]) =>
    selectRecentSessions(input).map(row => [row.threadId, row.agentId]);
  expect(ids(groups)).toEqual([
    ['pin', 'a'],
    ['before', 'a'],
    ['same', 'a'],
    ['same', 'b'],
    ['later-id', 'b'],
    ['unknown', 'b'],
    ['untimed', 'a'],
  ]);
  expect(ids(groups.toReversed())).toEqual(ids(groups));
});

it('takes the newest twenty across the tree and accepts a smaller or empty window', () => {
  const groups = [group('a', ...Array.from({ length: 32 }, (_, i) => thread(String(i), i)))];
  expect(selectRecentSessions(groups).map(item => item.lastActive)).toEqual(
    Array.from({ length: 20 }, (_, i) => 31 - i),
  );
  expect(selectRecentSessions(groups, 99)).toHaveLength(20);
  expect(selectRecentSessions(groups, 2)).toHaveLength(2);
  expect(selectRecentSessions(groups, -1)).toEqual([]);
  expect(selectRecentSessions([])).toEqual([]);
});
