import { useEffect, useState } from 'react';

import type { HttpClient } from '@/core/api/http';
import { KnowledgeApi } from '@/core/api/knowledge';
import type { SendOptions } from '@/core/api/threads';
import type { KnowledgeBase } from '@/core/api/types';
import {
  initialKnowledgeSelection,
  knowledgeDefaults,
  knowledgePickerApplies,
  knowledgeTurnFields,
  toggleKnowledgeBase,
} from '@/core/composer/knowledge-choice';
import { useAuth } from '@/features/auth';
import type { ComposerContext } from '@/features/useComposerContext';

interface KnowledgeSources {
  bases: KnowledgeBase[];
  defaultOpenIds: string[];
}

/** null = no per-turn knowledge on this server, or search is not usable. */
type KnowledgeRead = { value: KnowledgeSources | null; failed: boolean };

const READ_TTL_MS = 60_000;
const readCache = new WeakMap<
  HttpClient,
  { generation: number; at: number; value: Promise<KnowledgeRead> }
>();

function readKnowledge(client: HttpClient, generation: number): Promise<KnowledgeRead> {
  const hit = readCache.get(client);
  if (hit && hit.generation === generation && Date.now() - hit.at < READ_TTL_MS) {
    return hit.value;
  }
  const api = new KnowledgeApi(client);
  const value: Promise<KnowledgeRead> = Promise.all([api.defaultOpenIds(), api.usable()])
    .then(async ([defaultOpenIds, usable]) => {
      if (defaultOpenIds === null || !usable) {
        return { value: null, failed: false };
      }
      const bases = await api.bases();
      return {
        value: { bases: Array.isArray(bases) ? bases : [], defaultOpenIds },
        failed: false,
      };
    })
    .catch(() => ({ value: null, failed: true }));
  readCache.set(client, { generation, at: Date.now(), value });
  // A failed read must not stick for the whole TTL.
  void value.then(result => {
    if (result.failed && readCache.get(client)?.value === value) {
      readCache.delete(client);
    }
  });
  return value;
}

/**
 * The user's last pick per expert while the app runs, for reopened
 * conversations (the dashboard keeps the same in browser storage).
 */
const savedSelections = new Map<string, string[]>();

export interface KnowledgeChoiceOptions {
  /** Bases carried over from the chat home into this new conversation. */
  seed?: string[] | null;
  /** True when the screen opened an existing conversation. */
  existing?: boolean;
  /** Changing this drops the user's pick (a new conversation). */
  resetKey?: number;
}

export interface KnowledgeChoiceState {
  available: boolean;
  bases: readonly KnowledgeBase[];
  /** The user's own default-on bases, labelled in the sheet. */
  defaultOpenIds: readonly string[];
  selected: string[] | null;
  toggle: (id: string) => void;
  turnFields: Pick<SendOptions, 'knowledge_base_ids'>;
}

const NO_BASES: readonly KnowledgeBase[] = [];
const NO_IDS: readonly string[] = [];

/**
 * Knowledge bases for this conversation's turns, as in the web dashboard: a
 * new conversation starts with the user's default-on bases plus the
 * expert's picks; every turn states its list (an empty one opts out). Hidden
 * on servers without `/api/knowledge-bases/default-open`, while knowledge
 * search is not usable, when there are no bases, and for teams and bridge
 * experts.
 */
export function useKnowledgeChoice(
  context: ComposerContext,
  { seed = null, existing = false, resetKey = 0 }: KnowledgeChoiceOptions = {},
): KnowledgeChoiceState {
  const { httpClient, sessionGeneration } = useAuth();
  const { agentId, agent } = context;
  const [loaded, setLoaded] = useState<{ key: string; read: KnowledgeRead } | null>(null);
  const [picked, setPicked] = useState<{ key: string; ids: string[] } | null>(null);
  const loadKey = `${agentId ?? ''}|${sessionGeneration}`;
  const pickKey = `${context.scope}|${resetKey}`;

  useEffect(() => {
    if (!agentId) {
      return undefined;
    }
    let cancelled = false;
    const key = `${agentId}|${sessionGeneration}`;
    void readKnowledge(httpClient, sessionGeneration).then(read => {
      if (!cancelled) {
        setLoaded({ key, read });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [agentId, sessionGeneration, httpClient]);

  const ready = context.ready && loaded?.key === loadKey;
  const sources = ready ? (loaded?.read.value ?? null) : null;
  const bases = sources?.bases ?? NO_BASES;
  const applies =
    ready &&
    agentId !== null &&
    agent !== null &&
    sources !== null &&
    sources.bases.length > 0 &&
    knowledgePickerApplies({ agentId, agentKind: agent.kind });

  const savedKey = `${sessionGeneration}|${agentId ?? ''}`;
  const userIds = picked?.key === pickKey ? picked.ids : null;
  let selected: string[] | null = userIds ?? seed;
  if (applies) {
    const visible = new Set(bases.map(base => base.knowledge_base_id));
    selected = selected
      ? selected.filter(id => visible.has(id))
      : initialKnowledgeSelection({
          isNew: !existing,
          saved: savedSelections.get(savedKey) ?? null,
          defaults: knowledgeDefaults({
            bases,
            defaultOpenIds: sources.defaultOpenIds,
            expertIds: agent.knowledge_base_ids,
          }),
          bases,
        });
  }
  // Before the bases arrive only a carried-over pick is trusted.
  const active = ready ? applies : seed !== null;

  return {
    available: applies,
    bases,
    defaultOpenIds: sources?.defaultOpenIds ?? NO_IDS,
    selected: active ? selected : null,
    toggle: id => {
      const next = toggleKnowledgeBase(selected ?? [], id);
      setPicked({ key: pickKey, ids: next });
      savedSelections.set(savedKey, next);
    },
    turnFields: active ? knowledgeTurnFields(selected) : {},
  };
}
