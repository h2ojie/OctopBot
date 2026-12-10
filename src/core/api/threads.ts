import { turnAttachmentsFromInbound } from './attachments';
import type { HitlSessionPolicy } from '../chat/hitl-policy';
import type { HttpClient } from './http';
import { agentPath } from './paths';
import type {
  ContentBlock,
  ConversationMode,
  HistoryMessage,
  HistoryPage,
  ReasoningMode,
  ThreadSummary,
  TurnAttachment,
} from './types';

/** History paging: newest-first rows, skipping `offset` (the server has no cursor). */
export interface HistoryQuery {
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
}

export interface ThreadUpdate {
  title?: string;
  pinned?: boolean;
  /** `null` clears the thread's model back to Auto. */
  model_ref?: string | null;
  reasoning_mode?: ReasoningMode;
  reasoning_effort?: string | null;
  conversation_mode?: ConversationMode;
  hitl_policy?: HitlSessionPolicy;
}

/** New-thread marker returned by create(). */
export interface CreatedThread {
  thread_id: string;
  session_key: string;
}

/**
 * Locator for the reply a fork is cut after. The server reads
 * `assistant_turns_from_end` first (1 = the newest answer), then
 * `message_id`, then an exact `content` match.
 */
export interface ForkRequest {
  assistant_turns_from_end: number;
  content?: string;
  message_id?: string;
}

/** The new thread a fork created; the source thread is left unchanged. */
export interface ForkedThread {
  thread_id: string;
  session_key: string;
  source_thread_id: string;
  copied_messages: number;
  title: string | null;
  last_active: number;
  created_at: number;
}

/**
 * The owner's read-only link to a thread. `share_id` names the public page
 * (see `sharePageUrl`); there is at most one live link per thread.
 */
export interface ThreadShareLink {
  active: boolean;
  share_id: string | null;
  /** Unix seconds. */
  created_at: number | null;
}

/** Locally composed outgoing message (text plus optional uploaded attachments). */
export interface OutgoingMessage {
  text: string;
  attachments?: TurnAttachment[];
}

export interface SendOptions {
  model?: string;
  reasoning_mode?: ReasoningMode;
  reasoning_effort?: string;
  conversation_mode?: ConversationMode;
  knowledge_base_ids?: string[];
  delivery?: 'auto' | 'steer' | 'follow_up';
  client_pending_id?: string;
  expected_turn_id?: string;
}

/** Normalized user/assistant exchange used by the UI layer. */
export interface ComposedTurn {
  text: string;
  attachments: OutgoingMessage['attachments'];
}

export function composeUserTurn(message: OutgoingMessage): ComposedTurn {
  return { text: message.text, attachments: message.attachments ?? [] };
}

/** Extracts the readable text blocks from a history message (drops thinking/tool blocks). */
export function readableText(content: ContentBlock[]): string {
  return content
    .filter((block): block is Extract<ContentBlock, { type: 'text' }> => block.type === 'text')
    .map(block => block.text)
    .join('');
}

/** User-turn attachments from a history row (empty when the turn had none). */
export function historyAttachments(
  agentId: string,
  message: Pick<HistoryMessage, 'inbound_attachments'>,
): TurnAttachment[] | undefined {
  return turnAttachmentsFromInbound(agentId, message.inbound_attachments);
}

/** Tallies thinking / tool_use blocks across a history page for the process card. */
export function processCountsFromHistory(messages: { content: ContentBlock[] }[]): {
  tools: number;
  thinking: number;
} {
  let tools = 0;
  let thinking = 0;
  for (const message of messages) {
    for (const block of message.content) {
      if (block.type === 'tool_use') {
        tools += 1;
      } else if (block.type === 'thinking') {
        thinking += 1;
      }
    }
  }
  return { tools, thinking };
}

export class ThreadsApi {
  constructor(private readonly http: HttpClient) {}

  list(agentId: string, limit = 50): Promise<ThreadSummary[]> {
    return this.http.get(`${agentPath(agentId)}/threads?limit=${limit}`);
  }

  /** Octop forwards the limit to SQLite, where -1 returns every thread for this expert. */
  listAll(agentId: string): Promise<ThreadSummary[]> {
    return this.list(agentId, -1);
  }

  create(agentId: string): Promise<CreatedThread> {
    return this.http.post(`${agentPath(agentId)}/threads`);
  }

  history(agentId: string, threadId: string, query: HistoryQuery = {}): Promise<HistoryPage> {
    const params = new URLSearchParams();
    if (query.limit !== undefined) {
      params.set('limit', String(query.limit));
    }
    if (query.offset !== undefined) {
      params.set('offset', String(query.offset));
    }
    const qs = params.toString();
    return this.http.get(
      `${agentPath(agentId)}/threads/${encodeURIComponent(threadId)}/history${qs ? `?${qs}` : ''}`,
      { signal: query.signal },
    );
  }

  update(agentId: string, threadId: string, patch: ThreadUpdate): Promise<ThreadSummary> {
    return this.http.patch(`${agentPath(agentId)}/threads/${encodeURIComponent(threadId)}`, patch);
  }

  remove(agentId: string, threadId: string): Promise<void> {
    // 409 THREAD_TURN_ACTIVE while a turn is streaming — callers surface a retry.
    return this.http.delete(`${agentPath(agentId)}/threads/${encodeURIComponent(threadId)}`);
  }

  markRead(agentId: string, threadId: string): Promise<void> {
    return this.http.post(`${agentPath(agentId)}/threads/${encodeURIComponent(threadId)}/read`);
  }

  /**
   * Point this user's dashboard session at an existing thread so the next
   * launch reopens it. Matches the web console's `PATCH …/session`.
   */
  rebind(agentId: string, threadId: string): Promise<{ session_key: string; thread_id: string }> {
    return this.http.patch(`${agentPath(agentId)}/session`, { thread_id: threadId });
  }

  cancel(agentId: string, threadId: string): Promise<{ thread_id: string; cancelled: boolean }> {
    return this.http.post(`${agentPath(agentId)}/threads/${encodeURIComponent(threadId)}/cancel`);
  }

  /** Copies the conversation through the chosen reply into a new thread (201). */
  fork(agentId: string, threadId: string, request: ForkRequest): Promise<ForkedThread> {
    return this.http.post(`/api/agents/${agentId}/threads/${threadId}/fork`, request);
  }

  /** The live share link, if any. Owner only: a thread shared with you answers 403. */
  shareStatus(agentId: string, threadId: string): Promise<ThreadShareLink> {
    return this.http.get(`/api/agents/${agentId}/threads/${threadId}/share`);
  }

  /** Returns the live link, minting one when there is none. */
  createShare(agentId: string, threadId: string): Promise<ThreadShareLink> {
    return this.http.post(`/api/agents/${agentId}/threads/${threadId}/share`, { rotate: false });
  }

  /** Revokes the live link (204); the old URL stops opening. */
  revokeShare(agentId: string, threadId: string): Promise<void> {
    return this.http.delete(`/api/agents/${agentId}/threads/${threadId}/share`);
  }

  /** DELETE without throwing — cleanup paths tolerate missing threads. */
  async removeQuietly(agentId: string, threadId: string): Promise<void> {
    try {
      await this.http.delete(`${agentPath(agentId)}/threads/${encodeURIComponent(threadId)}`);
    } catch {
      // cleanup only
    }
  }
}
