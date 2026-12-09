import { useRef } from 'react';
import type { GestureResponderEvent } from 'react-native';

/** A touch that travels further than this (pt) is a drag, not a tap. */
const TAP_SLOP = 10;

/**
 * Press handlers for a drawer row that only fire for a real tap.
 *
 * The panel's swipe-to-close only claims a sideways drag past 12pt, and a
 * vertical-only scroll view does not claim one at all — so without this a
 * short swipe across a row that ends inside it would count as a press and
 * navigate.
 */
export function useDrawerTap(onTap: () => void) {
  const origin = useRef<{ x: number; y: number } | null>(null);
  return {
    onPressIn: (event: GestureResponderEvent) => {
      origin.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY };
    },
    onPress: (event: GestureResponderEvent) => {
      // No origin means the press did not come from a touch (accessibility
      // activation, keyboard) — those always count.
      const from = origin.current;
      origin.current = null;
      if (
        from &&
        Math.hypot(event.nativeEvent.pageX - from.x, event.nativeEvent.pageY - from.y) > TAP_SLOP
      ) {
        return;
      }
      onTap();
    },
  };
}
