import type { ForkRequest } from '../api/threads';
import type { ChatTurn } from './turn-reducer';

/**
 * Where `POST …/threads/{id}/fork` should cut the conversation for the reply
 * `turnId`, or null when that reply cannot start a branch.
 *
 * The server prefers `assistant_turns_from_end` and counts it over the turns'
 * final answers only (assistant messages that call no tools), so the count
 * here skips history rows marked `intermediate` the same way. Counting from
 * the end keeps it right when older history has not been loaded. The message
 * id and the text go along as the server's fallbacks.
 *
 * An intermediate row is refused: a branch cut there would end on a tool
 * call that has no result.
 */
export function forkRequest(turns: readonly ChatTurn[], turnId: string): ForkRequest | null {
  const index = turns.findIndex(turn => turn.id === turnId);
  const target = index >= 0 ? turns[index] : undefined;
  if (target?.kind !== 'assistant' || target.intermediate === true) {
    return null;
  }
  const content = target.text.trim();
  if (content.length === 0) {
    return null;
  }
  let fromEnd = 0;
  for (let i = index; i < turns.length; i += 1) {
    const turn = turns[i];
    if (turn.kind === 'assistant' && turn.intermediate !== true) {
      fromEnd += 1;
    }
  }
  return {
    assistant_turns_from_end: fromEnd,
    content,
    ...(target.messageId ? { message_id: target.messageId } : {}),
  };
}
