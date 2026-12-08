import type { ServerFrame } from '../../api/types';
import { initialSteerSession, reduceSteer, steerCanWithdraw, type SteerSession } from '../steer';

function apply(state: SteerSession, frame: ServerFrame) {
  return reduceSteer(state, { type: 'frame', frame });
}

function committed(text = 'fix the last point'): SteerSession {
  const { state } = reduceSteer(initialSteerSession(), { type: 'commit', text });
  return state;
}

describe('reduceSteer', () => {
  it('commits a pending steer and names it for the outbound frame', () => {
    const result = reduceSteer(initialSteerSession(), { type: 'commit', text: '  hello  ' });
    expect(result.notices).toEqual([{ kind: 'committed', clientPendingId: 's-1' }]);
    expect(result.state.pending[0]).toMatchObject({
      clientPendingId: 's-1',
      pendingId: 's-1',
      text: 'hello',
    });
    expect(steerCanWithdraw(result.state, 's-1')).toBe(false);
  });

  it('withdraws only after the server names the steer on the live turn', () => {
    let state = committed();
    state = {
      ...apply(state, { type: 'turn.started', turn_id: 'turn-1', seq: 1, phase: 'run' }).state,
      // turn.started clears a commit that became a new turn; re-commit mid-turn.
      pending: committed().pending,
      activeTurnId: 'turn-1',
    };
    expect(steerCanWithdraw(state, 's-1')).toBe(false);
    const queued = apply(state, {
      type: 'steer.queued',
      client_pending_id: 's-1',
      pending_id: 'p-9',
    });
    expect(queued.state.pending[0].pendingId).toBe('p-9');
    expect(steerCanWithdraw(queued.state, 's-1')).toBe(true);
  });

  it('releases an idle commit when the server starts a turn', () => {
    const state = committed();
    const started = apply(state, {
      type: 'turn.started',
      turn_id: 'turn-1',
      seq: 1,
      phase: 'run',
    });
    expect(started.notices).toEqual([{ kind: 'release' }]);
    expect(started.state.pending).toEqual([]);
    expect(started.state.activeTurnId).toBe('turn-1');
  });

  it('keeps a parked steer across an approval pause and drops it when the turn ends', () => {
    let state = committed();
    state = { ...state, activeTurnId: 'turn-1' };
    const paused = apply(state, {
      type: 'turn.ended',
      turn_id: 'turn-1',
      failed: null,
      hitl_paused: true,
    });
    expect(paused.state.pending).toHaveLength(1);
    expect(paused.state.activeTurnId).toBe('turn-1');
    const ended = apply(paused.state, {
      type: 'turn.ended',
      turn_id: 'turn-1',
      failed: null,
    });
    expect(ended.state.pending).toEqual([]);
    expect(ended.state.activeTurnId).toBeNull();
    expect(ended.notices).toEqual([{ kind: 'drop', clientPendingIds: ['s-1'] }]);
  });

  it('restores a rejected steer and a withdrawn one', () => {
    const state = { ...committed(), activeTurnId: 'turn-1' };
    const rejected = apply(state, {
      type: 'steer.rejected',
      client_pending_id: 's-1',
      reason: 'stale',
    });
    expect(rejected.notices[0]).toMatchObject({
      kind: 'restore',
      reason: 'rejected',
      text: 'fix the last point',
    });
    const named = apply(state, {
      type: 'steer.queued',
      client_pending_id: 's-1',
      pending_id: 'p-9',
    }).state;
    const withdrawing = reduceSteer(named, {
      type: 'withdrawing',
      clientPendingId: 's-1',
      value: true,
    }).state;
    const removed = apply(withdrawing, {
      type: 'steer.removed',
      client_pending_id: 's-1',
      pending_id: 'p-9',
    });
    expect(removed.notices[0]).toMatchObject({ kind: 'restore', reason: 'withdrawn' });
    expect(removed.state.pending).toEqual([]);
  });

  it('keeps a drained steer in the transcript and says so when withdrawal is too late', () => {
    let state: SteerSession = { ...committed(), activeTurnId: 'turn-1' };
    state = reduceSteer(state, { type: 'withdrawing', clientPendingId: 's-1', value: true }).state;
    const late = apply(state, {
      type: 'steer.ack',
      status: 'removed',
      pending_id: 's-1',
      already_drained: true,
    });
    expect(late.notices).toEqual([{ kind: 'alreadyDrained' }]);
    expect(late.state.pending[0].withdrawing).toBe(false);
  });

  it('replaces optimistic rows with the coalesced steer bubble', () => {
    const state = committed();
    const settled = apply(state, {
      type: 'user',
      content: 'fix the last point',
      message_id: 'm-1',
      meta: { steer: true },
    });
    expect(settled.state.pending).toEqual([]);
    expect(settled.notices).toEqual([
      { kind: 'settled', text: 'fix the last point', messageId: 'm-1', attachments: undefined },
    ]);
  });

  it('drops steers the snapshot no longer lists and keeps the server id', () => {
    let state = reduceSteer(initialSteerSession(), { type: 'commit', text: 'one' }).state;
    state = reduceSteer(state, { type: 'commit', text: 'two' }).state;
    const snap = apply(state, {
      type: 'steer.queue_snapshot',
      turn_id: 'turn-1',
      items: [{ client_pending_id: 's-2', pending_id: 'p-2', preview: 'two' }],
    });
    expect(snap.state.activeTurnId).toBe('turn-1');
    expect(snap.state.pending.map(item => item.clientPendingId)).toEqual(['s-2']);
    expect(snap.state.pending[0].pendingId).toBe('p-2');
    expect(snap.notices).toEqual([{ kind: 'drop', clientPendingIds: ['s-1'] }]);
  });
});
