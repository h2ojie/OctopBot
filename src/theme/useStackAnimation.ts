import type { ComponentProps } from 'react';
import type { Stack } from 'expo-router';
import { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated';

import { STACK_PUSH_ANIMATION } from '@/platform/stack-transition';

import { EASE_OUT } from './motion';
import { motion } from './tokens';

// Derived from the navigator's own option type so a screens-side rename
// (like customAnimationOnGesture → animationMatchesGesture) is a compile
// error here, not a silent runtime no-op.
type StackScreenOptions = Exclude<
  NonNullable<ComponentProps<typeof Stack>['screenOptions']>,
  (...args: never[]) => unknown
>;
type StackAnimationOptions = Pick<
  StackScreenOptions,
  'animation' | 'animationMatchesGesture' | 'animationDuration'
>;

export type StackTransitionVariant = 'push' | 'rise';

const BRANCH_ENTER = FadeIn.duration(motion.sheet).easing(EASE_OUT);
const BRANCH_EXIT = FadeOut.duration(motion.state).easing(EASE_OUT);

/**
 * Shared stack transition options: the platform push (see
 * `platform/stack-transition` — Android gets the directional slide its
 * `default` lacks) or a bottom-to-top rise (`fade_from_bottom`, 300ms ease-out)
 * for starting or opening a conversation, swapped for a fade under Reduce
 * Motion (HIG: fewer and gentler). `animationMatchesGesture` makes the iOS back
 * swipe run whichever animation is set in reverse, so dragging back never looks
 * like a different app than pushing forward — it is also what keeps the swipe
 * alive under the Reduce Motion fade. Backgrounds are owned by each layout's
 * `contentStyle` (opaque at the root, transparent inside the tab stacks). One
 * helper so all stack layouts emit the same choice and cannot drift.
 */
export function useStackAnimation(variant: StackTransitionVariant = 'push'): StackAnimationOptions {
  const reduceMotion = useReducedMotion();
  if (reduceMotion) {
    return {
      animation: 'fade',
      animationMatchesGesture: true,
      animationDuration: motion.state,
    };
  }
  if (variant === 'rise') {
    return {
      animation: 'fade_from_bottom',
      animationMatchesGesture: true,
      animationDuration: motion.sheet,
    };
  }
  return {
    animation: STACK_PUSH_ANIMATION,
    animationMatchesGesture: true,
  };
}

/**
 * The top-level branch swap (splash → login/app, login ↔ app): one fade
 * pair shared by the root layout and the splash so the two halves of the
 * handover cannot drift apart. Reduce Motion gets an instant swap.
 */
export function useBranchFade() {
  const reduceMotion = useReducedMotion();
  return {
    entering: reduceMotion ? undefined : BRANCH_ENTER,
    exiting: reduceMotion ? undefined : BRANCH_EXIT,
  };
}
