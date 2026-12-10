import type { HistoryMessage } from '../../api/types';
import {
  historyRowKey,
  joinHistoryRows,
  nextHistoryOffset,
  OLDER_PAGE_HOPS,
  olderHistoryRows,
  prependHistoryTurns,
  replayTurnsFromHistory,
} from '../history-paging';
import { initialChatTurnState, reduceChatTurn, type ChatTurn } from '../turn-reducer';

function user(id: string | undefined, text: string): HistoryMessage {
  return { id, role: 'user', content: [{ type: 'text', text }] };
}

function assistant(id: string | undefined, text: string): HistoryMessage {
  return { id, role: 'assistant', content: [{ type: 'text', text }] };
}

function toolCall(id: string, name: string): HistoryMessage {
  return {
    id,
    role: 'assistant',
    content: [{ type: 'tool_use', name, id: `call-${id}`, input: {} }],
  };
}

function toolResult(id: string, name: string): HistoryMessage {
  return {
    id,
    role: 'tool',
    content: [{ type: 'tool_result', id: `call-${id}`, name, output: 'ok' }],
  };
}

describe('nextHistoryOffset', () => {
  it('advances by the page size, not by the rows that could be shown', () => {
    expect(nextHistoryOffset(0, 50, true)).toBe(50);
    expect(nextHistoryOffset(50, 50, true)).toBe(100);
  });

  it('stops when the server has nothing older', () => {
    expect(nextHistoryOffset(50, 50, false)).toBeNull();
  });
});

describe('historyRowKey', () => {
  it('prefers the server id', () => {
    expect(historyRowKey(user('m-1', 'hi'))).toBe('id:m-1');
  });

  it('falls back to role, time and content', () => {
    const a = { ...user(undefined, 'hi'), created_at: '2026-01-01T00:00:00Z' };
    const b = { ...user(undefined, 'hi'), created_at: '2026-01-01T00:01:00Z' };
    expect(historyRowKey(a)).not.toBe(historyRowKey(b));
    expect(historyRowKey(a)).toBe(historyRowKey({ ...a }));
    expect(historyRowKey({ ...a, timestamp: 100 })).not.toBe(
      historyRowKey({ ...a, timestamp: 200 }),
    );
  });
});

describe('joinHistoryRows', () => {
  it('puts an older page in front', () => {
    const newer = [user('m-3', 'c'), assistant('m-4', 'd')];
    const older = [user('m-1', 'a'), assistant('m-2', 'b')];
    expect(joinHistoryRows(older, newer).map(r => r.id)).toEqual(['m-1', 'm-2', 'm-3', 'm-4']);
  });

  it('drops rows already held when offsets shifted', () => {
    const newer = [user('m-3', 'c'), assistant('m-4', 'd')];
    const older = [assistant('m-2', 'b'), user('m-3', 'c'), assistant('m-4', 'd')];
    expect(joinHistoryRows(older, newer).map(r => r.id)).toEqual(['m-2', 'm-3', 'm-4']);
  });

  it('returns the held rows untouched when the page is all overlap', () => {
    const newer = [user('m-3', 'c')];
    expect(joinHistoryRows([user('m-3', 'c')], newer)).toBe(newer);
  });
});

describe('olderHistoryRows', () => {
  const at = (row: HistoryMessage, timestamp: number): HistoryMessage => ({ ...row, timestamp });

  it('cuts the page at the oldest row held', () => {
    const held = [user('m-3', 'c'), assistant('m-4', 'd')];
    const page = [user('m-1', 'a'), assistant('m-2', 'b'), user('m-3', 'c')];
    expect(olderHistoryRows(page, held).map(r => r.id)).toEqual(['m-1', 'm-2']);
  });

  it('drops rows newer than everything held when the page misses it', () => {
    const held = [at(user('m-3', 'c'), 3000)];
    const page = [at(user('m-9', 'this session'), 9000), at(assistant('m-10', 'live'), 9500)];
    expect(olderHistoryRows(page, held)).toEqual([]);
  });

  it('keeps rows that share the oldest held time unless they are held', () => {
    const held = [at(toolResult('m-3', 'ls'), 3000), at(assistant('m-4', 'd'), 3000)];
    const page = [at(user('m-1', 'go'), 2000), at(toolCall('m-2', 'ls'), 3000)];
    expect(olderHistoryRows(page, held).map(r => r.id)).toEqual(['m-1', 'm-2']);
  });

  it('falls back to dropping held rows when nothing tells the order', () => {
    const held = [user('m-3', 'c'), assistant('m-4', 'd')];
    const page = [user('m-1', 'a'), assistant('m-4', 'd')];
    expect(olderHistoryRows(page, held).map(r => r.id)).toEqual(['m-1']);
  });

  it('takes the whole page when nothing is held', () => {
    const page = [user('m-1', 'a')];
    expect(olderHistoryRows(page, [])).toBe(page);
  });

  describe('against a server that pages by offset', () => {
    // Stored rows oldest-first; the server reads newest-first by offset.
    const stored: HistoryMessage[] = [];
    const store = (count: number) => {
      for (let i = 0; i < count; i += 1) {
        const n = stored.length;
        stored.push(at(n % 2 === 0 ? user(`m-${n}`, `q${n}`) : assistant(`m-${n}`, `a${n}`), n));
      }
    };
    const read = (offset: number, limit: number) => {
      const end = stored.length - offset;
      return {
        messages: stored.slice(Math.max(0, end - limit), Math.max(0, end)),
        hasMore: end - limit > 0,
      };
    };
    // The screen's loop: read on until a page has older rows, at most OLDER_PAGE_HOPS.
    const showEarlier = (held: HistoryMessage[], offset: number, limit: number) => {
      let next: number | null = offset;
      for (let hop = 0; hop < OLDER_PAGE_HOPS && next !== null; hop += 1) {
        const page = read(next, limit);
        const older = olderHistoryRows(page.messages, held);
        next = nextHistoryOffset(next, limit, page.hasMore);
        if (older.length > 0) {
          return { rows: [...older, ...held], next };
        }
      }
      return { rows: held, next };
    };

    beforeEach(() => {
      stored.length = 0;
    });

    it('reads older rows only, with no gap, after this session stored more than a page', () => {
      store(200);
      const first = read(0, 50);
      // This session sends turns: 120 rows land on screen under live ids.
      store(120);
      let held = first.messages;
      let next: number | null = nextHistoryOffset(0, 50, first.hasMore);
      while (next !== null) {
        const step = showEarlier(held, next, 50);
        held = step.rows;
        next = step.next;
      }
      // Every row before the first read, once, in order; none of this session's.
      expect(held.map(r => r.id)).toEqual(stored.slice(0, 200).map(r => r.id));
    });

    it('drops the overlap after this session stored less than a page', () => {
      store(120);
      const first = read(0, 50);
      store(10);
      const step = showEarlier(first.messages, 50, 50);
      expect(step.rows.map(r => r.id)).toEqual(stored.slice(30, 120).map(r => r.id));
      expect(step.next).toBe(100);
    });
  });
});

describe('replayTurnsFromHistory', () => {
  it('derives turn ids from server ids', () => {
    const turns = replayTurnsFromHistory('main', [user('m-1', 'q'), assistant('m-2', 'a')]);
    expect(turns.map(t => t.id)).toEqual(['hist:m-1', 'hist:m-2']);
  });

  it('keeps id-less turn ids stable when older rows join in front', () => {
    const newest = [user(undefined, 'q2'), assistant(undefined, 'a2')];
    const first = replayTurnsFromHistory('main', newest);
    const joined = joinHistoryRows([user(undefined, 'q1'), assistant(undefined, 'a1')], newest);
    const second = replayTurnsFromHistory('main', joined);
    expect(second.slice(2).map(t => t.id)).toEqual(first.map(t => t.id));
    expect(new Set(second.map(t => t.id)).size).toBe(4);
  });

  it('skips tool rows and empty assistant rows', () => {
    const turns = replayTurnsFromHistory('main', [
      user('m-1', 'list files'),
      toolCall('m-2', 'ls'),
      toolResult('m-3', 'ls'),
      assistant('m-4', 'done'),
    ]);
    expect(turns.map(t => t.kind)).toEqual(['user', 'assistant']);
    const answer = turns[1];
    expect(answer.kind === 'assistant' ? answer.process?.tools : null).toBe(1);
  });

  it('marks error rows', () => {
    const turns = replayTurnsFromHistory('main', [
      { ...assistant('m-1', 'model failed'), status: 'error' },
    ]);
    expect(turns[0]).toMatchObject({ kind: 'error', text: 'model failed' });
  });
});

describe('prependHistoryTurns', () => {
  it('puts older turns in front and keeps live turns after', () => {
    const current: ChatTurn[] = [
      { kind: 'user', id: 'hist:m-3', text: 'c' },
      { kind: 'assistant', id: 'hist:m-4', text: 'd' },
      { kind: 'user', id: 'u-1', text: 'live' },
    ];
    const rebuilt = replayTurnsFromHistory('main', [
      user('m-1', 'a'),
      assistant('m-2', 'b'),
      user('m-3', 'c'),
      assistant('m-4', 'd'),
    ]);
    const merged = prependHistoryTurns(current, rebuilt);
    expect(merged.map(t => t.id)).toEqual(['hist:m-1', 'hist:m-2', 'hist:m-3', 'hist:m-4', 'u-1']);
    // Unchanged turns keep their identity.
    expect(merged[2]).toBe(current[0]);
    expect(merged[4]).toBe(current[2]);
  });

  it('completes the process of an exchange cut by the page edge', () => {
    // The first page started after the user prompt and its first tool call.
    const firstPage = [toolResult('m-3', 'ls'), toolCall('m-4', 'cat'), assistant('m-5', 'done')];
    const current = replayTurnsFromHistory('main', firstPage);
    const all = joinHistoryRows([user('m-1', 'go'), toolCall('m-2', 'ls')], firstPage);
    const merged = prependHistoryTurns(current, replayTurnsFromHistory('main', all));
    expect(merged.map(t => t.id)).toEqual(['hist:m-1', 'hist:m-5']);
    const answer = merged[1];
    expect(answer.kind === 'assistant' ? answer.process?.tools : null).toBe(2);
  });

  it('returns the same array when nothing changed', () => {
    const current = replayTurnsFromHistory('main', [user('m-1', 'a')]);
    expect(prependHistoryTurns(current, replayTurnsFromHistory('main', [user('m-1', 'a')]))).toBe(
      current,
    );
  });
});

describe('olderHistoryLoaded', () => {
  it('prepends for the thread on screen and ignores another thread', () => {
    let state = reduceChatTurn(initialChatTurnState(), { type: 'threadReady', threadId: 't' });
    state = reduceChatTurn(state, {
      type: 'historyLoaded',
      threadId: 't',
      rows: [user('m-3', 'c')],
      turns: replayTurnsFromHistory('main', [user('m-3', 'c')]),
    });
    const older = [user('m-1', 'a')];
    const other = reduceChatTurn(state, {
      type: 'olderHistoryLoaded',
      threadId: 'x',
      agentId: 'main',
      older,
    });
    expect(other).toBe(state);
    state = reduceChatTurn(state, {
      type: 'olderHistoryLoaded',
      threadId: 't',
      agentId: 'main',
      older,
    });
    expect(state.turns.map(t => t.id)).toEqual(['hist:m-1', 'hist:m-3']);
  });
});

it('keeps a later live prompt even when the older page contains the same words', () => {
  const live = { kind: 'user', id: 'u-1', text: 'again' } as const;
  const state = { ...initialChatTurnState(), threadId: 't', turns: [live] };
  const updated = reduceChatTurn(state, {
    type: 'olderHistoryLoaded',
    threadId: 't',
    agentId: 'a',
    older: [user('old', 'again')],
  });
  expect(updated.turns.map(row => row.id)).toEqual(['hist:old', 'u-1']);
});
