import type { ChatTurn } from './turn-reducer';

export interface OutlineEntry {
  /** Turn id (`turn.id`). */
  id: string;
  /** Index inside `chat.turns` for `FlatList.scrollToIndex`. */
  turnIndex: number;
  /** 1-based user turn number. */
  order: number;
  /** Zero-padded 2-digit index ("01", "02", ..., "10"). */
  orderLabel: string;
  /** Single-line cleaned preview of the user prompt. */
  preview: string;
  /** Epoch milliseconds when the prompt was recorded, if known. */
  at?: number;
}

export interface OutlineFallbackLabels {
  image: string;
  file: string;
}

function padOrder(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function promptPreview(
  turn: Extract<ChatTurn, { kind: 'user' }>,
  fallbacks: OutlineFallbackLabels,
): string {
  const collapsed = turn.text.trim().replace(/\s+/g, ' ');
  if (collapsed.length > 0) {
    return collapsed;
  }
  const attachments = turn.attachments ?? [];
  if (attachments.length === 0) {
    return fallbacks.file;
  }
  const names = attachments
    .map(item => item.filename?.trim() || item.workspace_path?.trim())
    .filter((value): value is string => Boolean(value));
  if (names.length > 0) {
    return names.join(' · ');
  }
  return attachments.some(item => item.type === 'image') ? fallbacks.image : fallbacks.file;
}

/**
 * Extracts user prompts from the transcript in chronological order so the
 * right-side outline drawer can render a numbered timeline and jump to any turn.
 */
export function buildOutlineEntries(
  turns: readonly ChatTurn[],
  fallbacks: OutlineFallbackLabels,
): OutlineEntry[] {
  const entries: OutlineEntry[] = [];
  for (let i = 0; i < turns.length; i += 1) {
    const turn = turns[i];
    if (turn.kind !== 'user') {
      continue;
    }
    const order = entries.length + 1;
    entries.push({
      id: turn.id,
      turnIndex: i,
      order,
      orderLabel: padOrder(order),
      preview: promptPreview(turn, fallbacks),
      at: turn.at,
    });
  }
  return entries;
}

/**
 * Picks which outline entry represents the reader's current position:
 * - At the bottom of the transcript (or before any visible index is known): the latest user turn.
 * - Scrolled up: the latest user turn at or above the top visible row, so reading
 *   a long assistant reply still highlights the prompt that produced it.
 */
export function activeOutlineTurnId(
  entries: readonly OutlineEntry[],
  topVisibleIndex: number | null,
  atBottom: boolean,
): string | null {
  if (entries.length === 0) {
    return null;
  }
  if (atBottom || topVisibleIndex === null) {
    return entries[entries.length - 1].id;
  }
  let matched = entries[0];
  for (const entry of entries) {
    if (entry.turnIndex <= topVisibleIndex) {
      matched = entry;
    } else {
      break;
    }
  }
  return matched.id;
}
