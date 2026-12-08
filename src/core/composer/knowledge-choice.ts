import type { SendOptions } from '../api/threads';
import type { AgentKind, KnowledgeBase } from '../api/types';

/**
 * Knowledge bases a turn may search, mirroring the web dashboard composer
 * (`useChatComposerResources`, `withDefaultOpenKnowledgeBases`). The turn
 * always states its list — an empty one opts out of the defaults the server
 * would otherwise add (`merge_knowledge_base_ids` in octop).
 */

/**
 * Team rooms only dispatch to members and bridge experts search their own
 * server's bases; neither takes a selection from here.
 */
export function knowledgePickerApplies(input: {
  agentId: string;
  agentKind: AgentKind | string | null | undefined;
}): boolean {
  return !input.agentId.startsWith('bridge:') && input.agentKind !== 'team';
}

/**
 * What a new conversation starts with: the user's own default-on bases,
 * then the expert's picks, kept only while they are still visible.
 */
export function knowledgeDefaults(input: {
  bases: readonly KnowledgeBase[];
  defaultOpenIds: readonly string[];
  expertIds?: readonly string[] | null;
}): string[] {
  const visible = new Set(input.bases.map(base => base.knowledge_base_id));
  const selected: string[] = [];
  for (const id of [...input.defaultOpenIds, ...(input.expertIds ?? [])]) {
    if (visible.has(id) && !selected.includes(id)) {
      selected.push(id);
    }
  }
  return selected;
}

/**
 * The opening selection: a new conversation takes the defaults; an existing
 * one keeps what the user last chose for this expert, else the defaults.
 * Bases that are no longer visible drop out.
 */
export function initialKnowledgeSelection(input: {
  isNew: boolean;
  saved: readonly string[] | null;
  defaults: readonly string[];
  bases: readonly KnowledgeBase[];
}): string[] {
  const visible = new Set(input.bases.map(base => base.knowledge_base_id));
  const source = !input.isNew && input.saved !== null ? input.saved : input.defaults;
  return source.filter(id => visible.has(id));
}

/** Turns one base on or off, keeping the order the user picked them in. */
export function toggleKnowledgeBase(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter(item => item !== id) : [...selected, id];
}

export function knowledgeTurnFields(
  selected: readonly string[] | null,
): Pick<SendOptions, 'knowledge_base_ids'> {
  return selected === null ? {} : { knowledge_base_ids: [...selected] };
}

/** Case-insensitive match on the name or description. */
export function filterKnowledgeBases(
  bases: readonly KnowledgeBase[],
  query: string,
): KnowledgeBase[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return [...bases];
  }
  return bases.filter(
    base =>
      base.name.toLowerCase().includes(needle) ||
      (base.description ?? '').toLowerCase().includes(needle),
  );
}

/** What the chip says: nothing picked, the one base's name, or a count. */
export type KnowledgeSummary =
  { kind: 'none' } | { kind: 'one'; name: string } | { kind: 'many'; count: number };

export function knowledgeSummary(
  selected: readonly string[],
  bases: readonly KnowledgeBase[],
): KnowledgeSummary {
  if (selected.length === 0) {
    return { kind: 'none' };
  }
  if (selected.length === 1) {
    const base = bases.find(item => item.knowledge_base_id === selected[0]);
    return base ? { kind: 'one', name: base.name } : { kind: 'many', count: 1 };
  }
  return { kind: 'many', count: selected.length };
}
