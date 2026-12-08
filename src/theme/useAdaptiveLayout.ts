import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  READABLE_MAX_WIDTH,
  readableGutters,
  widthClass,
  type Gutters,
  type WidthClass,
} from '@/core/adaptive-layout';

import { layout } from './tokens';

/** Compact on phones, regular on tablets and unfolded foldables; follows rotation and resizing. */
export function useWidthClass(): WidthClass {
  return widthClass(useWindowDimensions().width);
}

/**
 * Side padding for a screen's content: the screen margin on a phone, a
 * centred column of at most `maxWidth` on a wide window, and clear of the
 * safe area on either edge in landscape. Spread it after the style that sets
 * `paddingHorizontal` — `paddingLeft` / `paddingRight` win over it.
 */
export function useReadableGutters({
  margin = layout.screenMargin,
  maxWidth = READABLE_MAX_WIDTH,
}: { margin?: number; maxWidth?: number } = {}): Gutters {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return readableGutters(width, {
    margin,
    maxWidth,
    insets: { left: insets.left, right: insets.right },
  });
}
