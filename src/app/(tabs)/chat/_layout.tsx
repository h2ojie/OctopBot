import { Stack } from 'expo-router';

import { isInstantChatEntry } from '@/features/chat-entry';
import { NATIVE_HEADERS } from '@/platform/screen-header';
import { useStackAnimation } from '@/theme';

/** Opened from the chat home: the conversation swaps in place, no transition. */
const INSTANT_ENTRY = { animation: 'none' } as const;

/** Chat tab = own stack: home (index) → thread view. Tab bar stays visible. */
export default function ChatLayout() {
  // Reduce Motion swaps the platform push for a fade. A conversation opened
  // from elsewhere rises gently from bottom to top; one started on the chat
  // home appears in place at once (`enter=instant`, see features/chat-entry).
  const stackAnimation = useStackAnimation();
  const threadAnimation = useStackAnimation('rise');
  return (
    <Stack
      screenOptions={{
        headerShown: NATIVE_HEADERS,
        ...stackAnimation,
        contentStyle: { backgroundColor: 'transparent' },
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen
        name="[threadId]"
        options={({ route }) =>
          isInstantChatEntry(route.params) ? INSTANT_ENTRY : threadAnimation
        }
      />
    </Stack>
  );
}
