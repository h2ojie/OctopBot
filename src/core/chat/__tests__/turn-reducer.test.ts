import {
  endsStopWait,
  initialChatTurnState,
  mergeHistoryTurns,
  parseHitlRequest,
  reduceChatTurn,
  type ChatTurn,
} from '../turn-reducer';

describe('reduceChatTurn', () => {
  it('ignores frames for a different thread_id', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'threadReady',
      threadId: 't-1',
    });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: { type: 'token', content: 'hi', thread_id: 't-other' },
      defaults: { hitlTitle: 'HITL', sendFailed: 'failed' },
    });
    expect(state.streaming).toBe(false);
    expect(state.turns).toHaveLength(0);
  });

  it('accepts frames without thread_id or matching thread_id', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'threadReady',
      threadId: 't-1',
    });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: { type: 'turn.started', turn_id: 'u1', seq: 1, phase: 'run', thread_id: 't-1' },
      defaults: { hitlTitle: 'HITL', sendFailed: 'failed' },
    });
    expect(state.streaming).toBe(true);
    expect(state.busy).toBe(true);
  });

  it('marks busy on userSend and clears on terminal done', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'userSend',
      text: 'hello',
    });
    expect(state.busy).toBe(true);
    expect(state.turns[0]).toMatchObject({ kind: 'user', text: 'hello' });
    state = reduceChatTurn(state, {
      type: 'flushTokens',
      delta: 'world',
    });
    expect(state.turns[1]).toMatchObject({ kind: 'assistant', text: 'world' });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: { type: 'done' },
      defaults: { hitlTitle: 'HITL', sendFailed: 'failed' },
    });
    expect(state.busy).toBe(false);
    expect(state.streaming).toBe(false);
  });

  it('inserts a steer without resetting the answer that is still streaming', () => {
    let state = reduceChatTurn(initialChatTurnState(), { type: 'userSend', text: 'hello' });
    state = reduceChatTurn(state, { type: 'flushTokens', delta: 'world' });
    state = reduceChatTurn(state, {
      type: 'steerInserted',
      clientPendingId: 's-1',
      text: 'also this',
    });
    expect(state.streaming).toBe(true);
    expect(state.turns.map(turn => turn.kind)).toEqual(['user', 'assistant', 'user']);
    expect(state.turns[2]).toMatchObject({
      id: 'steer:s-1',
      steerPending: true,
      text: 'also this',
    });
    state = reduceChatTurn(state, { type: 'steerReleased' });
    expect(state.turns[2]).toMatchObject({ steerPending: false, text: 'also this' });
    state = reduceChatTurn(state, {
      type: 'steerSettled',
      text: 'also this',
      messageId: 'm-9',
    });
    expect(state.turns.map(turn => (turn.kind === 'user' ? turn.id : turn.kind))).toEqual([
      'u-1',
      'assistant',
      'm-9',
    ]);
  });

  it('ignores a steer echo that the steer session will settle', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'steerInserted',
      clientPendingId: 's-1',
      text: 'also this',
    });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: { type: 'user', content: 'also this', message_id: 'm-9', meta: { steer: true } },
      defaults: { hitlTitle: 'HITL', sendFailed: 'failed' },
    });
    expect(state.turns).toHaveLength(1);
    expect(state.turns[0]).toMatchObject({ id: 'steer:s-1' });
  });

  it('keeps busy after stopRequested until terminal frame', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'userSend',
      text: 'x',
    });
    state = reduceChatTurn(state, { type: 'stopRequested' });
    expect(state.busy).toBe(true);
    expect(state.stopRequested).toBe(true);
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: { type: 'turn.ended', turn_id: 'u1', failed: null },
      defaults: { hitlTitle: 'HITL', sendFailed: 'failed' },
    });
    expect(state.busy).toBe(false);
    expect(state.stopRequested).toBe(false);
  });

  it('merges history without wiping live assistant text on same thread', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'threadReady',
      threadId: 't-1',
    });
    state = reduceChatTurn(state, {
      type: 'userSend',
      text: 'live',
    });
    state = reduceChatTurn(state, { type: 'flushTokens', delta: 'partial' });
    const history: ChatTurn[] = [
      { kind: 'user', id: 'h-u', text: 'older' },
      { kind: 'assistant', id: 'h-a', text: 'reply' },
    ];
    state = reduceChatTurn(state, {
      type: 'historyLoaded',
      threadId: 't-1',
      turns: history,
    });
    expect(state.turns.map(t => (t.kind === 'hitl' ? t.summary : t.text))).toEqual([
      'older',
      'reply',
      'live',
      'partial',
    ]);
  });

  it('ignores stale history for another thread', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'threadReady',
      threadId: 't-1',
    });
    state = reduceChatTurn(state, {
      type: 'userSend',
      text: 'keep',
    });
    state = reduceChatTurn(state, {
      type: 'historyLoaded',
      threadId: 't-2',
      turns: [{ kind: 'user', id: 'x', text: 'other' }],
    });
    expect(state.turns).toHaveLength(1);
    expect(state.turns[0]).toMatchObject({ kind: 'user', text: 'keep' });
  });

  it('records HITL with pending_id and drops when missing', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'frame',
      frame: {
        type: 'hitl_required',
        request: { pending_id: 'p-1', message: 'Allow shell?', tool: 'bash' },
      },
      defaults: { hitlTitle: 'Confirm', sendFailed: 'failed' },
    });
    expect(state.hitl).toMatchObject({ pendingId: 'p-1', summary: 'Allow shell?' });
    expect(state.hitl?.detail).toContain('bash');
    expect(state.busy).toBe(true);

    state = reduceChatTurn(initialChatTurnState(), {
      type: 'frame',
      frame: {
        type: 'hitl_required',
        request: { pending_id: undefined as unknown as string },
      },
      defaults: { hitlTitle: 'Confirm', sendFailed: 'failed' },
    });
    expect(state.hitl).toBeNull();
  });

  it('honors turn_status.active', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'threadReady',
      threadId: 't-1',
    });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: { type: 'turn_status', thread_id: 't-1', active: true },
      defaults: { hitlTitle: 'HITL', sendFailed: 'failed' },
    });
    expect(state.busy).toBe(true);
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: { type: 'turn_status', thread_id: 't-1', active: false },
      defaults: { hitlTitle: 'HITL', sendFailed: 'failed' },
    });
    expect(state.busy).toBe(false);
  });
});

describe('turn timestamps', () => {
  it('stamps a sent message and a reply with the time their action carried', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'userSend',
      text: 'hi',
      at: 1_000,
    });
    state = reduceChatTurn(state, { type: 'flushTokens', delta: 'Hel', at: 2_000 });
    // Later deltas grow the same reply; it keeps the time its first token came.
    state = reduceChatTurn(state, { type: 'flushTokens', delta: 'lo', at: 9_000 });
    expect(
      state.turns.map(t => (t.kind === 'user' || t.kind === 'assistant' ? t.at : null)),
    ).toEqual([1_000, 2_000]);
  });

  it('stamps a user message echoed by the server', () => {
    const state = reduceChatTurn(initialChatTurnState(), {
      type: 'frame',
      frame: { type: 'user', content: 'from another device' },
      defaults: { hitlTitle: 'HITL', sendFailed: 'failed' },
      at: 5_000,
    });
    expect(state.turns).toEqual([
      expect.objectContaining({ kind: 'user', text: 'from another device', at: 5_000 }),
    ]);
  });
});

describe('mergeHistoryTurns', () => {
  it('appends only unseen live turns', () => {
    const history: ChatTurn[] = [{ kind: 'user', id: '1', text: 'a' }];
    const live: ChatTurn[] = [
      { kind: 'user', id: '1b', text: 'a' },
      { kind: 'assistant', id: '2', text: 'b' },
    ];
    expect(
      mergeHistoryTurns(live, history).map(t => (t.kind === 'hitl' ? t.summary : t.text)),
    ).toEqual(['a', 'b']);
  });
});

describe('endsStopWait', () => {
  it('matches every frame type that clears stopRequested in the reducer', () => {
    const terminal: Record<string, unknown>[] = [
      { type: 'turn.started', thread_id: 't-1' },
      { type: 'turn.resumed', thread_id: 't-1' },
      { type: 'turn.ended', thread_id: 't-1' },
      { type: 'done', thread_id: 't-1' },
      { type: 'error', thread_id: 't-1' },
      { type: 'hitl_required', thread_id: 't-1' },
      { type: 'turn_status', thread_id: 't-1', active: false },
      { type: 'turn_status', thread_id: 't-1' },
    ];
    for (const frame of terminal) {
      expect(endsStopWait(frame as never)).toBe(true);
    }
  });

  it('does not match streaming or non-terminal frames', () => {
    const nonTerminal: Record<string, unknown>[] = [
      { type: 'turn_status', thread_id: 't-1', active: true },
      { type: 'token', thread_id: 't-1', content: 'x' },
      { type: 'reasoning', thread_id: 't-1', content: 'x' },
    ];
    for (const frame of nonTerminal) {
      expect(endsStopWait(frame as never)).toBe(false);
    }
  });
});

describe('device tool approval turns', () => {
  it('renders an inline hitl card carrying the device call', () => {
    const state = reduceChatTurn(initialChatTurnState(), {
      type: 'deviceToolCall',
      callId: 'c-1',
      name: 'calendar.create_event',
      input: { title: 'X' },
      summary: 'Create event X',
    });
    expect(state.busy).toBe(true);
    expect(state.hitl?.deviceCall).toEqual({
      callId: 'c-1',
      name: 'calendar.create_event',
      input: { title: 'X' },
    });
    expect(state.turns.at(-1)).toMatchObject({ kind: 'hitl', pendingId: 'c-1' });
  });

  it('hitlDecide clears the inline card after the decision', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'deviceToolCall',
      callId: 'c-1',
      name: 'phone.dial',
      input: { number: '123' },
      summary: 'Dial 123',
    });
    state = reduceChatTurn(state, { type: 'hitlDecide' });
    expect(state.hitl).toBeNull();
    expect(state.turns.filter(t => t.kind === 'hitl')).toHaveLength(0);
  });
});

/** A pause that only asks a question — the `ask_user_question` action. */
const askPause = (questions: unknown, extra: Record<string, unknown> = {}) =>
  ({
    pending_id: 'p-1',
    action_requests: [{ name: 'ask_user_question', args: { questions } }],
    review_configs: [{ action_name: 'ask_user_question', allowed_decisions: ['respond'] }],
    ...extra,
  }) as never;

const askFrame = (questions: unknown) =>
  ({
    type: 'hitl_required',
    thread_id: 't-1',
    request: {
      pending_id: 'p-1',
      action_requests: [{ name: 'ask_user_question', args: { questions } }],
      review_configs: [{ action_name: 'ask_user_question', allowed_decisions: ['respond'] }],
    },
  }) as never;

describe('interactive HITL question cards', () => {
  it('parses an ask_user_question pause into a question card', () => {
    const parsed = parseHitlRequest(
      askPause([
        {
          question: 'Which database?',
          header: 'Database',
          options: [{ label: 'Postgres', description: 'Relational' }, { label: 'SQLite' }],
        },
      ]),
      'Confirmation needed',
      'Response needed',
    );
    expect(parsed.actionType).toBe('question');
    expect(parsed.questions).toHaveLength(1);
    expect(parsed.questions?.[0]).toMatchObject({
      question: 'Which database?',
      header: 'Database',
      multiSelect: false,
    });
    expect(parsed.questions?.[0]?.options?.map(o => o.label)).toEqual(['Postgres', 'SQLite']);
    expect(parsed.allowedDecisions).toEqual(['respond']);
    expect(parsed.actions).toEqual([{ name: 'ask_user_question', allowedDecisions: ['respond'] }]);
  });

  it('parses questions the model emitted as a JSON string', () => {
    const parsed = parseHitlRequest(
      askPause(JSON.stringify([{ question: 'Ship it?', options: [{ label: 'Yes' }] }])),
      'Confirmation needed',
    );
    expect(parsed.actionType).toBe('question');
    expect(parsed.questions?.[0]?.question).toBe('Ship it?');
    expect(parsed.questions?.[0]?.options).toEqual([{ label: 'Yes' }]);
  });

  it('keeps every question of a multi-question call', () => {
    const parsed = parseHitlRequest(
      askPause([
        { question: 'First?', options: [{ label: 'a' }] },
        { question: 'Second?', options: [{ label: 'b' }], multi_select: true },
      ]),
      'Confirmation needed',
    );
    expect(parsed.questions).toHaveLength(2);
    expect(parsed.questions?.[0]?.multiSelect).toBe(false);
    expect(parsed.questions?.[1]).toMatchObject({ question: 'Second?', multiSelect: true });
  });

  it('falls back to an approval card for an ordinary tool', () => {
    const parsed = parseHitlRequest(
      {
        pending_id: 'p-2',
        action_requests: [{ name: 'write_file', args: { path: '/tmp/x' } }],
        review_configs: [{ action_name: 'write_file', allowed_decisions: ['approve', 'reject'] }],
        message: 'Write the file?',
      },
      'Confirmation needed',
    );
    expect(parsed.actionType).toBe('approval');
    expect(parsed.allowedDecisions).toEqual(['approve', 'reject']);
    expect(parsed.actions).toHaveLength(1);
    expect(parsed.summary).toBe('Write the file?');
  });

  it('keeps one action spec per action request so every one gets a decision', () => {
    const parsed = parseHitlRequest(
      {
        pending_id: 'p-3',
        action_requests: [
          { name: 'execute', args: {} },
          {
            name: 'ask_user_question',
            args: { questions: [{ question: 'Q?', options: [{ label: 'a' }] }] },
          },
        ],
        review_configs: [
          { action_name: 'execute', allowed_decisions: ['approve', 'reject'] },
          { action_name: 'ask_user_question', allowed_decisions: ['respond'] },
        ],
      },
      'Confirmation needed',
    );
    expect(parsed.actions.map(a => a.name)).toEqual(['execute', 'ask_user_question']);
  });

  it('records the question card on the pending pause', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'threadReady',
      threadId: 't-1',
    });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: askFrame([{ question: 'Ship it?', options: [{ label: 'Yes' }] }]),
      defaults: {
        hitlTitle: 'Confirmation needed',
        hitlQuestionTitle: 'Response needed',
        sendFailed: 'failed',
      },
    });
    expect(state.hitl?.actionType).toBe('question');
    expect(state.hitl?.questions?.[0]?.question).toBe('Ship it?');
    expect(state.turns.at(-1)).toMatchObject({ kind: 'hitl', pendingId: 'p-1' });
  });

  it('adds the optimistic answer turn on hitlDecide', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'threadReady',
      threadId: 't-1',
    });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: askFrame([{ question: 'Ship it?', options: [{ label: 'Yes' }] }]),
      defaults: {
        hitlTitle: 'Confirmation needed',
        hitlQuestionTitle: 'Response needed',
        sendFailed: 'failed',
      },
    });
    state = reduceChatTurn(state, { type: 'hitlDecide', userMessage: 'Yes' });
    expect(state.hitl).toBeNull();
    expect(state.turns.at(-1)).toMatchObject({ kind: 'user', text: 'Yes' });
  });

  it('restores the pending, shows an error, and drops the answer when the resume fails', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'threadReady',
      threadId: 't-1',
    });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: askFrame([{ question: 'Ship it?', options: [{ label: 'Yes' }] }]),
      defaults: {
        hitlTitle: 'Confirmation needed',
        hitlQuestionTitle: 'Response needed',
        sendFailed: 'failed',
      },
    });
    const pending = state.hitl;
    state = reduceChatTurn(state, { type: 'hitlDecide', userMessage: 'Yes' });
    state = reduceChatTurn(state, {
      type: 'hitlFailed',
      message: 'network down',
      restore: pending,
    });
    expect(state.hitl?.pendingId).toBe('p-1');
    expect(state.busy).toBe(true);
    expect(state.turns.some(t => t.kind === 'user' && t.text === 'Yes')).toBe(false);
    expect(state.turns.filter(t => t.kind === 'error')).toHaveLength(1);
    expect(state.turns.at(-2)).toMatchObject({ kind: 'error', text: 'network down' });
    expect(state.turns.at(-1)).toMatchObject({
      kind: 'hitl',
      pendingId: 'p-1',
      actionType: 'question',
    });
  });

  it('clears the previous retry error and restored card when retrying hitlDecide', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'threadReady',
      threadId: 't-1',
    });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: askFrame([{ question: 'Ship it?', options: [{ label: 'Yes' }] }]),
      defaults: {
        hitlTitle: 'Confirmation needed',
        hitlQuestionTitle: 'Response needed',
        sendFailed: 'failed',
      },
    });
    const pending = state.hitl;
    state = reduceChatTurn(state, { type: 'hitlDecide', userMessage: 'Yes' });
    state = reduceChatTurn(state, {
      type: 'hitlFailed',
      message: 'network down',
      restore: pending,
    });
    state = reduceChatTurn(state, { type: 'hitlDecide', userMessage: 'Yes' });
    expect(state.hitl).toBeNull();
    expect(state.turns.filter(t => t.kind === 'hitl')).toHaveLength(0);
    expect(state.turns.filter(t => t.kind === 'error')).toHaveLength(0);
    expect(state.turns.at(-1)).toMatchObject({ kind: 'user', text: 'Yes' });
  });

  it('appends an error and clears busy when hitlFailed has no restore', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'threadReady',
      threadId: 't-1',
    });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: askFrame([{ question: 'Ship it?', options: [{ label: 'Yes' }] }]),
      defaults: {
        hitlTitle: 'Confirmation needed',
        hitlQuestionTitle: 'Response needed',
        sendFailed: 'failed',
      },
    });
    state = reduceChatTurn(state, { type: 'hitlDecide', userMessage: 'Yes' });
    state = reduceChatTurn(state, { type: 'hitlFailed', message: 'aborted' });
    expect(state.hitl).toBeNull();
    expect(state.busy).toBe(false);
    expect(state.turns.at(-1)).toMatchObject({ kind: 'error', text: 'aborted' });
  });

  it('clears optimisticUserId on terminal frames so later failures cannot drop committed answers', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'threadReady',
      threadId: 't-1',
    });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: askFrame([{ question: 'Ship it?', options: [{ label: 'Yes' }] }]),
      defaults: {
        hitlTitle: 'Confirmation needed',
        hitlQuestionTitle: 'Response needed',
        sendFailed: 'failed',
      },
    });
    state = reduceChatTurn(state, { type: 'hitlDecide', userMessage: 'Yes' });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: { type: 'done', thread_id: 't-1' },
      defaults: {
        hitlTitle: 'Confirmation needed',
        hitlQuestionTitle: 'Response needed',
        sendFailed: 'failed',
      },
    });
    expect(state.optimisticUserId).toBeNull();
    state = reduceChatTurn(state, {
      type: 'hitlFailed',
      message: 'late error',
      restore: null,
    });
    expect(state.turns.some(t => t.kind === 'user' && t.text === 'Yes')).toBe(true);
  });

  it('attaches process summary to the assistant turn and resets counts on next userSend', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'threadReady',
      threadId: 't-1',
    });
    state = reduceChatTurn(state, { type: 'userSend', text: 'first' });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: { type: 'reasoning', content: 'thinking 1', thread_id: 't-1' },
      defaults: { hitlTitle: 'HITL', sendFailed: 'failed' },
    });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: { type: 'tool_call_chunk', name: 'search', index: 0, args: '', thread_id: 't-1' },
      defaults: { hitlTitle: 'HITL', sendFailed: 'failed' },
    });
    state = reduceChatTurn(state, { type: 'flushTokens', delta: 'hello ' });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: { type: 'tool_call_chunk', name: 'read_file', index: 1, args: '', thread_id: 't-1' },
      defaults: { hitlTitle: 'HITL', sendFailed: 'failed' },
    });
    const firstAssistant = state.turns.at(-1);
    expect(firstAssistant).toMatchObject({
      kind: 'assistant',
      text: 'hello ',
      process: { tools: 2, thinking: 1 },
    });

    state = reduceChatTurn(state, { type: 'userSend', text: 'second' });
    expect(state.process.tools).toBe(0);
    expect(state.process.thinking).toBe(0);
    expect(state.turns[1]).toMatchObject({
      kind: 'assistant',
      process: { tools: 2, thinking: 1 },
    });
    state = reduceChatTurn(state, { type: 'flushTokens', delta: 'plain reply' });
    expect(state.turns.at(-1)).toMatchObject({
      kind: 'assistant',
      text: 'plain reply',
      process: undefined,
    });
  });

  it('attaches process summary onto a hitl turn when paused before assistant text', () => {
    let state = reduceChatTurn(initialChatTurnState(), {
      type: 'threadReady',
      threadId: 't-1',
    });
    state = reduceChatTurn(state, { type: 'userSend', text: 'ask me' });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: { type: 'reasoning', content: 'deciding', thread_id: 't-1' },
      defaults: { hitlTitle: 'HITL', sendFailed: 'failed' },
    });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: {
        type: 'tool_call_chunk',
        name: 'ask_user_question',
        index: 0,
        args: '',
        thread_id: 't-1',
      },
      defaults: { hitlTitle: 'HITL', sendFailed: 'failed' },
    });
    state = reduceChatTurn(state, {
      type: 'frame',
      frame: askFrame([{ question: 'Ship it?', options: [{ label: 'Yes' }] }]),
      defaults: {
        hitlTitle: 'Confirmation needed',
        hitlQuestionTitle: 'Response needed',
        sendFailed: 'failed',
      },
    });
    expect(state.turns.at(-1)).toMatchObject({
      kind: 'hitl',
      pendingId: 'p-1',
      process: { tools: 1, thinking: 1 },
    });
    expect(state.hitl?.process).toMatchObject({ tools: 1, thinking: 1 });
  });
});

describe('fileReceived', () => {
  const pdf = {
    key: 'path:outbound/plan.pdf',
    name: 'plan.pdf',
    kind: 'pdf' as const,
    url: '/api/agents/main/workspace/download?path=outbound%2Fplan.pdf',
  };

  it('opens an answer when the file lands before any text, and tokens join it', () => {
    let state = reduceChatTurn(initialChatTurnState(), { type: 'threadReady', threadId: 't-1' });
    state = reduceChatTurn(state, { type: 'userSend', text: 'plan' });
    state = reduceChatTurn(state, { type: 'fileReceived', file: pdf, threadId: 't-1' });
    state = reduceChatTurn(state, { type: 'flushTokens', delta: 'Here it is.' });
    expect(state.turns).toHaveLength(2);
    const answer = state.turns[1];
    expect(answer.kind).toBe('assistant');
    if (answer.kind !== 'assistant') {
      return;
    }
    expect(answer.text).toBe('Here it is.');
    expect(answer.files).toEqual([pdf]);
  });

  it('adds to the streaming answer and skips a repeat of the same file', () => {
    let state = reduceChatTurn(initialChatTurnState(), { type: 'threadReady', threadId: 't-1' });
    state = reduceChatTurn(state, { type: 'flushTokens', delta: 'Sending' });
    state = reduceChatTurn(state, { type: 'fileReceived', file: pdf });
    const once = state;
    state = reduceChatTurn(state, { type: 'fileReceived', file: pdf });
    expect(state).toBe(once);
    const answer = state.turns[0];
    expect(answer.kind === 'assistant' && answer.files?.length).toBe(1);
  });

  it('drops a file for another thread', () => {
    let state = reduceChatTurn(initialChatTurnState(), { type: 'threadReady', threadId: 't-1' });
    state = reduceChatTurn(state, { type: 'fileReceived', file: pdf, threadId: 't-2' });
    expect(state.turns).toHaveLength(0);
  });

  it('dedupes live answers with files against history by text, then by file name', () => {
    const fromHistory = { ...pdf, key: 'path:other-key' };
    const live: ChatTurn[] = [
      { kind: 'assistant', id: 'a-1', text: 'Here it is.', files: [pdf] },
      { kind: 'assistant', id: 'a-2', text: '', files: [pdf] },
    ];
    const history: ChatTurn[] = [
      { kind: 'assistant', id: 'hist-0', text: 'Here it is.', files: [fromHistory] },
      { kind: 'assistant', id: 'hist-1', text: '', files: [fromHistory] },
    ];
    expect(mergeHistoryTurns(live, history)).toBe(history);
    const other: ChatTurn[] = [{ kind: 'assistant', id: 'hist-0', text: '' }];
    expect(mergeHistoryTurns(live.slice(1), other)).toHaveLength(2);
  });

  it('shows a file once when history reloads between the delivery and the answer', () => {
    const fromHistory = { ...pdf, key: 'path:other-key', delivery: 'msg-2' };
    const earlier = { ...fromHistory, delivery: 'msg-0' };
    const live: ChatTurn[] = [
      { kind: 'user', id: 'u-1', text: 'make a plan' },
      { kind: 'assistant', id: 'a-1', text: 'Here it', files: [pdf] },
    ];
    const history: ChatTurn[] = [
      { kind: 'user', id: 'hist-0', text: 'last time' },
      { kind: 'assistant', id: 'hist-1', text: '', files: [earlier] },
      { kind: 'user', id: 'hist-2', text: 'make a plan' },
      { kind: 'assistant', id: 'hist-3', text: '', files: [fromHistory] },
    ];
    expect(mergeHistoryTurns(live, history).map(t => t.id)).toEqual([
      'hist-0',
      'hist-1',
      'hist-2',
      'a-1',
    ]);
    const otherFile = { ...fromHistory, key: 'path:x.pdf', name: 'x.pdf' };
    const kept = [...history.slice(0, 3), { ...history[3], files: [otherFile] } as ChatTurn];
    expect(mergeHistoryTurns(live, kept).map(t => t.id)).toEqual([
      'hist-0',
      'hist-1',
      'hist-2',
      'hist-3',
      'a-1',
    ]);
  });
});
