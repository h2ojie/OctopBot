import { createContext, useContext } from 'react';

import type { ChatPreferences } from '@/core/chat-preferences';

/**
 * Isolated from `chat-preferences.tsx` so Fast Refresh of provider logic does
 * not recreate the context object (which would make consumers see `null`).
 */
export interface ChatPreferencesValue extends ChatPreferences {
  /** Merges and persists a change; the screen updates at once. */
  update: (patch: Partial<ChatPreferences>) => void;
}

export const ChatPreferencesContext = createContext<ChatPreferencesValue | null>(null);

export function useChatPreferences(): ChatPreferencesValue {
  const value = useContext(ChatPreferencesContext);
  if (!value) {
    throw new Error('useChatPreferences must be used inside ChatPreferencesProvider');
  }
  return value;
}
