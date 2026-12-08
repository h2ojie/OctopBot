import type { ExpertCreateBody } from '../expert-create';
import type { HttpClient } from './http';
import { agentPath } from './paths';
import type { AgentStatus, AgentSummary, AgentWelcome, UploadResult } from './types';

export type AgentScope = 'mine' | 'all';

export class AgentsApi {
  constructor(private readonly http: HttpClient) {}

  list(scope: AgentScope = 'mine'): Promise<AgentSummary[]> {
    return this.http.get(`/api/agents?scope=${scope}`);
  }

  get(agentId: string): Promise<AgentSummary> {
    return this.http.get(agentPath(agentId));
  }

  status(agentId: string): Promise<AgentStatus> {
    return this.http.get(`${agentPath(agentId)}/status`);
  }

  start(agentId: string): Promise<void> {
    return this.http.post(`${agentPath(agentId)}/start`);
  }

  stop(agentId: string): Promise<void> {
    return this.http.post(`${agentPath(agentId)}/stop`);
  }

  markRead(agentId: string): Promise<void> {
    return this.http.post(`${agentPath(agentId)}/read`);
  }

  /** Per-expert welcome payload: greeting, quick prompts, routine examples. */
  welcome(agentId: string): Promise<AgentWelcome> {
    return this.http.get(`${agentPath(agentId)}/chat/welcome`);
  }

  /**
   * Uploads a file into the agent workspace `inbound/` (multipart field `file`).
   * Pass a Blob from `localFilePart` — Expo fetch rejects RN `{ uri, name, type }`.
   */
  upload(
    agentId: string,
    file: Blob,
    options: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<UploadResult> {
    const form = new FormData();
    form.append('file', file);
    return this.http.postForm(`${agentPath(agentId)}/upload`, form, {
      signal: options.signal,
      // Large images on slow uplinks need more than the 60s default.
      timeoutMs: options.timeoutMs ?? 180_000,
    });
  }

  /**
   * Creates an expert and returns its row. The server loads the runtime
   * before answering (a failed load still returns 201 with `state:"failed"`),
   * so the call gets more time than ordinary JSON requests.
   */
  create(body: ExpertCreateBody): Promise<AgentSummary> {
    return this.http.post('/api/agents', body, { timeoutMs: 60_000 });
  }

  /** DELETE without throwing — cleanup paths tolerate missing agents. */
  async deleteAgentQuietly(agentId: string): Promise<void> {
    try {
      await this.http.delete(agentPath(agentId));
    } catch {
      // cleanup only
    }
  }
}
