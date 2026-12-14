import { ThreadOutbox } from '../thread-outbox';

function setup() {
  const dispatch = jest.fn();
  const send = jest.fn(() => true);
  let seq = 0;
  const box = new ThreadOutbox(dispatch, () => `s-${++seq}`);
  box.bind('a');
  box.connection('open');
  return { box, dispatch, send };
}

const idle = { type: 'turn_status', thread_id: 'a', active: false } as const;
const started = {
  type: 'turn.started',
  thread_id: 'a',
  turn_id: 'one',
  phase: 'run',
  seq: 1,
} as const;
const ended = { type: 'turn.ended', thread_id: 'a', turn_id: 'one', failed: null } as const;

it('sends exactly one ordinary turn per confirmed idle edge across reconnect, pause and stop', () => {
  const { box, send } = setup();
  box.enqueue('first');
  box.enqueue('second');
  box.drain(false, send);
  expect(send).not.toHaveBeenCalled();
  box.frame(idle);
  box.drain(false, send);
  box.drain(false, send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({ thread_id: 'a', delivery: 'follow_up', text: 'first' }),
  );
  box.frame(started);
  box.frame({ type: 'done' });
  box.frame({ ...ended, hitl_paused: true });
  box.frame({ ...idle, thread_id: 'other' });
  box.drain(false, send);
  box.awaitStatus();
  box.connection('reconnecting');
  box.connection('open');
  box.drain(false, send);
  expect(send).toHaveBeenCalledTimes(1);
  box.frame(idle);
  box.drain(false, send);
  expect(send).toHaveBeenCalledTimes(1); // The pause still needs a decision.
  box.frame({ type: 'turn.resumed' });
  box.frame(ended);
  box.drain(true, send);
  expect(send).toHaveBeenCalledTimes(1);
  box.drain(false, send);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'second' }));
  expect(box.getSnapshot().items).toHaveLength(0);
});

it('retains an unsent draft and its attachment after a write failure, without replaying into another thread', () => {
  const { box, send } = setup();
  const other = setup().box;
  other.bind('b');
  box.frame(idle);
  const attachments = [{ type: 'image' as const, workspace_path: 'inbound/test.png' }];
  box.enqueue('', attachments);
  box.drain(false, () => false);
  box.drain(false, send);
  expect(send).not.toHaveBeenCalled();
  expect(other.getSnapshot().items).toHaveLength(0);
  box.retry();
  box.drain(false, send);
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ attachments, thread_id: 'a' }));
});

it('sends a real steer, waits for acknowledgement, and restores a withdrawn or rejected draft once', () => {
  const { box, dispatch, send } = setup();
  box.frame(idle);
  box.frame(started);
  box.enqueue('change direction');
  box.steerNow(box.getSnapshot().items[0].id, send);
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({
      delivery: 'auto',
      expected_turn_id: 'one',
      client_pending_id: 's-1',
    }),
  );
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'steerInserted' }));
  expect(box.canWithdraw('s-1')).toBe(false);
  box.frame({ type: 'steer.queued', pending_id: 'p-1', client_pending_id: 's-1' });
  box.withdraw('s-1', send);
  expect(send).toHaveBeenLastCalledWith({
    type: 'steer_remove',
    thread_id: 'a',
    turn_id: 'one',
    client_pending_id: 's-1',
    pending_id: 'p-1',
  });
  box.frame({ type: 'steer.removed', pending_id: 'p-1', client_pending_id: 's-1' });
  box.frame({ type: 'steer.ack', status: 'removed', pending_id: 'p-1', client_pending_id: 's-1' });
  expect(box.getSnapshot().items.map(item => item.text)).toEqual(['change direction']);
  box.steerNow(box.getSnapshot().items[0].id, send);
  box.frame({ type: 'steer.rejected', client_pending_id: 's-2' });
  expect(box.getSnapshot().items.map(item => item.text)).toEqual(['change direction']);
});

it('retains model, reasoning, mode and mounts through a rejected steer and a later drain', () => {
  const { box, send } = setup();
  const options = {
    model: 'provider/model',
    reasoning_effort: 'high',
    conversation_mode: 'plan' as const,
    knowledge_base_ids: ['kb'],
  };
  box.frame(idle);
  box.frame(started);
  box.enqueue('next', undefined, options);
  box.steerNow(box.getSnapshot().items[0].id, send);
  expect(send).toHaveBeenCalledWith(expect.objectContaining(options));
  box.frame(started);
  box.frame({ type: 'steer.rejected', client_pending_id: 's-1' });
  box.frame(ended);
  box.drain(false, send);
  expect(send).toHaveBeenLastCalledWith(
    expect.objectContaining({ ...options, delivery: 'follow_up' }),
  );
});

it('clears the old thread on an explicit rebind and refuses empty submissions', () => {
  const { box, send } = setup();
  expect(box.enqueue('  ')).toBe(false);
  box.enqueue('old');
  box.bind('b');
  box.connection('open');
  box.frame({ ...idle, thread_id: 'b' });
  box.drain(false, send);
  expect(send).not.toHaveBeenCalled();
  expect(box.getSnapshot().items).toHaveLength(0);
});

it('ignores a terminal frame replayed by SSE and WebSocket after the following turn was reserved', () => {
  const { box, send } = setup();
  box.frame(idle);
  box.frame(started);
  box.enqueue('second');
  box.enqueue('third');
  box.frame(ended);
  box.drain(false, send);
  box.frame(ended);
  box.drain(false, send);
  box.frame({ ...started, turn_id: 'two' });
  box.frame(ended);
  box.drain(false, send);
  expect(send).toHaveBeenCalledTimes(1);
  box.frame({ ...ended, turn_id: 'two' });
  box.drain(false, send);
  expect(send).toHaveBeenCalledTimes(2);
});

it('unlocks a queued draft after an orphan hitl_paused baseline is reconciled idle', () => {
  const { box, send } = setup();
  box.frame(idle);
  box.frame({ type: 'turn.resumed', thread_id: 'a', turn_id: 'one', phase: 'hitl_paused' });
  box.enqueue('done yet?');
  box.drain(false, send);
  expect(send).not.toHaveBeenCalled();
  expect(box.isPaused()).toBe(true);
  expect(box.canSteer()).toBe(false);
  box.setPaused(false);
  box.frame(idle);
  box.drain(false, send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'done yet?' }));
});
