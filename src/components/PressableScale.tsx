import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { PRESSABLE_PLATFORM_PROPS } from '@/platform/pressable-props';
import { CSS_EASE_OUT, continuousCorners, disabledOpacity, layout, motion } from '@/theme';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface PressableScaleProps extends Omit<PressableProps, 'style' | 'children'> {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Scale while pressed. Cards and pills: 0.97; small glyph buttons: 0.9. */
  scaleTo?: number;
  /** Opacity while pressed. Glyph buttons dim; surfaces usually do not. */
  dimTo?: number;
  /** Optional pressed fill color rendered on the UI thread beneath children. */
  highlightColor?: string;
  /** Corner radius for the pressed highlight fill. */
  highlightRadius?: number;
  /**
   * Dim the control while `disabled` (default). Pass false only when the
   * caller already shows the inactive state another way, such as swapping
   * the accent fill for a neutral one.
   */
  dimWhenDisabled?: boolean;
}

/**
 * The app's one press-feedback primitive: feedback on press-in, commit on
 * press-out, a 3% scale over 120ms on the UI thread (Reanimated CSS
 * transition). With Reduce Motion on, the scale is replaced by a dim so the
 * press still reads. A disabled control dims to `disabledOpacity` so it does
 * not look tappable.
 */
export function PressableScale({
  children,
  style,
  scaleTo = 0.97,
  dimTo,
  highlightColor,
  highlightRadius,
  dimWhenDisabled = true,
  disabled,
  onPressIn,
  onPressOut,
  ...rest
}: PressableScaleProps) {
  const [pressed, setPressed] = useState(false);
  const reduceMotion = useReducedMotion();

  const pressedStyle: ViewStyle = reduceMotion
    ? { opacity: dimTo ?? 0.6 }
    : { transform: [{ scale: scaleTo }], opacity: dimTo ?? 1 };

  return (
    <AnimatedPressable
      {...PRESSABLE_PLATFORM_PROPS}
      {...rest}
      disabled={disabled}
      // A finger drifting a few points must not cancel an intended press.
      pressRetentionOffset={layout.hitTarget / 2}
      onPressIn={(event: GestureResponderEvent) => {
        setPressed(true);
        onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        setPressed(false);
        onPressOut?.(event);
      }}
      style={[
        styles.base,
        pressTransition,
        style,
        disabled && dimWhenDisabled ? styles.disabled : null,
        pressed && !disabled ? pressedStyle : null,
      ]}
    >
      {highlightColor ? (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            continuousCorners,
            reduceMotion ? null : highlightTransition,
            {
              backgroundColor: highlightColor,
              borderRadius: highlightRadius ?? 0,
              opacity: pressed && !disabled ? 1 : 0,
            },
          ]}
        />
      ) : null}
      {children}
    </AnimatedPressable>
  );
}

// Reanimated CSS transition (UI thread). Kept out of StyleSheet.create,
// whose core types do not know Reanimated's easing objects.
const pressTransition = {
  transitionProperty: ['transform', 'opacity'],
  transitionDuration: motion.press,
  transitionTimingFunction: CSS_EASE_OUT,
} as const;

const highlightTransition = {
  transitionProperty: 'opacity',
  transitionDuration: motion.press,
  transitionTimingFunction: CSS_EASE_OUT,
} as const;

const styles = StyleSheet.create({
  base: {
    transform: [{ scale: 1 }],
    opacity: 1,
  },
  disabled: {
    opacity: disabledOpacity,
  },
});
