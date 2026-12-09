/**
 * A parked draft committed into the turn that is already running.
 *
 * The wire form matches the web console: `user_turn` with `delivery: "auto"`,
 * `client_pending_id`, and `expected_turn_id` when this client knows the live
 * turn. The server decides. Busy → steer queue. Idle → a normal new turn.
 * A wrong turn id → `steer.rejected`.
 *
 * The optimistic row stays withdrawable until the server has acknowledged it
 * (`steer.queued` replaces the temporary id) and until it is drained into the
 * reply. Withdrawal is `steer_remove`.
 */

import type { ServerFrame, TurnAttachment } from '../api/types';

import type { QueuedTurnOptions } from './message-queue';

export interface PendingSteer {
  clientPendingId: string;
  /** Equals `clientPendingId` until `steer.queued` names the server id. */
  pendingId: string;
  text: string;
  attachments?: TurnAttachment[];
  options?: QueuedTurnOptions;
  withdrawing: boolean;
}

export interface SteerSession {
  activeTurnId: string | null;
  pending: PendingSteer[];
  seq: number;
}

export type SteerNotice =
  /** The committed id for the optimistic row and the outbound frame. */
  | { kind: 'committed'; clientPendingId: string }
  /** Keep the row; it is a normal user message now (idle commit, or a new turn). */
  | { kind: 'release' }
  /** Remove optimistic rows. The canonical bubble arrives separately when drained. */
  | { kind: 'drop'; clientPendingIds: string[] }
  /** Replace every optimistic steer row with the server's coalesced user bubble. */
  | {
      kind: 'settled';
      text: string;
      messageId?: string;
      attachments?: TurnAttachment[];
    }
  /** The text did not stay in the turn. Put it back in the composer or the queue. */
  | {
      kind: 'restore';
      clientPendingId: string;
      text: string;
      attachments?: TurnAttachment[];
      options?: QueuedTurnOptions;
      reason: 'withdrawn' | 'rejected';
    }
  /** Withdrawal came too late: the model already consumed the text. */
  | { kind: 'alreadyDrained' };

export type SteerAction =
  | {
      type: 'commit';
      text: string;
      attachments?: TurnAttachment[];
      options?: QueuedTurnOptions;
      clientPendingId?: string;
    }
  | { type: 'frame'; frame: ServerFrame }
  | { type: 'withdrawing'; clientPendingId: string; value: boolean }
  | { type: 'dropPending'; clientPendingId: string };

export function initialSteerSession(): SteerSession {
  return { activeTurnId: null, pending: [], seq: 0 };
}

export function reduceSteer(
  state: SteerSession,
  action: SteerAction,
): { state: SteerSession; notices: SteerNotice[] } {
  switch (action.type) {
    case 'commit':
      return commit(state, action);
    case 'frame':
      return applyFrame(state, action.frame);
    case 'withdrawing':
      return {
        state: mapPending(state, action.clientPendingId, item =>
          item.withdrawing === action.value ? item : { ...item, withdrawing: action.value },
        ),
        notices: [],
      };
    case 'dropPending': {
      const pending = state.pending.filter(item => item.clientPendingId !== action.clientPendingId);
      return {
        state: pending.length === state.pending.length ? state : { ...state, pending },
        notices: [],
      };
    }
  }
}

/** True once the server has named this steer and the turn it belongs to is still open. */
export function steerCanWithdraw(state: SteerSession, clientPendingId: string): boolean {
  const item = state.pending.find(entry => entry.clientPendingId === clientPendingId);
  if (!item || item.withdrawing || !state.activeTurnId) {
    return false;
  }
  return item.pendingId !== item.clientPendingId;
}

function commit(
  state: SteerSession,
  action: Extract<SteerAction, { type: 'commit' }>,
): { state: SteerSession; notices: SteerNotice[] } {
  const text = action.text.trim();
  const rawAttachments = action.attachments;
  const attachments = rawAttachments && rawAttachments.length > 0 ? rawAttachments : undefined;
  if (!text && !attachments) {
    return { state, notices: [] };
  }
  const seq = state.seq + 1;
  const clientPendingId = action.clientPendingId ?? `s-${seq}`;
  const item: PendingSteer = {
    clientPendingId,
    pendingId: clientPendingId,
    text,
    attachments,
    options: action.options,
    withdrawing: false,
  };
  return {
    state: { ...state, seq, pending: [...state.pending, item] },
    notices: [{ kind: 'committed', clientPendingId }],
  };
}

function applyFrame(
  state: SteerSession,
  frame: ServerFrame,
): { state: SteerSession; notices: SteerNotice[] } {
  switch (frame.type) {
    case 'turn.started': {
      const turnId = textField(frame, 'turn_id') || state.activeTurnId;
      if (turnId && turnId === state.activeTurnId) return { state, notices: [] };
      const notices: SteerNotice[] = [{ kind: 'release' }];
      // An idle commit became an ordinary turn. Stop tracking it so a later
      // `turn.ended` does not delete the row.
      return { state: { ...state, activeTurnId: turnId, pending: [] }, notices };
    }
    case 'turn.resumed': {
      const turnId = textField(frame, 'turn_id');
      if (!turnId || turnId === state.activeTurnId) {
        return { state, notices: [] };
      }
      return { state: { ...state, activeTurnId: turnId }, notices: [] };
    }
    case 'turn.ended': {
      if (boolField(frame, 'hitl_paused')) {
        // Steers stay parked across the approval pause.
        const turnId = textField(frame, 'turn_id') || state.activeTurnId;
        return turnId === state.activeTurnId
          ? { state, notices: [] }
          : { state: { ...state, activeTurnId: turnId }, notices: [] };
      }
      const clientPendingIds = idsFrom(frame, state);
      const unchanged =
        state.activeTurnId === null && state.pending.length === 0 && clientPendingIds.length === 0;
      return {
        state: unchanged ? state : { ...state, activeTurnId: null, pending: [] },
        notices: clientPendingIds.length > 0 ? [{ kind: 'drop', clientPendingIds }] : [],
      };
    }
    case 'steer.queue_snapshot':
      return applySnapshot(state, frame);
    case 'steer.queued':
      return applyQueued(state, frame);
    case 'steer.drained':
    case 'steer.discarded': {
      const clientPendingIds = state.pending.map(item => item.clientPendingId);
      return {
        state: state.pending.length === 0 ? state : { ...state, pending: [] },
        notices: clientPendingIds.length > 0 ? [{ kind: 'drop', clientPendingIds }] : [],
      };
    }
    case 'steer.removed':
      return settleRemoval(state, frame, true);
    case 'steer.rejected':
      return rejectCommit(state, frame);
    case 'steer.ack':
      if (frame.status === 'removed') {
        return settleRemoval(state, frame, false);
      }
      if (frame.status === 'rejected') {
        return rejectWithdrawal(state, frame);
      }
      return { state, notices: [] };
    case 'user': {
      const meta = (frame as { meta?: { steer?: unknown } }).meta;
      if (meta?.steer !== true) {
        return { state, notices: [] };
      }
      const messageId = textField(frame, 'message_id');
      const attachments = (frame as { attachments?: TurnAttachment[] }).attachments;
      return {
        state: state.pending.length === 0 ? state : { ...state, pending: [] },
        notices: [
          {
            kind: 'settled',
            text: textField(frame, 'content'),
            messageId: messageId || undefined,
            attachments,
          },
        ],
      };
    }
    default:
      return { state, notices: [] };
  }
}

function applySnapshot(
  state: SteerSession,
  frame: ServerFrame,
): { state: SteerSession; notices: SteerNotice[] } {
  const turnId = textField(frame, 'turn_id');
  const rawItems = (frame as { items?: unknown }).items;
  const rows = Array.isArray(rawItems) ? rawItems : [];
  const pending: PendingSteer[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    const item = raw as Record<string, unknown>;
    const clientPendingId = stringOf(item.client_pending_id);
    const pendingId = stringOf(item.pending_id);
    if (!clientPendingId || !pendingId) {
      continue;
    }
    const existing = state.pending.find(entry => entry.clientPendingId === clientPendingId);
    if (!existing) {
      continue;
    }
    pending.push({ ...existing, pendingId, withdrawing: existing.withdrawing });
  }
  const dropped = state.pending
    .filter(entry => !pending.some(item => item.clientPendingId === entry.clientPendingId))
    .map(entry => entry.clientPendingId);
  const activeTurnId = turnId || state.activeTurnId;
  const same =
    activeTurnId === state.activeTurnId &&
    dropped.length === 0 &&
    pending.length === state.pending.length &&
    pending.every((item, index) => item.pendingId === state.pending[index]?.pendingId);
  return {
    state: same ? state : { ...state, activeTurnId, pending },
    notices: dropped.length > 0 ? [{ kind: 'drop', clientPendingIds: dropped }] : [],
  };
}

function applyQueued(
  state: SteerSession,
  frame: ServerFrame,
): { state: SteerSession; notices: SteerNotice[] } {
  const clientPendingId = textField(frame, 'client_pending_id');
  const pendingId = textField(frame, 'pending_id');
  if (!clientPendingId || !pendingId) {
    return { state, notices: [] };
  }
  const index = state.pending.findIndex(
    item => item.clientPendingId === clientPendingId || item.pendingId === pendingId,
  );
  if (index < 0) {
    return { state, notices: [] };
  }
  const existing = state.pending[index];
  if (existing.pendingId === pendingId && existing.clientPendingId === clientPendingId) {
    return { state, notices: [] };
  }
  const pending = state.pending.map((item, itemIndex) =>
    itemIndex === index ? { ...item, clientPendingId, pendingId } : item,
  );
  return { state: { ...state, pending }, notices: [] };
}

function rejectCommit(
  state: SteerSession,
  frame: ServerFrame,
): { state: SteerSession; notices: SteerNotice[] } {
  const clientPendingId = textField(frame, 'client_pending_id');
  if (!clientPendingId) {
    return { state, notices: [] };
  }
  const pending = state.pending.find(item => item.clientPendingId === clientPendingId);
  if (!pending) {
    return { state, notices: [] };
  }
  return {
    state: {
      ...state,
      pending: state.pending.filter(item => item.clientPendingId !== clientPendingId),
    },
    notices: [
      {
        kind: 'restore',
        clientPendingId,
        text: pending.text,
        attachments: pending.attachments,
        options: pending.options,
        reason: 'rejected',
      },
    ],
  };
}

function settleRemoval(
  state: SteerSession,
  frame: ServerFrame,
  fromBroadcast: boolean,
): { state: SteerSession; notices: SteerNotice[] } {
  const pending = findPending(state, frame);
  if (!pending) {
    return { state, notices: [] };
  }
  if (boolField(frame, 'already_drained')) {
    return {
      state: mapPending(state, pending.clientPendingId, item =>
        item.withdrawing ? { ...item, withdrawing: false } : item,
      ),
      notices: fromBroadcast ? [] : [{ kind: 'alreadyDrained' }],
    };
  }
  if (pending.withdrawing || !fromBroadcast) {
    return {
      state: {
        ...state,
        pending: state.pending.filter(item => item.clientPendingId !== pending.clientPendingId),
      },
      notices: [
        {
          kind: 'restore',
          clientPendingId: pending.clientPendingId,
          text: pending.text,
          attachments: pending.attachments,
          options: pending.options,
          reason: 'withdrawn',
        },
      ],
    };
  }
  return {
    state: {
      ...state,
      pending: state.pending.filter(item => item.clientPendingId !== pending.clientPendingId),
    },
    notices: [{ kind: 'drop', clientPendingIds: [pending.clientPendingId] }],
  };
}

function rejectWithdrawal(
  state: SteerSession,
  frame: ServerFrame,
): { state: SteerSession; notices: SteerNotice[] } {
  const pending = findPending(state, frame);
  if (!pending?.withdrawing) {
    return { state, notices: [] };
  }
  return {
    state: mapPending(state, pending.clientPendingId, item => ({ ...item, withdrawing: false })),
    notices: [{ kind: 'alreadyDrained' }],
  };
}

function findPending(state: SteerSession, frame: ServerFrame): PendingSteer | undefined {
  const clientPendingId = textField(frame, 'client_pending_id');
  const pendingId = textField(frame, 'pending_id');
  return state.pending.find(
    item =>
      (clientPendingId !== '' && item.clientPendingId === clientPendingId) ||
      (pendingId !== '' && item.pendingId === pendingId),
  );
}

function idsFrom(frame: ServerFrame, state: SteerSession): string[] {
  const raw = (frame as { client_pending_ids?: unknown }).client_pending_ids;
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.map(id => stringOf(id)).filter(id => id !== '');
  }
  return state.pending.map(item => item.clientPendingId);
}

function mapPending(
  state: SteerSession,
  clientPendingId: string,
  update: (item: PendingSteer) => PendingSteer,
): SteerSession {
  let changed = false;
  const pending = state.pending.map(item => {
    if (item.clientPendingId !== clientPendingId) {
      return item;
    }
    const next = update(item);
    if (next !== item) {
      changed = true;
    }
    return next;
  });
  return changed ? { ...state, pending } : state;
}

function textField(frame: ServerFrame, key: string): string {
  return stringOf((frame as Record<string, unknown>)[key]);
}

function boolField(frame: ServerFrame, key: string): boolean {
  return (frame as Record<string, unknown>)[key] === true;
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}
