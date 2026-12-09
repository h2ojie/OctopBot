import type { ChatTurn } from './turn-reducer';

/** Each prompt starts a reading section; its process, answers and approvals
 * remain individual virtualized rows until the next prompt. The list's older
 * history control occupies child zero even when it has no visible content. */
export function promptHeaderIndices(turns: readonly ChatTurn[]): number[] {
  return turns.flatMap((turn, index) =>
    turn.kind === 'user' && !turn.steerPending ? [index + 1] : [],
  );
}
