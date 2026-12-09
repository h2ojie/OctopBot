import type { ClientFrame, ServerFrame, TurnAttachment, UserTurnFrame } from '../api/types';
import type { ChatConnectionStatus } from './chat-socket';
import {
  initialMessageQueueState,
  MESSAGE_QUEUE_LIMIT,
  nextQueuedMessage,
  reduceMessageQueue,
  type MessageQueueAction,
  type QueuedMessage,
  type QueuedTurnOptions,
} from './message-queue';
import { initialSteerSession, reduceSteer, steerCanWithdraw } from './steer';
import type { ChatTurnAction } from './turn-reducer';

type SendTurn = (frame: Omit<UserTurnFrame, 'type'>) => boolean;

/** Owned by one mounted thread. Socket callbacks and rapid taps see the same
 * snapshot, even before React commits. Only an acknowledged idle edge drains it. */
export class ThreadOutbox {
  private queue = initialMessageQueueState();
  private steer = initialSteerSession();
  private listeners = new Set<() => void>();
  private boundThread: string | null = null;
  private confirmed = false;
  private paused = false;
  private lastEndedId: string | null = null;

  constructor(
    private readonly dispatch: (action: ChatTurnAction) => void,
    private readonly makeSteerId = () =>
      `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
  ) {}

  getSnapshot = () => this.queue;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private update(action: MessageQueueAction) {
    const next = reduceMessageQueue(this.queue, action);
    if (this.queue !== next) {
      this.queue = next;
      for (const listener of this.listeners) listener();
    }
  }

  bind(id: string) {
    if (this.boundThread && this.boundThread !== id) {
      this.steer = initialSteerSession();
      this.lastEndedId = null;
      this.queue = initialMessageQueueState();
      this.paused = false;
      this.touch();
    }
    this.boundThread = id;
    this.confirmed = false;
  }

  connection(status: ChatConnectionStatus) {
    this.confirmed = false;
    this.update({ type: 'connection', status });
  }

  enqueue(text: string, attachments?: TurnAttachment[], options?: QueuedTurnOptions) {
    if (this.queue.items.length + this.steer.pending.length >= MESSAGE_QUEUE_LIMIT) return false;
    const before = this.queue;
    this.update({ type: 'enqueue', text, attachments, options });
    return before !== this.queue;
  }

  remove(id: string) {
    this.update({ type: 'cancel', id });
  }

  /** A retry / reconnect can restart a failed thread bootstrap. */
  retry() {
    this.update({ type: 'connection', status: this.queue.link });
  }
  hold() {
    this.update({ type: 'deliveryFailed' });
  }
  awaitStatus() {
    this.confirmed = false;
    this.update({ type: 'turnAbandoned' });
  }

  confirmedActivity() {
    return this.confirmed ? this.queue.turnOpen : null;
  }

  isPaused() {
    return this.paused;
  }

  setPaused(paused: boolean) {
    if (this.paused !== paused) {
      this.paused = paused;
      this.touch();
    }
  }

  ignoresFrame(frame: ServerFrame) {
    if (
      !this.boundThread ||
      ('thread_id' in frame &&
        typeof frame.thread_id === 'string' &&
        frame.thread_id !== this.boundThread)
    )
      return true;
    if (frame.type !== 'turn.ended' || typeof frame.turn_id !== 'string') return false;
    return (
      frame.turn_id === this.lastEndedId ||
      (!!this.steer.activeTurnId && this.steer.activeTurnId !== frame.turn_id)
    );
  }

  frame(frame: ServerFrame) {
    if (this.ignoresFrame(frame)) return false;
    if (
      frame.type === 'turn.ended' &&
      frame.hitl_paused !== true &&
      typeof frame.turn_id === 'string'
    ) {
      this.lastEndedId = frame.turn_id;
    }
    if (
      frame.type === 'hitl_required' ||
      frame.type === 'turn.ended' ||
      frame.type === 'turn.resumed' ||
      frame.type === 'turn.started'
    ) {
      this.setPaused(
        frame.type === 'hitl_required' ||
          ('hitl_paused' in frame && frame.hitl_paused === true) ||
          ('phase' in frame && frame.phase === 'hitl_paused'),
      );
    }
    if (frame.type === 'turn_status' && typeof frame.active === 'boolean') this.confirmed = true;
    if (frame.type === 'turn.ended' && frame.hitl_paused !== true) this.confirmed = true;
    this.update({ type: 'frame', frame });
    const result = reduceSteer(this.steer, { type: 'frame', frame });
    const steerChanged = this.steer !== result.state;
    this.steer = result.state;
    for (const notice of result.notices) {
      switch (notice.kind) {
        case 'restore':
          this.dispatch({ type: 'steerDropped', clientPendingIds: [notice.clientPendingId] });
          this.update({
            type: 'prepend',
            text: notice.text,
            attachments: notice.attachments,
            options: notice.options,
          });
          break;
        case 'release':
          this.dispatch({ type: 'steerReleased' });
          break;
        case 'settled':
          this.dispatch({ ...notice, type: 'steerSettled' });
          break;
        case 'drop':
          this.dispatch({ type: 'steerDropped', clientPendingIds: notice.clientPendingIds });
          break;
      }
    }
    // A first inactive subscription can confirm idle without changing turnOpen.
    if (steerChanged || (frame.type === 'turn_status' && this.confirmed)) this.touch();
    return result.notices.some(notice => notice.kind === 'alreadyDrained');
  }

  private touch() {
    this.queue = { ...this.queue };
    for (const listener of this.listeners) listener();
  }

  drain(busy: boolean, send: SendTurn) {
    const item = nextQueuedMessage(this.queue, busy || this.paused);
    if (!item || !this.confirmed || !this.boundThread) return;
    if (
      !send({
        ...item.options,
        thread_id: this.boundThread,
        text: item.text,
        attachments: item.attachments,
        delivery: 'follow_up',
      })
    ) {
      this.hold();
      return;
    }
    // Reserve the turn before another effect/tap can send the next draft.
    this.update({ type: 'turnAbandoned' });
    this.remove(item.id);
    this.dispatch({
      type: 'userSend',
      text: item.text,
      attachments: item.attachments,
      at: Date.now(),
    });
  }

  canSteer() {
    return (
      !this.paused &&
      this.confirmed &&
      this.queue.turnOpen &&
      this.queue.link === 'open' &&
      !!this.steer.activeTurnId
    );
  }

  steerNow(id: string, send: SendTurn) {
    const item = this.queue.items.find(entry => entry.id === id);
    if (!item || !this.boundThread || !this.canSteer()) return;
    const result = reduceSteer(this.steer, {
      ...item,
      type: 'commit',
      clientPendingId: this.makeSteerId(),
    });
    const notice = result.notices[0];
    if (notice?.kind !== 'committed') return;
    if (
      !send({
        ...item.options,
        thread_id: this.boundThread,
        text: item.text,
        attachments: item.attachments,
        delivery: 'auto',
        client_pending_id: notice.clientPendingId,
        expected_turn_id: this.steer.activeTurnId ?? undefined,
      })
    )
      return;
    this.steer = result.state;
    this.remove(id);
    this.dispatch({
      type: 'steerInserted',
      clientPendingId: notice.clientPendingId,
      text: item.text,
      attachments: item.attachments,
    });
  }

  canWithdraw(id: string) {
    return this.queue.link === 'open' && steerCanWithdraw(this.steer, id);
  }

  withdraw(id: string, send: (frame: ClientFrame) => boolean) {
    const item = this.steer.pending.find(entry => entry.clientPendingId === id);
    if (!item || !this.boundThread || !this.steer.activeTurnId || !this.canWithdraw(id)) return;
    if (
      send({
        type: 'steer_remove',
        thread_id: this.boundThread,
        turn_id: this.steer.activeTurnId,
        client_pending_id: id,
        pending_id: item.pendingId,
      })
    ) {
      this.steer = reduceSteer(this.steer, {
        type: 'withdrawing',
        clientPendingId: id,
        value: true,
      }).state;
      this.touch();
    }
  }

  item(id: string): QueuedMessage | undefined {
    return this.queue.items.find(entry => entry.id === id);
  }
}
