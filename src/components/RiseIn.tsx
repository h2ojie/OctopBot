import { useEffect, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { EASE_OUT, motion } from '@/theme';

/** Travel of the rise (pt). Short on purpose: the content settles, it does not fly in. */
const RISE_DISTANCE = 14;

interface RiseInProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /**
   * Bump to replay the entrance in place (no remount). `0` is the resting
   * state: the first paint shows the content as is, without animating.
   */
  replayKey: number;
}

/**
 * Brief bottom-to-top fade-in for content that is replaced in place, e.g. the
 * home screen starting a fresh conversation. UI-thread, `EASE_OUT`, one
 * `motion.state` long; Reduce Motion keeps the fade and drops the travel.
 */
export function RiseIn({ children, style, replayKey }: RiseInProps) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(1);
  const distance = reduceMotion ? 0 : RISE_DISTANCE;

  useEffect(() => {
    if (replayKey === 0) {
      return;
    }
    progress.set(0);
    progress.set(withTiming(1, { duration: motion.state, easing: EASE_OUT }));
  }, [replayKey, progress]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ translateY: (1 - progress.get()) * distance }],
  }));

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}
