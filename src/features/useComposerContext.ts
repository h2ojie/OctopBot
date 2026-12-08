import { useCallback, useEffect, useState } from 'react';

import { AgentsApi } from '@/core/api/agents';
import type { HttpClient } from '@/core/api/http';
import { PreferencesApi } from '@/core/api/preferences';
import { ProvidersApi } from '@/core/api/providers';
import { ThreadsApi, type ThreadUpdate } from '@/core/api/threads';
import type { AgentSummary, ResolvedModel, ThreadSummary } from '@/core/api/types';
import type { ModelPreferences } from '@/core/composer/model-choice';
import { useAuth } from '@/features/auth';

/** The expert fields the composer settings read. */
export type ComposerAgent = Pick<
  AgentSummary,
  'default_model' | 'kind' | 'config' | 'knowledge_base_ids'
>;

interface Loaded {
  key: string;
  /** null = the server has no model catalog, or it failed to load. */
  catalog: ResolvedModel[] | null;
  agent: ComposerAgent | null;
  preferences: ModelPreferences;
  sticky: ThreadSummary | null;
}

interface Catalog {
  models: ResolvedModel[] | null;
  failed: boolean;
  preferences: ModelPreferences;
}

/** A catalog read is shared by the chat home and the thread it opens. */
const CATALOG_TTL_MS = 60_000;
const catalogCache = new WeakMap<
  HttpClient,
  { generation: number; at: number; value: Promise<Catalog> }
>();

function loadCatalog(client: HttpClient, generation: number): Promise<Catalog> {
  const hit = catalogCache.get(client);
  if (hit && hit.generation === generation && Date.now() - hit.at < CATALOG_TTL_MS) {
    return hit.value;
  }
  const value = Promise.all([
    new ProvidersApi(client)
      .resolvedModels()
      .then(models => ({ models, failed: false }))
      .catch(() => ({ models: null, failed: true })),
    new PreferencesApi(client).modelReasoning(),
  ]).then(([read, preferences]) => ({ ...read, preferences }));
  catalogCache.set(client, { generation, at: Date.now(), value });
  // A failed read must not stick for the whole TTL; a missing endpoint may.
  void value.then(result => {
    if (result.failed && catalogCache.get(client)?.value === value) {
      catalogCache.delete(client);
    }
  });
  return value;
}

export interface ComposerContextOptions {
  agentId: string | null;
  /** The expert row when the caller already has it; fetched otherwise. */
  agent?: ComposerAgent | null;
  /** An existing conversation whose sticky settings seed the controls. */
  stickyThreadId?: string | null;
  /** The server thread to keep changes on; null before the first send. */
  getThreadId?: () => string | null;
}

export interface ComposerContext {
  agentId: string | null;
  /** True once everything below has been read for this expert / thread. */
  ready: boolean;
  agent: ComposerAgent | null;
  catalog: ResolvedModel[] | null;
  preferences: ModelPreferences;
  /** The opened thread's row from the thread list, when it is in it. */
  sticky: ThreadSummary | null;
  /** Another user's conversation: its settings are theirs to change. */
  locked: boolean;
  /** Load scope; changes whenever the expert, thread or session changes. */
  scope: string;
  /** Saves settings on the current (or given) thread; a no-op before it exists. */
  patchThread: (update: ThreadUpdate, threadId?: string | null) => void;
}

/**
 * What the composer's settings strip needs to know about the expert, the
 * server and the opened thread, read once and shared by every control.
 */
export function useComposerContext(options: ComposerContextOptions): ComposerContext {
  const { agentId, agent, stickyThreadId = null, getThreadId } = options;
  const { httpClient, sessionGeneration } = useAuth();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const fetchAgent = agent === undefined;
  const scope = `${agentId ?? ''}|${stickyThreadId ?? ''}|${sessionGeneration}`;

  useEffect(() => {
    if (!agentId) {
      return undefined;
    }
    let cancelled = false;
    const key = `${agentId}|${stickyThreadId ?? ''}|${sessionGeneration}`;
    void Promise.all([
      loadCatalog(httpClient, sessionGeneration),
      fetchAgent ? new AgentsApi(httpClient).get(agentId).catch(() => null) : Promise.resolve(null),
      stickyThreadId
        ? new ThreadsApi(httpClient)
            .list(agentId)
            .then(rows => rows.find(row => row.thread_id === stickyThreadId) ?? null)
            .catch(() => null)
        : Promise.resolve(null),
    ]).then(([catalog, agentRow, sticky]) => {
      if (!cancelled) {
        setLoaded({
          key,
          catalog: catalog.models,
          agent: agentRow,
          preferences: catalog.preferences,
          sticky,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [agentId, stickyThreadId, sessionGeneration, httpClient, fetchAgent]);

  const patchThread = useCallback(
    (update: ThreadUpdate, threadId?: string | null) => {
      const target = threadId ?? getThreadId?.() ?? null;
      if (!agentId || !target) {
        return;
      }
      void new ThreadsApi(httpClient).update(agentId, target, update).catch(() => undefined);
    },
    [agentId, getThreadId, httpClient],
  );

  const current = loaded?.key === scope ? loaded : null;
  return {
    agentId,
    ready: current !== null,
    agent: agent !== undefined ? agent : (current?.agent ?? null),
    catalog: current?.catalog ?? null,
    preferences: current?.preferences ?? {},
    sticky: current?.sticky ?? null,
    locked: current?.sticky?.owned === false,
    scope,
    patchThread,
  };
}
