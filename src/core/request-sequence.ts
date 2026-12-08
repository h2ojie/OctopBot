/**
 * Guard for overlapping async loads. A screen (or the drawer) can start a
 * second load before the first one answers — a pull-to-refresh during the
 * initial fetch, a push frame that reloads the drawer twice — and the replies
 * can arrive in either order. Each load takes a ticket; two checks are on it:
 *
 * - `isLatest()`: strict newest-started-wins, for state that belongs to the
 *   last attempt (a spinner, the error of the last try).
 * - `isCurrent()` + `markApplied()`: a reply that is written marks its ticket
 *   applied, and a reply is dropped only when a newer request for the same
 *   key has already applied. An older reply never overwrites a newer one,
 *   yet a newer request that fails does not discard an older answer still
 *   in flight.
 */
export interface RequestTicket {
  /** Monotonic across every key of one sequence: a larger id started later. */
  readonly id: number;
  /** True while no newer request for the same key has started and no reset happened. */
  isLatest(): boolean;
  /** True while no newer request for the same key has applied and no reset happened. */
  isCurrent(): boolean;
  /** Records that this ticket's reply was written; older tickets for the key stop being current. */
  markApplied(): void;
}

export interface RequestSequence {
  /** Starts a request for `key` (one shared key when omitted). */
  begin(key?: string): RequestTicket;
  /** True when a request for `key` that started after `ticket` has applied. */
  appliedSince(key: string, ticket: RequestTicket): boolean;
  /** Invalidates every request in flight (sign-out, account switch). */
  reset(): void;
}

const DEFAULT_KEY = '';

export function createRequestSequence(): RequestSequence {
  // Newest started and highest applied ticket id per key.
  const latest = new Map<string, number>();
  const applied = new Map<string, number>();
  let counter = 0;
  // Tickets at or below this id were issued before the last reset.
  let floor = 0;
  return {
    begin(key = DEFAULT_KEY) {
      counter += 1;
      const id = counter;
      latest.set(key, id);
      const isCurrent = () => id > floor && (applied.get(key) ?? 0) <= id;
      return {
        id,
        isLatest: () => latest.get(key) === id,
        isCurrent,
        markApplied() {
          if (isCurrent()) {
            applied.set(key, id);
          }
        },
      };
    },
    appliedSince(key, ticket) {
      return (applied.get(key) ?? 0) > ticket.id;
    },
    reset() {
      latest.clear();
      applied.clear();
      floor = counter;
    },
  };
}
