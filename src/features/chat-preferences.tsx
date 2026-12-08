import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import {
  CHAT_PREFERENCES_KEY,
  DEFAULT_CHAT_PREFERENCES,
  createChatPreferencesState,
  serializeChatPreferences,
  type ChatPreferences,
  type ChatPreferencesChange,
} from '@/core/chat-preferences';
import {
  ChatPreferencesContext,
  type ChatPreferencesValue,
} from '@/features/chat-preferences-context';
import type { SecureStorage } from '@/platform/secure-storage';

/**
 * Chat reader preferences, persisted through the platform storage wrapper
 * (ThemeProvider pattern). Defaults apply until storage answers, and stay if
 * it fails; changes made before it answers are kept and saved once it has.
 */
export function ChatPreferencesProvider({
  storage,
  children,
}: {
  storage: SecureStorage;
  children: ReactNode;
}) {
  const [preferences, setPreferences] = useState<ChatPreferences>(DEFAULT_CHAT_PREFERENCES);
  // Queues changes made before the stored values arrive and lays them over
  // those values, so an early toggle does not reset the other settings.
  const [state] = useState(createChatPreferencesState);

  const apply = useCallback(
    ({ value, persist }: ChatPreferencesChange) => {
      setPreferences(value);
      if (persist) {
        void storage
          .set(CHAT_PREFERENCES_KEY, serializeChatPreferences(persist))
          .catch(() => undefined);
      }
    },
    [storage],
  );

  useEffect(() => {
    let cancelled = false;
    void storage.get(CHAT_PREFERENCES_KEY).then(
      raw => {
        if (!cancelled) {
          apply(state.load(raw));
        }
      },
      () => {
        if (!cancelled) {
          apply(state.load(null));
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [storage, state, apply]);

  const update = useCallback(
    (patch: Partial<ChatPreferences>) => {
      apply(state.update(patch));
    },
    [state, apply],
  );

  const value = useMemo<ChatPreferencesValue>(
    () => ({ ...preferences, update }),
    [preferences, update],
  );

  return (
    <ChatPreferencesContext.Provider value={value}>{children}</ChatPreferencesContext.Provider>
  );
}
