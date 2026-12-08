import { isMissingEndpoint } from './errors';
import type { HttpClient } from './http';
import { agentPath } from './paths';
import type {
  CronJob,
  CronRunPage,
  CronTaskType,
  CronTrigger,
  KnowledgeBase,
  KnowledgeDocument,
} from './types';

/**
 * Preview requests extract text server-side (PDF/Office parsing, OCR for
 * scans) before answering; two minutes covers large scanned files.
 */
export const PREVIEW_TIMEOUT_MS = 120_000;

export class KnowledgeApi {
  constructor(private readonly http: HttpClient) {}

  bases(): Promise<KnowledgeBase[]> {
    return this.http.get('/api/knowledge-bases');
  }

  /** One visible base (owner fields decide whether the caller may write). */
  base(kbId: string): Promise<KnowledgeBase> {
    return this.http.get(`/api/knowledge-bases/${kbId}`);
  }

  /**
   * Whether chat turns can search knowledge bases right now (the feature is
   * on and its embedding model is ready). False on servers without the
   * endpoint.
   */
  async usable(): Promise<boolean> {
    try {
      const body = await this.http.get<unknown>('/api/knowledge-bases/capability');
      return (
        typeof body === 'object' && body !== null && (body as { usable?: unknown }).usable === true
      );
    } catch (error) {
      if (isMissingEndpoint(error)) {
        return false;
      }
      throw error;
    }
  }

  /**
   * The signed-in user's own bases marked "default on", which every new turn
   * includes unless the composer says otherwise. `null` on servers without
   * per-turn knowledge selection (no `/default-open`).
   */
  async defaultOpenIds(): Promise<string[] | null> {
    let body: unknown;
    try {
      body = await this.http.get<unknown>('/api/knowledge-bases/default-open');
    } catch (error) {
      if (isMissingEndpoint(error)) {
        return null;
      }
      throw error;
    }
    const ids = (body as { knowledge_base_ids?: unknown } | null)?.knowledge_base_ids;
    if (!Array.isArray(ids)) {
      return null;
    }
    return ids.filter((id): id is string => typeof id === 'string' && id.length > 0);
  }

  /** Tree children under a prefix; empty prefix lists the roots. */
  documents(kbId: string, prefix = ''): Promise<KnowledgeDocument[]> {
    const qs = prefix ? `?prefix=${encodeURIComponent(prefix)}` : '';
    return this.http.get(`/api/knowledge-bases/${kbId}/documents${qs}`);
  }

  /**
   * Extracted plain text for a file document. The server returns a JSON
   * envelope `{ id, filename, text }` — normalize to the text body so
   * screens stay string-only. The server parses (and may OCR) the file during
   * the request, so it gets far longer than the default JSON timeout.
   */
  async preview(
    kbId: string,
    docId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<string> {
    const raw = await this.http.get<KnowledgePreviewResponse | string>(
      `/api/knowledge-bases/${kbId}/documents/${docId}/preview`,
      { signal: options.signal, timeoutMs: PREVIEW_TIMEOUT_MS },
    );
    if (typeof raw === 'string') {
      return raw;
    }
    return typeof raw?.text === 'string' ? raw.text : '';
  }

  /** Creates a knowledge base owned by the current user (private). */
  createBase(name: string, description = ''): Promise<KnowledgeBase> {
    return this.http.post('/api/knowledge-bases', { name, description, shared: false });
  }

  /** Renames a base. Owner or admin only. */
  renameBase(kbId: string, name: string): Promise<KnowledgeBase> {
    return this.http.patch(`/api/knowledge-bases/${kbId}`, { name });
  }

  /** Deletes a base with all of its documents (204). Owner or admin only. */
  deleteBase(kbId: string): Promise<void> {
    return this.http.delete(`/api/knowledge-bases/${kbId}`);
  }

  /**
   * Creates a markdown (default) or plain-text document with initial content.
   * `path` is the parent folder (omit for the root); the server adds the
   * extension when the name has none.
   */
  createTextDocument(
    kbId: string,
    body: { name: string; content: string; format?: 'md' | 'txt'; path?: string },
  ): Promise<KnowledgeDocument> {
    return this.http.post(`/api/knowledge-bases/${kbId}/documents/text`, {
      name: body.name,
      format: body.format ?? 'md',
      content: body.content,
      ...(body.path ? { path: body.path } : {}),
    });
  }

  /**
   * Uploads one file (multipart field `upload`). `path` is the relative path
   * including the file name; it decides the folder and the document's name.
   * Pass a Blob from `localFilePart` — Expo fetch rejects RN `{ uri, name, type }`.
   * Indexing starts afterwards, so the row comes back `pending`.
   */
  upload(
    kbId: string,
    file: Blob,
    path: string,
    options: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<KnowledgeDocument> {
    const form = new FormData();
    form.append('upload', file);
    form.append('path', path);
    return this.http.postForm(`/api/knowledge-bases/${kbId}/documents`, form, {
      signal: options.signal,
      // Documents run to the server's size cap on a phone uplink.
      timeoutMs: options.timeoutMs ?? 300_000,
    });
  }

  /** Feature state and limits; callers treat a failure as "limits unknown". */
  capability(): Promise<KnowledgeCapability> {
    return this.http.get('/api/knowledge-bases/capability');
  }

  /** Renames a file or folder in place; `newName` is the full basename. */
  renameDocument(kbId: string, docId: string, newName: string): Promise<KnowledgeDocument> {
    return this.http.post(`/api/knowledge-bases/${kbId}/documents/${docId}/rename`, {
      new_name: newName,
    });
  }

  /** Deletes a file, or a folder with everything under it (204). */
  deleteDocument(kbId: string, docId: string): Promise<void> {
    return this.http.delete(`/api/knowledge-bases/${kbId}/documents/${docId}`);
  }

  /** Puts a file back to `pending` so the indexer runs it again. */
  reindexDocument(kbId: string, docId: string): Promise<KnowledgeDocument> {
    return this.http.post(`/api/knowledge-bases/${kbId}/documents/${docId}/reindex`);
  }

  /** Replaces a markdown / plain-text document's content (server reindexes). */
  updateTextContent(kbId: string, docId: string, content: string): Promise<KnowledgeDocument> {
    return this.http.put(`/api/knowledge-bases/${kbId}/documents/${docId}/content`, { content });
  }
}

/** The parts of `GET /api/knowledge-bases/capability` the app reads. */
export interface KnowledgeCapability {
  usable?: boolean;
  limits?: {
    max_bases_per_owner?: number;
    max_docs_per_kb?: number;
    max_document_bytes?: number;
  };
}

/** Envelope for `GET …/documents/{doc_id}/preview`. */
export interface KnowledgePreviewResponse {
  id?: string;
  filename?: string;
  text?: string;
}

export interface CronJobDraft {
  name?: string;
  trigger: CronTrigger;
  prompt: string;
  enabled: boolean;
  /** Defaults to `text` server-side; the builder sends `agent` so routines
   * run as real assistant turns instead of posting the prompt verbatim. */
  task_type?: CronTaskType;
}

export class CronApi {
  constructor(private readonly http: HttpClient) {}

  settings(): Promise<{ timezone: string }> {
    return this.http.get('/api/cron/settings');
  }

  list(agentId: string): Promise<CronJob[]> {
    return this.http.get(`${agentPath(agentId)}/cron`);
  }

  get(agentId: string, cronId: string): Promise<CronJob> {
    return this.http.get(`${agentPath(agentId)}/cron/${cronId}`);
  }

  create(agentId: string, draft: CronJobDraft): Promise<CronJob> {
    return this.http.post(`${agentPath(agentId)}/cron`, draft);
  }

  update(agentId: string, cronId: string, patch: Partial<CronJobDraft>): Promise<CronJob> {
    return this.http.patch(`${agentPath(agentId)}/cron/${cronId}`, patch);
  }

  remove(agentId: string, cronId: string): Promise<void> {
    return this.http.delete(`${agentPath(agentId)}/cron/${cronId}`);
  }

  runNow(agentId: string, cronId: string): Promise<void> {
    return this.http.post(`${agentPath(agentId)}/cron/${cronId}/run-now`);
  }

  /** One page of execution history, newest first (1-based `page`). 404 on older servers. */
  runs(agentId: string, cronId: string, page: number, pageSize: number): Promise<CronRunPage> {
    return this.http.get(
      `/api/agents/${agentId}/cron/${cronId}/runs?page=${page}&page_size=${pageSize}`,
    );
  }
}
