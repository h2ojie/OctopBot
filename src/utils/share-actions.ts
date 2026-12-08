/**
 * What the conversation's More menu offers for its read-only link. Share and
 * Copy create the link when there is none yet; Stop Sharing only appears once
 * a link is live.
 */
export type ConversationShareAction = 'share' | 'copy' | 'stop';

export function conversationShareActions(active: boolean): ConversationShareAction[] {
  return active ? ['share', 'copy', 'stop'] : ['share', 'copy'];
}
