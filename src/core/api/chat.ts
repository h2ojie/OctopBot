import type { HitlSessionPolicy } from '../chat/hitl-policy';
import { OctopApiError } from './errors';
import type { FetchLike, HttpClient } from './http';
import { SseParser } from './sse';
import type { ServerFrame } from './types';
import { decodeUtf8, Utf8StreamDecoder } from './utf8';

export type HitlDecision =
  { type: 'approve' } | { type: 'reject'; message?: string } | { type: 'respond'; message: string };

export interface HitlResumeBody {
  thread_id: string;
  decisions: HitlDecision[];
  pending_id?: string;
  /** Chat-wide approval policy the server stores on the thread before resuming. */
  hitl_policy?: HitlSessionPolicy;
}

export interface HitlResumeOptions {
  signal?: AbortSignal;
  /** Transport whose body streams; without one the body is read whole. */
  fetch?: FetchLike;
  /** Give up after this long without a byte from the server (no limit when unset). */
  idleTimeoutMs?: number;
}

/**
 * The server accepted the resume — it resolves the pause before streaming —
 * but the stream broke off (`idle`: nothing arrived within the idle limit;
 * `network`: the read failed). The pause is gone, so the card must not come
 * back; the turn's outcome is in the thread history.
 */
export class ResumeStreamInterrupted extends Error {
  constructor(readonly reason: 'idle' | 'network' | 'eof') {
    super(`hitl resume stream interrupted (${reason})`);
    this.name = 'ResumeStreamInterrupted';
  }
}

interface StreamBody {
  getReader?: () => {
    read: () => Promise<{ done: boolean; value?: Uint8Array }>;
  };
}

/**
 * HITL resume over SSE (`POST …/chat/hitl/resume`). Frames mirror the chat
 * WebSocket; the caller folds them into the same turn reducer, frame by
 * frame as they arrive when the transport streams the body.
 *
 * Failures before the response (network, HTTP error) reject with
 * `OctopApiError` — the pause is still pending and can be answered again.
 * Failures after it reject with `ResumeStreamInterrupted`.
 */
export class ChatApi {
  constructor(private readonly http: HttpClient) {}

  async resumeHitl(
    agentId: string,
    body: HitlResumeBody,
    onFrame: (frame: ServerFrame) => void,
    options: HitlResumeOptions = {},
  ): Promise<void> {
    const outer = options.signal;
    const controller = new AbortController();
    const forwardAbort = () => controller.abort();
    if (outer?.aborted) {
      controller.abort();
    }
    outer?.addEventListener('abort', forwardAbort);
    let idle = false;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const armIdle = () => {
      if (options.idleTimeoutMs === undefined) {
        return;
      }
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
      }
      idleTimer = setTimeout(() => {
        idle = true;
        controller.abort();
      }, options.idleTimeoutMs);
    };

    const parser = new SseParser();
    let terminal = false;
    const finish = () => {
      emit(parser.end());
      if (!terminal) throw new ResumeStreamInterrupted('eof');
    };
    const emit = (payloads: string[]) => {
      for (const payload of payloads) {
        const frame = parseSseFrame(payload);
        if (frame) {
          terminal ||=
            frame.type === 'done' ||
            frame.type === 'turn.ended' ||
            frame.type === 'error' ||
            frame.type === 'hitl_required' ||
            (frame.type === 'turn_status' && frame.active === false);
          onFrame(frame);
        }
      }
    };

    let accepted = false;
    try {
      armIdle();
      const response = await this.http.requestRaw(`/api/agents/${agentId}/chat/hitl/resume`, {
        method: 'POST',
        body,
        signal: controller.signal,
        fetch: options.fetch,
      });
      accepted = true;
      armIdle();
      const stream = (response as { body?: StreamBody | null }).body;
      const reader = typeof stream?.getReader === 'function' ? stream.getReader() : null;
      if (!reader) {
        // A transport without body streaming: everything arrives at the end.
        const bytes = new Uint8Array(await response.arrayBuffer());
        emit(parser.push(decodeUtf8(bytes)));
        finish();
        return;
      }
      const decoder = new Utf8StreamDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        armIdle();
        if (value) {
          emit(parser.push(decoder.decode(value)));
        }
      }
      emit(parser.push(decoder.decode(new Uint8Array(0), true)));
      finish();
    } catch (error) {
      if (outer?.aborted || error instanceof ResumeStreamInterrupted) {
        throw error;
      }
      if (accepted) {
        throw new ResumeStreamInterrupted(idle ? 'idle' : 'network');
      }
      if (idle) {
        throw new OctopApiError(0, 'NETWORK_ERROR', 'request timed out');
      }
      throw error;
    } finally {
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
      }
      outer?.removeEventListener('abort', forwardAbort);
    }
  }
}

/** One SSE `data` payload as a frame; `[DONE]` and malformed chunks drop. */
function parseSseFrame(raw: string): ServerFrame | null {
  const text = raw.trim();
  if (!text || text === '[DONE]') {
    return null;
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed === 'object' && parsed !== null && 'type' in parsed) {
      return parsed as ServerFrame;
    }
  } catch {
    // Malformed chunk — skip; later events may still complete the turn.
  }
  return null;
}
