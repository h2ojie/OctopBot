import type { AgentSummary } from '@/core/api/types';

/**
 * Route param that marks a conversation opened straight from the chat home
 * (the user already sees "their" chat, so there is nothing to transition to).
 * The chat stack reads it to skip the screen animation and swap in place.
 */
export const CHAT_ENTER_PARAM = 'enter';
export const CHAT_ENTER_INSTANT = 'instant';

/** True when the route params carry the instant-entry marker. */
export function isInstantChatEntry(params: unknown): boolean {
  return (
    typeof params === 'object' &&
    params !== null &&
    CHAT_ENTER_PARAM in params &&
    (params as Record<string, unknown>)[CHAT_ENTER_PARAM] === CHAT_ENTER_INSTANT
  );
}

let freshChatRisePending = false;
let chatHomeAgentPending: AgentSummary | null = null;

/**
 * Ask the chat home to replay its bottom-to-top `RiseIn` animation the next
 * time it gains focus (e.g. tapping new conversation from an active thread).
 */
export function markFreshChatRise(): void {
  freshChatRisePending = true;
}

/** Consume the pending fresh-chat rise flag (one-shot). */
export function consumeFreshChatRise(): boolean {
  if (!freshChatRisePending) {
    return false;
  }
  freshChatRisePending = false;
  return true;
}

/**
 * Hand an expert picked on the Experts tab to the chat home screen so it opens
 * that expert's welcome state and quick prompts in place.
 */
export function requestChatHomeAgent(agent: AgentSummary): void {
  chatHomeAgentPending = agent;
}

/** Consume the expert requested from the Experts tab (one-shot). */
export function consumeChatHomeAgent(): AgentSummary | null {
  const agent = chatHomeAgentPending;
  chatHomeAgentPending = null;
  return agent;
}
