import { Platform, type PressableProps } from 'react-native';

/**
 * On Android `Theme.AppCompat`, `Pressable` defaults to `focusable: true`.
 * Exiting touch mode (e.g. pressing Return/Enter on a hardware keyboard or
 * pushing a screen) lets Android auto-focus the first control in the bar and
 * draw an unclipped square `defaultFocusHighlight` rectangle that ignores
 * `borderRadius`. Setting `focusable: false` suppresses the OS focus box while
 * keeping `accessible`, `accessibilityRole`, touch, and TalkBack intact.
 */
export const PRESSABLE_PLATFORM_PROPS: Pick<PressableProps, 'focusable'> =
  Platform.OS === 'android' ? { focusable: false } : {};
