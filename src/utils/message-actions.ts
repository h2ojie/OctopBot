/**
 * What the long-press menu of a chat message offers. A message with no text
 * (an attachment-only turn) has nothing to copy, select, edit or share.
 */
export type MessageAction = 'copy' | 'select' | 'edit' | 'share' | 'regenerate' | 'fork';

export interface MessageActionContext {
  /** A turn is streaming or waiting for its stop: the composer is locked. */
  busy: boolean;
  /** The reply is the newest answer and its prompt can be asked again. */
  canRegenerate?: boolean;
  /** The server can start a new conversation from this reply. */
  canFork?: boolean;
}

export function messageActions(
  kind: 'user' | 'assistant',
  text: string,
  context: MessageActionContext,
): MessageAction[] {
  if (text.trim().length === 0) {
    return [];
  }
  if (kind === 'user') {
    // Edit puts the text back in the composer, which cannot take input while
    // a reply is still arriving.
    return context.busy ? ['copy', 'select'] : ['copy', 'select', 'edit'];
  }
  const actions: MessageAction[] = ['copy', 'select', 'share'];
  if (context.canRegenerate === true && !context.busy) {
    actions.push('regenerate');
  }
  if (context.canFork === true && !context.busy) {
    actions.push('fork');
  }
  return actions;
}

/**
 * Whether putting `incoming` into the composer would throw away an unsent
 * draft: the field holds text of its own, not just whitespace or the same
 * message again.
 */
export function editReplacesDraft(draft: string, incoming: string): boolean {
  const current = draft.trim();
  return current.length > 0 && current !== incoming.trim();
}
