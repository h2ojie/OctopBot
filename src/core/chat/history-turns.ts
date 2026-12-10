/**
 * Replays a history page into the transcript the thread screen draws.
 */

import { historyAttachments, readableText } from '../api/threads';
import type { HistoryMessage } from '../api/types';
import { chatFilesFromHistory, mergeChatFiles, type ChatFile } from './chat-files';
import { exchangeCitationsFromHistory, stripCitationMarkers } from './knowledge-citations';
import { exchangeProcessesFromHistory } from './process-steps';
import type { ChatTurn } from './turn-reducer';

/**
 * User and assistant rows become turns; tool rows contribute only the files
 * they delivered. A file waits for the next answer of the same exchange
 * (a delivery tool runs before the reply that announces it); an exchange
 * that ends without one gets a file-only answer so nothing is dropped.
 */
export function historyTime(row: HistoryMessage): number | undefined {
  const value = row.timestamp ?? Date.parse(row.created_at ?? '');
  return Number.isFinite(value) ? value : undefined;
}

export function historyTurnId(row: HistoryMessage, fromEnd: number): string {
  return `hist:${row.id || `@${fromEnd}`}`;
}

export function turnsFromHistory(agentId: string, messages: HistoryMessage[]): ChatTurn[] {
  const exchangeProcesses = exchangeProcessesFromHistory(messages);
  const exchangeCitations = exchangeCitationsFromHistory(messages);
  const turns: ChatTurn[] = [];
  let pending: ChatFile[] = [];
  // Index of this exchange's latest answer, for files that follow it.
  let answerIndex = -1;

  let deliveryRow = 0;
  const rowId = (index: number) => historyTurnId(messages[index], messages.length - index);
  const flush = () => {
    if (pending.length === 0) {
      return;
    }
    const answer = answerIndex >= 0 ? turns[answerIndex] : undefined;
    if (answer?.kind === 'assistant') {
      turns[answerIndex] = { ...answer, files: mergeChatFiles(answer.files ?? [], pending) };
    } else {
      turns.push({
        kind: 'assistant',
        id: rowId(deliveryRow),
        at: historyTime(messages[deliveryRow]),
        text: '',
        files: pending,
      });
    }
    pending = [];
  };

  for (let i = 0; i < messages.length; i += 1) {
    const m = messages[i];
    if (m.role === 'tool') {
      // Team rooms tag each member's rows; their files live in that member's workspace.
      const files = chatFilesFromHistory(m, m.agent_id ?? agentId);
      if (files.length && !pending.length) deliveryRow = i;
      pending = mergeChatFiles(pending, files);
      continue;
    }
    if (m.role !== 'user' && m.role !== 'assistant') {
      continue;
    }
    if (m.role === 'user') {
      flush();
      answerIndex = -1;
    } else {
      pending = mergeChatFiles(pending, chatFilesFromHistory(m, m.agent_id ?? agentId));
    }
    const rawText = readableText(m.content);
    const text = m.role === 'assistant' ? stripCitationMarkers(rawText) : rawText;
    const attachments = m.role === 'user' ? historyAttachments(agentId, m) : undefined;
    const hasFiles = m.role === 'assistant' && pending.length > 0 && m.status !== 'error';
    if (!text && (attachments === undefined || attachments.length === 0) && !hasFiles) {
      continue;
    }
    const id = rowId(i);
    const at = historyTime(m);
    if (m.status === 'error') {
      turns.push({ kind: 'error', id, text: text || (attachments?.[0]?.filename ?? '') });
    } else if (m.role === 'user') {
      turns.push({ kind: 'user', id, at, text, attachments, messageId: m.id });
    } else {
      turns.push({
        kind: 'assistant',
        id,
        text,
        process: exchangeProcesses.get(i),
        at,
        messageId: m.id,
        intermediate: m.content.some(block => block.type === 'tool_use'),
        citations: exchangeCitations.get(i),
        ...(pending.length > 0 ? { files: pending } : {}),
      });
      pending = [];
      answerIndex = turns.length - 1;
    }
  }
  flush();
  return turns;
}
