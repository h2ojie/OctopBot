import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { PRESSABLE_PLATFORM_PROPS } from '@/platform/pressable-props';
import { CSS_EASE_OUT, continuousCorners, layout, motion, radius, useTokens } from '@/theme';

export type PressableHighlightInset = 'flush' | 'inset';

export interface PressableHighlightProps extends Omit<PressableProps, 'style' | 'children'> {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Corner radius of the pressed highlight fill. Defaults to `radius.field` (10pt). */
  highlightRadius?: number;
  /**
   * `'flush'` fills the row bounds; `'inset'` pulls the highlight cleanly
   * inside grouped cards so first, middle, and last rows keep rounded corners
   * without touching card borders or hairline separators.
   */
  highlightInset?: PressableHighlightInset;
  /** Custom pressed overlay tint. Defaults to `tokens.overlayPressed`. */
  highlightColor?: string;
}

/**
 * Pressable row/action with a rounded, UI-thread eased highlight overlay.
 *
 * Uses Pressable's `{({ pressed }) => ...}` render prop so `pressed` never gets
 * stuck when `onLongPress` opens a `Modal` or a scroll view claims the drag,
 * while driving only compositor `opacity` (`0 ↔ 1`) on Reanimated's UI thread.
 */
export function PressableHighlight({
  children,
  style,
  highlightRadius = radius.field,
  highlightInset = 'flush',
  highlightColor,
  disabled,
  pressRetentionOffset,
  ...rest
}: PressableHighlightProps) {
  const t = useTokens();
  const reduceMotion = useReducedMotion();
  const activeColor = highlightColor ?? t.overlayPressed;

  return (
    <Pressable
      {...PRESSABLE_PLATFORM_PROPS}
      {...rest}
      disabled={disabled}
      pressRetentionOffset={pressRetentionOffset ?? layout.hitTarget / 2}
      style={style}
    >
      {({ pressed }) => (
        <>
          <Animated.View
            pointerEvents="none"
            style={[
              highlightInset === 'inset' ? styles.inset : styles.flush,
              continuousCorners,
              reduceMotion ? null : highlightTransition,
              {
                borderRadius: highlightRadius,
                backgroundColor: activeColor,
                opacity: pressed && !disabled ? 1 : 0,
              },
            ]}
          />
          {children}
        </>
      )}
    </Pressable>
  );
}

// Reanimated CSS transition (UI thread). Only opacity animates so dark-mode
// overlays never flash murky intermediate shades.
const highlightTransition = {
  transitionProperty: 'opacity',
  transitionDuration: motion.press,
  transitionTimingFunction: CSS_EASE_OUT,
} as const;

const styles = StyleSheet.create({
  flush: {
    ...StyleSheet.absoluteFill,
  },
  inset: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    left: 4,
    right: 4,
  },
});
