import { useWindowDimensions } from 'react-native';

/**
 * Font scale from which a title and its value no longer fit side by side.
 * React Native reports iOS's largest standard size (xxxLarge) as about 1.35
 * and the first accessibility size as about 1.79; Android's 1.5 step and
 * above count too.
 */
export const ACCESSIBILITY_FONT_SCALE = 1.5;

export function isAccessibilityFontScale(fontScale: number): boolean {
  return fontScale >= ACCESSIBILITY_FONT_SCALE;
}

/**
 * True at accessibility text sizes, where rows stack the value under the
 * title the way iOS Settings does instead of squeezing both onto one line.
 */
export function useAccessibilityTextSize(): boolean {
  const { fontScale } = useWindowDimensions();
  return isAccessibilityFontScale(fontScale);
}
