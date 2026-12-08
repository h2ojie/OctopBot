import { useState } from 'react';

import type { SendOptions } from '@/core/api/threads';
import type { ConversationMode } from '@/core/api/types';
import {
  conversationModeApplies,
  expertDefaultMode,
  initialConversationMode,
} from '@/core/composer/conversation-mode';
import type { ComposerContext } from '@/features/useComposerContext';

export interface ConversationModeOptions {
  /** A mode carried over from the chat home into this new conversation. */
  seed?: ConversationMode | null;
  /** True when the screen opened an existing conversation. */
  existing?: boolean;
  /**
   * That conversation's own mode from its history: `undefined` while it
   * loads, `null` when the server reports none (no conversation modes).
   */
  sticky?: ConversationMode | null;
  /** Changing this drops the user's pick (a new conversation). */
  resetKey?: number;
}

export interface ConversationModeState {
  available: boolean;
  mode: ConversationMode | null;
  /** Saves the pick on the thread unless `persist` is false. */
  select: (mode: ConversationMode, options?: { persist?: boolean }) => void;
  turnFields: Pick<SendOptions, 'conversation_mode'>;
}

/**
 * Ask / Plan / Craft for one conversation, as in the web dashboard: a new
 * conversation starts on the expert's default, an existing one on its
 * sticky mode; a change is saved to the thread and every turn states it.
 * Hidden for managed and bridge experts, for another user's conversation,
 * and when the opened thread's history carries no mode (older servers).
 */
export function useConversationMode(
  context: ComposerContext,
  { seed = null, existing = false, sticky, resetKey = 0 }: ConversationModeOptions = {},
): ConversationModeState {
  const { agentId, agent, ready, patchThread } = context;
  const [picked, setPicked] = useState<{ key: string; mode: ConversationMode } | null>(null);
  const pickKey = `${context.scope}|${resetKey}`;
  // An existing thread is known once its history says which mode it is in.
  const known = !existing || (sticky !== undefined && sticky !== null);

  const applies =
    ready &&
    agentId !== null &&
    agent !== null &&
    !context.locked &&
    known &&
    conversationModeApplies({ agentId, agentKind: agent.kind });

  const userMode = picked?.key === pickKey ? picked.mode : null;
  let mode: ConversationMode | null = userMode ?? seed;
  if (!mode && applies) {
    mode = initialConversationMode({
      isNew: !existing,
      sticky,
      expertDefault: expertDefaultMode(agent.config),
    });
  }
  const active = ready ? applies : seed !== null;

  return {
    available: applies,
    mode: active ? mode : null,
    select: (next, options) => {
      setPicked({ key: pickKey, mode: next });
      if (options?.persist ?? true) {
        patchThread({ conversation_mode: next });
      }
    },
    turnFields: active && mode ? { conversation_mode: mode } : {},
  };
}
