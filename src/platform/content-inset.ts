import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Space above the gesture area when the keyboard is closed. */
export function useContentBottomInset() {
  return useSafeAreaInsets().bottom + 8;
}
