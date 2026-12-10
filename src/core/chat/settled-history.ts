import type { HistoryMessage, HistoryPage, ServerFrame } from '../api/types';
import { HISTORY_PAGE_SIZE, historyRowKey, joinHistoryRows } from './history-paging';
import { historyTurnId, turnsFromHistory } from './history-turns';
import type { ChatTurn, ChatTurnState } from './turn-reducer';

/** Neither a done frame nor the idle subscription baseline contains the answer. */
export function shouldReadSettledHistory(frame: ServerFrame): boolean {
  switch (frame.type) {
    case 'turn_status':
      return frame.active === false;
    case 'done':
      return frame.hitl_paused !== true && frame.team_member_continuing !== true;
    case 'turn.ended':
      return frame.hitl_paused !== true;
    case 'error':
      return true;
    default:
      return false;
  }
}

/** The latest page may contain the final answer but not its prompt (e.g. a
 * long tool run). Bridge the gap to the rows already loaded before matching. */
export async function readSettledPage(
  read: (offset: number) => Promise<HistoryPage>,
  held: HistoryMessage[],
  signal: AbortSignal,
) {
  let offset = 0;
  let messages: HistoryMessage[] = [];
  const anchor = held.at(-1);
  const key = anchor && historyRowKey(anchor);
  while (!signal.aborted) {
    const page = await read(offset);
    if (page.history_loading || page.turn_active || page.hitl_pending?.pending_id) return page;
    messages = offset === 0 ? page.messages : joinHistoryRows(page.messages, messages);
    if (!page.has_more || (key && page.messages.some(row => historyRowKey(row) === key))) {
      return { ...page, messages };
    }
    offset += page.limit && page.limit > 0 ? page.limit : HISTORY_PAGE_SIZE;
  }
  return null;
}

type UserTurn = Extract<ChatTurn, { kind: 'user' }>;

function samePrompt(live: UserTurn, stored: UserTurn): boolean {
  if (live.messageId && stored.messageId) return live.messageId === stored.messageId;
  const files = live.attachments ?? [];
  const other = stored.attachments ?? [];
  return (
    live.text === stored.text &&
    files.length === other.length &&
    files.every((file, index) => file.workspace_path === other[index].workspace_path)
  );
}

/** A newly stored exchange can span tool rows and several assistant messages. */
function finalAnswerIndex(turns: ChatTurn[], start: number): number {
  let answer = -1;
  for (let i = start; i < turns.length && turns[i].kind !== 'user'; i++) {
    const row = turns[i];
    if (row.kind === 'assistant' && !row.intermediate) answer = i;
  }
  return answer;
}

function withLiveDetails(stored: ChatTurn, live: ChatTurn): ChatTurn {
  if (stored.kind !== 'assistant' || live.kind !== 'assistant') return stored;
  return {
    ...stored,
    files: stored.files ?? live.files,
    process: stored.process ?? live.process,
    citations: stored.citations ?? live.citations,
  };
}

/** Only rows newer than the previous snapshot can confirm a live exchange.
 * Consume matching prompts in order, including repeated sends of identical
 * text. Until the stored answer arrives, keep the visible stream for retry. */
export function settledHistory(agentId: string, page: HistoryMessage[], state: ChatTurnState) {
  const held = state.historyRows;
  const rows = joinHistoryRows(held, page);
  const stored = turnsFromHistory(agentId, rows);
  const anchor = held.at(-1);
  const key = anchor && historyRowKey(anchor);
  const start = key ? rows.findIndex(row => historyRowKey(row) === key) + 1 : 0;
  const positions = new Map(stored.map((turn, i) => [turn.id, i]));
  // Id-less history keys count from the end and move when new rows arrive.
  const knownIds = new Map(
    held.map((row, i) => [historyRowKey(row), historyTurnId(row, held.length - i)]),
  );
  const oldPositions = new Map<string, number>();
  let firstFresh = stored.length;
  rows.forEach((row, i) => {
    const pos = positions.get(historyTurnId(row, rows.length - i));
    if (pos === undefined) return;
    if (i >= start) firstFresh = Math.min(pos, firstFresh);
    else {
      const known = knownIds.get(historyRowKey(row));
      if (known) oldPositions.set(known, pos);
    }
  });
  const turns: ChatTurn[] = [];
  let cursor = 0;
  let expandedPrompt = state.expandedPrompt;
  let matchedPrompt = false;
  const consume = (index: number, live: ChatTurn) => {
    turns.push(...stored.slice(cursor, index), withLiveDetails(stored[index], live));
    cursor = index + 1;
    if (expandedPrompt === live.id) expandedPrompt = stored[index].id;
  };
  for (const [liveIndex, live] of state.turns.entries()) {
    if (live.id.startsWith('hist:')) {
      const pos = oldPositions.get(live.id);
      if (pos !== undefined && pos >= cursor) consume(pos, live);
      matchedPrompt = live.kind === 'user';
      continue;
    }
    const from = Math.max(cursor, firstFresh);
    if (live.kind === 'user') {
      const index = stored.findIndex(
        (turn, i) => i >= from && turn.kind === 'user' && samePrompt(live, turn),
      );
      // A resume decision may appear only in the client's transcript.
      // Its following answer still belongs to the same stored exchange.
      if (live.decision && index < 0) {
        turns.push(live);
        matchedPrompt = true;
        continue;
      }
      matchedPrompt = index >= 0;
      if (matchedPrompt) {
        consume(index, live);
        continue;
      }
    } else if (live.kind === 'assistant') {
      // A mid-turn subscription may have missed the user echo as well.
      const joined = state.resumed?.turnId === live.id;
      const begin = joined && stored[from]?.kind === 'user' ? from + 1 : from;
      const index = finalAnswerIndex(stored, begin);
      const answer = stored[index];
      if (
        (matchedPrompt || joined) &&
        answer?.kind === 'assistant' &&
        (!live.text || answer.text)
      ) {
        consume(index, live);
        matchedPrompt = false;
        continue;
      }
      const followedByPrompt = state.turns.slice(liveIndex + 1).some(turn => turn.kind === 'user');
      if (!followedByPrompt && stored[begin]?.kind !== 'error') return null;
    } else if (
      live.kind === 'error' &&
      stored.slice(from).some(row => row.kind === 'error' && row.text === live.text)
    ) {
      continue;
    }
    turns.push(live);
  }
  // The socket can miss every token. A prompt alone, or just its tool calls,
  // is still short of a finished reply.
  const tail = state.turns.at(-1);
  if (
    tail?.kind === 'user' &&
    !tail.id.startsWith('hist:') &&
    (!matchedPrompt || (finalAnswerIndex(stored, cursor) < 0 && stored[cursor]?.kind !== 'error'))
  )
    return null;
  turns.push(...stored.slice(cursor));
  return { rows, turns, expandedPrompt };
}
