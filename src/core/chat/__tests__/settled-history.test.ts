import type { HistoryMessage, ServerFrame } from '../../api/types';
import { turnsFromHistory } from '../history-turns';
import { readSettledPage, settledHistory, shouldReadSettledHistory } from '../settled-history';
import { initialChatTurnState, reduceChatTurn, type ChatTurnState } from '../turn-reducer';

const user = (id: string, text: string): HistoryMessage => ({
  id,
  role: 'user',
  content: [{ type: 'text', text }],
});
const middle = '中间第一段。\n\n**2. 第二节**\n\n中间第二段。';
const head = '开头一。\n\n开头二。\n\n**1. 第一节**\n\n';
const tail = '\n\n结尾一。\n\n结尾二。';
const prompt = user('q', '请分段说明');
const answer: HistoryMessage = {
  id: 'a',
  role: 'assistant',
  content: [
    { type: 'thinking', thinking: '整理段落' },
    ...[head, middle, tail].map(text => ({ type: 'text' as const, text })),
  ],
};
const old = [user('prior-q', '请分段说明'), { ...answer, id: 'prior-a' }];
const frame = (state: ChatTurnState, value: ServerFrame) =>
  reduceChatTurn(state, {
    type: 'frame',
    frame: value,
    defaults: { hitlTitle: '', sendFailed: '' },
  });
const opened = (rows: HistoryMessage[] = [], turnActive = false) =>
  reduceChatTurn(initialChatTurnState(), {
    type: 'historyLoaded',
    threadId: 'thread',
    rows,
    turns: turnsFromHistory('agent', rows),
    turnActive,
  });
const onlyMiddle = (state: ChatTurnState) =>
  reduceChatTurn(state, { type: 'flushTokens', delta: middle });

it.each<ServerFrame>([
  { type: 'done' },
  { type: 'turn.ended', turn_id: 'turn', failed: false },
  { type: 'turn_status', active: false },
  { type: 'error', message: 'interrupted' },
])('reads history when $type settles the stream', value => {
  expect(frame(opened(), value).needsSettledHistory).toBe(true);
});

it('does not treat a pause, team continuation or an active subscription as a finished reply', () => {
  expect(shouldReadSettledHistory({ type: 'turn.ended', hitl_paused: true })).toBe(false);
  expect(shouldReadSettledHistory({ type: 'done', team_member_continuing: true })).toBe(false);
  expect(shouldReadSettledHistory({ type: 'turn_status', active: true })).toBe(false);
});

it.each(['local', 'joined', 'active baseline'] as const)(
  'restores both ends and thinking exactly once for a %s reply',
  path => {
    let state = opened(old, path === 'joined');
    if (path === 'local') state = reduceChatTurn(state, { type: 'userSend', text: '请分段说明' });
    if (path === 'active baseline') state = frame(state, { type: 'turn_status', active: true });
    state = frame(onlyMiddle(state), { type: 'turn_status', active: false });
    expect(state.streaming).toBe(false);
    expect(state.turns.at(-1)).toMatchObject({ kind: 'assistant', text: middle });
    expect(state.turns.at(-1)).not.toHaveProperty('process.thinking');
    expect(state.needsSettledHistory).toBe(true);
    for (const projected of [old, [...old, prompt]]) {
      expect(settledHistory('agent', projected, state)).toBeNull();
    }
    const stored = settledHistory('agent', [...old, prompt, answer], state);
    if (!stored) throw new Error('Expected the projected answer');
    const updated = reduceChatTurn(state, {
      type: 'settledHistoryLoaded',
      threadId: 'thread',
      previous: state,
      ...stored,
    });
    expect(updated.turns.map(turn => turn.id)).toEqual([
      'hist:prior-q',
      'hist:prior-a',
      'hist:q',
      'hist:a',
    ]);
    expect(updated.turns.at(-1)).toMatchObject({
      text: head + middle + tail,
      process: { thinking: 1 },
    });
    expect(updated.needsSettledHistory).toBe(false);
    if (path === 'local') expect(updated.expandedPrompt).toBe('hist:q');
    expect(updated.historyRows).toEqual([...old, prompt, answer]);
  },
);

it('preserves a queued follow-up and rejects a read belonging to another thread or earlier transcript', () => {
  const state = frame(
    onlyMiddle(reduceChatTurn(opened(), { type: 'userSend', text: '请分段说明' })),
    { type: 'done' },
  );
  const stored = settledHistory('agent', [prompt, answer], state);
  if (!stored) throw new Error('Expected a snapshot');
  const action = {
    type: 'settledHistoryLoaded' as const,
    threadId: 'thread',
    previous: state,
    ...stored,
  };
  expect(reduceChatTurn(state, { ...action, threadId: 'elsewhere' })).toBe(state);
  const next = reduceChatTurn(state, { type: 'userSend', text: '请分段说明' });
  expect(reduceChatTurn(next, action)).toBe(next);
  const ended = frame(onlyMiddle(next), { type: 'turn.ended' });
  expect(settledHistory('agent', [prompt, answer], ended)).toBeNull();
  const full = settledHistory(
    'agent',
    [prompt, answer, user('q2', '请分段说明'), { ...answer, id: 'a2' }],
    ended,
  );
  expect(full?.turns.map(row => row.id)).toEqual(['hist:q', 'hist:a', 'hist:q2', 'hist:a2']);
});

it('recovers a reply when every token was missed and ignores an intermediate tool row', () => {
  const state = frame(reduceChatTurn(opened(old), { type: 'userSend', text: '请分段说明' }), {
    type: 'turn_status',
    active: false,
  });
  const tool: HistoryMessage = {
    role: 'assistant',
    content: [
      { type: 'text', text: 'checking' },
      { type: 'tool_use', name: 'lookup', id: 'tool', input: {} },
    ],
  };
  expect(settledHistory('agent', [...old, prompt, tool], state)).toBeNull();
  expect(
    settledHistory('agent', [...old, prompt, tool, answer], state)?.turns.at(-1),
  ).toMatchObject({ text: head + middle + tail });
});

it('accepts an interrupted HITL reply from the idle history and keeps an unpersisted decision in place', () => {
  let state = reduceChatTurn(opened(), { type: 'userSend', text: '请分段说明' });
  state = reduceChatTurn(state, { type: 'hitlDecide', userMessage: 'continue' });
  state = onlyMiddle(state);
  const updated = reduceChatTurn(state, {
    type: 'reconciledIdle',
    agentId: 'agent',
    threadId: 'thread',
    messages: [prompt, answer],
  });
  expect(updated.busy).toBe(false);
  expect(updated.turns.map(row => (row.kind === 'hitl' ? '' : row.text))).toEqual([
    '请分段说明',
    'continue',
    head + middle + tail,
  ]);
  expect(settledHistory('agent', [prompt, answer], updated)?.turns).toEqual(updated.turns);
});

it('does not attach reasoning or tokens to the previous answer when output beats the subscribe status', () => {
  const state = opened(old);
  let live = frame(state, { type: 'reasoning', content: 'new reasoning' });
  live = onlyMiddle(live);
  live = frame(live, { type: 'turn_status', active: true });
  expect(live.turns.slice(0, 2)).toEqual(state.turns);
  expect(live.turns.at(-1)).toMatchObject({ text: middle, process: { thinking: 1 } });
  live = frame(live, { type: 'done' });
  live = frame(live, { type: 'turn_status', active: true });
  expect(live.turns).toHaveLength(3);
  live = frame(live, { type: 'turn_status', active: false });
  expect(settledHistory('agent', [...old, prompt, answer], live)?.turns).toHaveLength(4);
});

it('uses the echoed message id to distinguish identical prompts after a missed exchange', () => {
  let state = reduceChatTurn(opened(), { type: 'userSend', text: '请分段说明' });
  state = frame(state, { type: 'user', message_id: 'q', content: '请分段说明' });
  state = frame(onlyMiddle(state), { type: 'done' });
  expect(settledHistory('agent', old, state)).toBeNull();
  expect(settledHistory('agent', [...old, prompt, answer], state)?.expandedPrompt).toBe('hist:q');
});

it('keeps older id-less rows and their selection when a new answer changes their positions from the end', () => {
  const earlier = old.map(row => ({ ...row, id: undefined }));
  let state = reduceChatTurn(opened(earlier), { type: 'userSend', text: '请分段说明' });
  state = frame(onlyMiddle(state), { type: 'done' });
  state = reduceChatTurn(state, { type: 'togglePrompt', id: 'hist:@2' });
  const updated = settledHistory('agent', [...earlier, prompt, answer], state);
  expect(updated?.turns.map(row => row.id)).toEqual(['hist:@4', 'hist:@3', 'hist:q', 'hist:a']);
  expect(updated?.expandedPrompt).toBe('hist:@4');
});

it('reads back to the previous snapshot across page boundaries and honours cancellation', async () => {
  const controller = new AbortController();
  const read = jest.fn((offset: number) =>
    Promise.resolve({
      thread_id: 'thread',
      messages: offset ? [old[1], prompt] : [answer],
      limit: 2,
      offset,
      has_more: true,
      next_cursor: null,
      turn_active: false,
      hitl_pending: null,
    }),
  );
  const page = await readSettledPage(read, old, controller.signal);
  expect(read.mock.calls).toEqual([[0], [2]]);
  expect(page?.messages).toEqual([old[1], prompt, answer]);
  controller.abort();
  expect(await readSettledPage(read, old, controller.signal)).toBeNull();
});

it('can recover a missing prompt when the first frame after an empty history is already a token', () => {
  const state = frame(onlyMiddle(opened()), { type: 'turn_status', active: false });
  expect(settledHistory('agent', [prompt, answer], state)?.turns.map(row => row.id)).toEqual([
    'hist:q',
    'hist:a',
  ]);
});

it('keeps retrying a stale history after a stop timeout even with an error row below the fragment', () => {
  let state = onlyMiddle(reduceChatTurn(opened(old), { type: 'userSend', text: '请分段说明' }));
  state = reduceChatTurn(state, { type: 'stopTimedOut', message: 'timeout' });
  expect(state.needsSettledHistory).toBe(true);
  expect(settledHistory('agent', old, state)).toBeNull();
  const stored = settledHistory('agent', [...old, prompt, answer], state);
  expect(stored?.turns.at(-2)).toMatchObject({ text: head + middle + tail });
  expect(stored?.turns.at(-1)).toMatchObject({ kind: 'error', text: 'timeout' });
});
