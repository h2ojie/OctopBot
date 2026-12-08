import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';

/** No header, no transition: this route is never meant to be seen. */
const HIDDEN_ROUTE = { headerShown: false, animation: 'none' } as const;

/**
 * Root-level landing routes ('/', unknown paths, the dev session link) hand
 * over to the chat home.
 *
 * The root stack is anchored on the tab group, so the tabs already sit under
 * this route and popping back to them leaves exactly one tab navigator. A
 * `<Redirect>` replaces the route instead, which would put a second copy of
 * the tabs on top of the first and make Back walk from one chat home to the
 * other. Without a tab group underneath, `dismissTo` replaces, the same as
 * `<Redirect>` did.
 */
export function HomeRedirect() {
  const router = useRouter();
  useFocusEffect(
    useCallback(() => {
      router.dismissTo('/(tabs)/chat');
    }, [router]),
  );
  return <Stack.Screen options={HIDDEN_ROUTE} />;
}
